// Read-only, manually invoked fixture inventory. No launch, copy, download, active gate,
// implicit test authorization, or changes to the supplied staging directory.
import {lstat,opendir,open} from 'node:fs/promises';
import {constants} from 'node:fs';
import {assertNoLinks,contained} from './paths.mjs';
import {resolve,join} from 'node:path';
import {createHash} from 'node:crypto';
const MAX_FILES=10000,MAX_BYTES=512*1024*1024,MAX_TOTAL_BYTES=4*MAX_BYTES,MAX_REFERENCES=100000;
const exact=(x,keys)=>x!==null&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const invalid=()=>{throw Error('invalid fixture contract')};
const name=x=>typeof x==='string'&&x.length>0&&x.length<=512&&x===x.normalize('NFC')&&x.split('/').every(part=>part.length>0&&part===part.trim()&&part!=='.'&&part!=='..'&&!/[<>:"\\|?*\u0000-\u001f\u007f]/u.test(part)&&!/[. ]$/u.test(part)&&! /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(part));
const label=x=>typeof x==='string'&&x.trim().length>0&&x.length<=256&&!/[\u0000-\u001f\u007f]/u.test(x);
const ordered=x=>[...x].sort((a,b)=>a<b?-1:a>b?1:0);
function declarations(contract){
 if(!exact(contract,['schema','sourceEpoch','files','tests'])||contract.schema!==1||!label(contract.sourceEpoch)||!Array.isArray(contract.files)||!contract.files.length||contract.files.length>MAX_FILES||!Array.isArray(contract.tests)||!contract.tests.length||contract.tests.length>MAX_FILES)invalid();
 const paths=new Map(),caseNames=new Set(),ids=new Set(),directories=new Map();let total=0,references=0;
 for(const item of contract.files){
  if(!exact(item,['path','size','sha256'])||!name(item.path)||!Number.isSafeInteger(item.size)||item.size<0||item.size>MAX_BYTES||typeof item.sha256!=='string'||! /^[a-f0-9]{64}$/.test(item.sha256)||caseNames.has(item.path.normalize('NFC').toLowerCase()))invalid();
  total+=item.size;if(total>MAX_TOTAL_BYTES)invalid();paths.set(item.path,item);caseNames.add(item.path.normalize('NFC').toLowerCase());
 }
 for(const p of paths.keys())for(let i=p.indexOf('/');i!==-1;i=p.indexOf('/',i+1)){
  const dir=p.slice(0,i),key=dir.toLowerCase();
  if(caseNames.has(key)||(directories.has(key)&&directories.get(key)!==dir))invalid();
  directories.set(key,dir);
 }
 for(const item of contract.tests){
  if(!exact(item,['id','requires'])||!label(item.id)||ids.has(item.id)||!Array.isArray(item.requires)||!item.requires.length||new Set(item.requires).size!==item.requires.length||item.requires.some(p=>!paths.has(p)))invalid();
  references+=item.requires.length;if(references>MAX_REFERENCES)invalid();
  ids.add(item.id);
 }
 return {paths,directories:new Set(directories.values())};
}
const same=(a,b)=>a.dev===b.dev&&a.ino===b.ino&&a.nlink===b.nlink&&a.size===b.size&&a.mtimeMs===b.mtimeMs&&a.ctimeMs===b.ctimeMs;
async function digest(file,expected,meta){
 assertNoLinks(file);
 const fd=await open(file,constants.O_RDONLY|(constants.O_NOFOLLOW??0)|(constants.O_NONBLOCK??0));try{
  const before=await fd.stat();if(!before.isFile()||before.nlink!==1||before.size!==expected.size||!same(before,meta))return false;
  const h=createHash('sha256'),buffer=Buffer.alloc(128*1024);let total=0;
  for(;;){const {bytesRead}=await fd.read(buffer,0,buffer.length,null);if(!bytesRead)break;total+=bytesRead;if(total>expected.size)return false;h.update(buffer.subarray(0,bytesRead));}
  const after=await fd.stat();assertNoLinks(file);const path=await lstat(file);
  return total===expected.size&&same(after,before)&&path.isFile()&&!path.isSymbolicLink()&&same(path,before)&&h.digest('hex')===expected.sha256;
 }finally{await fd.close()}
}
// This is a declarative content identity, not an approval receipt or provenance claim.
function canonical(contract){
 const byKey=key=>(a,b)=>a[key]<b[key]?-1:a[key]>b[key]?1:0;
 return {schema:1,sourceEpoch:contract.sourceEpoch,
  files:contract.files.map(({path,size,sha256})=>({path,size,sha256})).sort(byKey('path')),
  tests:contract.tests.map(({id,requires})=>({id,requires:ordered(requires)})).sort(byKey('id'))};
}
// Requires caller-owned, exclusive, immutable staging. This inventory is not a sandbox.
export async function inspectFixtureInventory(root,contract){
 const {paths,directories}=declarations(contract),base=resolve(root);
 const observed=new Set(),matched=new Set(),different=[],extra=[],extraDirectories=[],errors=[];let count=0;
 async function visit(folder,prefix){
  assertNoLinks(folder);
  for await(const entry of await opendir(folder)){
   if(++count>MAX_FILES*4)throw Error('fixture inventory bound exceeded');
   const path=prefix?prefix+'/'+entry.name:entry.name,full=join(folder,entry.name);
   const st=await lstat(full);
   if(st.isDirectory()&&!st.isSymbolicLink()){
    if(!directories.has(path))extraDirectories.push(path);else await visit(full,path);
    continue;
   }
   const expected=paths.get(path);
   if(!expected){extra.push(path);continue}
   observed.add(path);
   if(st.isFile()&&!st.isSymbolicLink()&&st.nlink===1&&st.size===expected.size&&await digest(full,expected,st))matched.add(path);else different.push(path);
  }
 }
 let available=false;
 try{assertNoLinks(base);const meta=await lstat(base);available=meta.isDirectory()&&!meta.isSymbolicLink()}catch{}
 if(!available)errors.push('staging_unavailable');
 else try{await visit(base,'')}catch{errors.push('inventory_incomplete')}
 const missing=ordered([...paths.keys()].filter(p=>!observed.has(p))),status=missing.length||different.length||extra.length||extraDirectories.length||errors.length?'blocked':'fixture_ready';
 return {status,sourceEpoch:contract.sourceEpoch,manifestSha256:createHash('sha256').update(JSON.stringify(canonical(contract))).digest('hex'),expected:paths.size,matched:matched.size,missing,different:ordered(different),extra:ordered(extra),extraDirectories:ordered(extraDirectories),errors,tests:contract.tests.map(t=>({id:t.id,status:!errors.length&&t.requires.every(p=>matched.has(p))?'ready_for_review':'blocked'})),testExecutionAuthorized:false};
}

// The manifest is supplied by the operator, never discovered by traversing
// the project. An independently known literal SHA only binds file bytes;
// it does not authenticate the source/epoch, grant approval, or run tests.
const manifestLimit=1024*1024;
const authority=()=>({authority:'none',gate_effect:'none',testExecutionAuthorized:false});
const nextAction='Revise as dependências declaradas; recupere apenas os arquivos históricos da origem autorizada, em staging separado. Confira os hashes antes de nova inspeção.';
function blocked(reason_code){
 const actions={fixture_preflight_invalid_path:'Use manifesto JSON e staging distintos, com caminhos relativos portáteis dentro do repositório e sem links.',fixture_preflight_invalid_contract:'Declare cada dependência histórica como arquivo relativo em staging, com tamanho, SHA-256 e referências explícitas por teste. Não use caminhos externos ou dependências sem declaração.',fixture_preflight_manifest_digest:'Confirme o manifesto e seu SHA-256 registrados na transferência autorizada; não ajuste o hash para aceitar bytes alterados.'};
 return {status:'blocked',reason_code,...authority(),next_action:actions[reason_code]??nextAction};
}
function fault(code){throw Error('fixture_preflight_'+code)}
function uniqueJsonKeys(text){
 const stack=[];
 for(let i=0;i<text.length;i++){
  if(text[i]==='{'||text[i]==='['){stack.push(text[i]==='{'?new Set():null);if(stack.length>64)fault('invalid_input');}
  else if(text[i]==='}'||text[i]===']')stack.pop();
  else if(text[i]==='"'){
   const start=i;
   for(i++;i<text.length;){if(text[i]==='\\'){i+=2;continue;}if(text[i]==='"')break;i++;}
   let after=i+1;while(/\s/.test(text[after]??''))after++;
   if(text[after]===':'){
    const keys=stack.at(-1),key=JSON.parse(text.slice(start,i+1));
    if(!(keys instanceof Set)||keys.has(key))fault('invalid_input');keys.add(key);
   }
  }
 }
}
async function readManifest(path,expected){
 assertNoLinks(path);const initial=await lstat(path);
 if(!initial.isFile()||initial.isSymbolicLink()||initial.nlink!==1||initial.size<1||initial.size>manifestLimit)fault('invalid_input');
 const fd=await open(path,constants.O_RDONLY|(constants.O_NOFOLLOW??0)|(constants.O_NONBLOCK??0));
 let bytes;
 try{
  const before=await fd.stat();if(!before.isFile()||!same(initial,before))fault('invalid_input');
  bytes=Buffer.alloc(before.size);
  for(let at=0;at<bytes.length;){const {bytesRead}=await fd.read(bytes,at,bytes.length-at,at);if(!bytesRead)fault('invalid_input');at+=bytesRead;}
  if((await fd.read(Buffer.alloc(1),0,1,bytes.length)).bytesRead||!same(before,await fd.stat()))fault('invalid_input');
  assertNoLinks(path);if(!same(before,await lstat(path)))fault('invalid_input');
 }finally{await fd.close();}
 if(createHash('sha256').update(bytes).digest('hex')!==expected)fault('manifest_digest');
 const text=new TextDecoder('utf-8',{fatal:true}).decode(bytes);
 const value=JSON.parse(text);uniqueJsonKeys(text);return value;
}
export async function fixturePreflight(options){
 try{
  const {repo,staging,'manifest-file':manifest,'manifest-sha256':expected}=options;
  if(typeof repo!=='string'||!repo.trim()||!name(staging)||!name(manifest)||!manifest.endsWith('.json')||
     manifest.toLowerCase()===staging.toLowerCase()||manifest.toLowerCase().startsWith(staging.toLowerCase()+'/'))fault('invalid_path');
  if(typeof expected!=='string'||!/^[a-f0-9]{64}$/.test(expected))fault('manifest_digest');
  const root=resolve(repo);
  assertNoLinks(root);const rootStat=await lstat(root);if(!rootStat.isDirectory())fault('invalid_path');
  const stagingPath=contained(root,staging),manifestPath=contained(root,manifest);
  const value=await readManifest(manifestPath,expected);
  const result=await inspectFixtureInventory(stagingPath,value);
  return {...result,...authority(),manifestFileSha256:expected,
    next_action:result.status==='blocked'?nextAction:'Confira a origem e a aprovação aplicável antes da validação normal. Este inventário não é uma autorização de teste.'};
 }catch(error){
  const code=error?.message==='invalid fixture contract'?'fixture_preflight_invalid_contract':
   new Set(['fixture_preflight_invalid_path','fixture_preflight_invalid_input','fixture_preflight_manifest_digest']).has(error?.message)?error.message:'fixture_preflight_invalid_input';
  return blocked(code);
 }
}
