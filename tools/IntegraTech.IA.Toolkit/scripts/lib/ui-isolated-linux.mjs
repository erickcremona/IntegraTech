// Fixed web/React-Vite Linux profile. No external installation or model dispatch.
// The candidate is copied into an immutable input; only designated temporary
// output mounts are writable. The caller still reports Node tests separately.
import {lstatSync,existsSync,readFileSync,writeFileSync,mkdirSync,readdirSync,createReadStream,realpathSync,chmodSync,constants,openSync,fstatSync,closeSync,readlinkSync,copyFileSync,rmSync} from 'node:fs';
import {createHash,randomUUID} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {dirname,join,relative,isAbsolute,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {assertNoLinks,contained} from './paths.mjs';
import {owns} from './candidate.mjs';
import {parseUiReport} from './ui-report.mjs';
export const DOCKER_BACKEND='linux-docker-network-none-v1';
const digest=value=>createHash('sha256').update(value).digest('hex');
const executableDir=dirname(fileURLToPath(import.meta.url));
const browserMarker=/['"](?:@playwright\/test|playwright(?:-core)?|@axe-core\/playwright)(?:\/[^'"]*)?['"]/;
export function uiTestKind(path,bytes){
 const declared=/(?:^|\/)frontend\/tests?\/(?:.*\/)?[^/]+\.spec\.(?:mjs|cjs|js|ts|mts|cts)$/i.test(path);
 const jsTest=/\.(?:test|spec)\.(?:mjs|cjs|js|ts|mts|cts)$/.test(path);
 if(/^frontend\/tests\/(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_.-]+\.a11y\.spec\.mjs$/.test(path))return 'accessibility';
 if(/^frontend\/tests\/(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_.-]+\.spec\.mjs$/.test(path))return 'browser';
 if(declared || jsTest && (browserMarker.test(bytes?.toString('utf8')??'') || /(?:^|\/)frontend\/tests?\/browser\.test\./.test(path)))return 'unsupported_browser';
 return jsTest&&/\.(?:mjs|cjs|js)$/.test(path)?'node':null;
}
export {parseUiReport} from './ui-report.mjs';
export function uiPlan({buffers,frozen,requestedTests,requiredUiChecks}){
 const kinds=new Map([...buffers,...frozen].map(([p,b])=>[p,uiTestKind(p,b)]));
 const browserKinds=new Set(['browser','accessibility','unsupported_browser']);
 const requestedUi=requestedTests.filter(p=>browserKinds.has(kinds.get(p)));
 const frozenUi=frozen.filter(([p,b])=>browserKinds.has(uiTestKind(p,b))).map(([p,b])=>({path:p,kind:uiTestKind(p,b),sha256:digest(b)}));
 const uiRequired=requiredUiChecks.length>0||requestedUi.length>0||frozenUi.length>0||[...kinds.values()].some(k=>browserKinds.has(k));
 if(!uiRequired)return {required:false};
 if(JSON.stringify([...requiredUiChecks].sort())!==JSON.stringify(['ui_accessibility','ui_browser','ui_build']))return {required:true,reason:'isolated_ui_executor_unavailable'};
 if([...kinds.values()].includes('unsupported_browser'))return {required:true,reason:'unsupported_ui_test_runner'};
 const original=new Map(buffers);
 const candidateUi=requestedUi.map(path=>({path,kind:uiTestKind(path,original.get(path)),sha256:original.has(path)?digest(original.get(path)):null}));
 if(!candidateUi.some(x=>x.kind==='browser')||!candidateUi.some(x=>x.kind==='accessibility')||candidateUi.some(x=>!x.sha256))
  return {required:true,reason:'ui_tests_not_declared'};
 return {required:true,frozenUi,candidateUi};
}
// Read fresh, separately prepared, bounded public cache/browser trees. Do
// not mount host home, global npm cache or arbitrary user-supplied paths.
// Links, hardlinks, private-looking paths and special files are rejected.
async function sourceDigest(root,deadline){
 assertNoLinks(root);
 const rows=[];let total=0,count=0;
 async function walk(dir,prefix=''){
  for(const name of readdirSync(dir).sort()){
   if(Date.now()>=deadline)throw Error('timeout');
   const rel=prefix?prefix+'/'+name:name;
   if(/(^|\/)(?:\.git|\.ssh|\.aws|\.npmrc|secrets?|credentials|auth\.json|\.env(?:\.|$)|_logs)(?:\/|$)|\.(?:pem|pfx|key)$/i.test(rel))throw Error('ui_dependency_source_invalid');
   const file=contained(root,rel),stat=lstatSync(file);
   if(++count>20000)throw Error('ui_dependency_source_invalid');
   if(stat.isDirectory()){await walk(file,rel);continue;}
   if(!stat.isFile()||stat.nlink!==1||stat.size>512*1024*1024||(total+=stat.size)>1536*1024*1024)throw Error('ui_dependency_source_invalid');
   const hash=createHash('sha256');let seen=0;
   const fd=openSync(file,constants.O_RDONLY|constants.O_NOFOLLOW);
   try{
    const before=fstatSync(fd);
    if(!before.isFile()||before.nlink!==1||before.size!==stat.size||before.ino!==stat.ino||before.dev!==stat.dev)throw Error('ui_dependency_source_invalid');
    for await(const chunk of createReadStream(file,{fd,autoClose:false})){seen+=chunk.length;if(seen>stat.size||Date.now()>=deadline)throw Error('ui_dependency_source_invalid');hash.update(chunk);}
    const after=fstatSync(fd);
    if(seen!==stat.size||after.size!==before.size||after.mtimeMs!==before.mtimeMs||after.ctimeMs!==before.ctimeMs)throw Error('ui_dependency_source_invalid');
   }finally{closeSync(fd);}
   rows.push([rel,hash.digest('hex')]);
  }
 }
 await walk(root);
 if(!rows.length)throw Error('ui_dependency_source_invalid');
 return digest(JSON.stringify(rows));
}
const blocked=(reason,started=false)=>({status:'blocked',reason_code:reason,execution_started:started});
const officialPackages=[['react','19.3.1'],['react-dom','19.3.1'],['vite','8.3.7'],['@playwright/test','1.65.0'],['playwright','1.65.0'],['playwright-core','1.65.0'],['@axe-core/playwright','4.14.0']];
export function verifyUiPackage(pkg,lock){
 if(!['vite build','tsc --noEmit && vite build'].includes(pkg?.scripts?.build)||lock?.lockfileVersion!==3||!lock.packages)return false;
 for(const [name,version]of officialPackages){
  const entry=lock.packages['node_modules/'+name];
  if(entry?.version!==version||entry.resolved!=='https://registry.npmjs.org/'+name+'/-/'+name.split('/').at(-1)+'-'+version+'.tgz')return false;
 }
 for(const [path,entry] of Object.entries(lock.packages)){
  if(path==='')continue;
  try{const url=new URL(entry.resolved);if(!path.startsWith('node_modules/')||url.origin!=='https://registry.npmjs.org'||url.username||url.password||url.search||url.hash||!/^sha512-[A-Za-z0-9+/=]+$/.test(entry.integrity??'')||entry.link)return false;}catch{return false;}
 }
 return true;
}
const docker='/usr/bin/docker';
const sourceRecipe='integratech-ui-node24.24-playwright1.65-official-runtime-v1';
const env={PATH:'/usr/bin:/bin',DOCKER_CONFIG:'/nonexistent-integratech-local-docker-config'};
const hostArgs=['--host','unix:///var/run/docker.sock'];
function dockerCommand(args,options={}){
 return spawnSync(docker,[...hostArgs,...args],{env,encoding:'utf8',timeout:5000,maxBuffer:2*1024*1024,killSignal:'SIGKILL',...options});
}
function inspectImage(id){
 const result=dockerCommand(['image','inspect',id,'--format','{{json .}}']);
 if(result.status!==0||result.error)throw Error('isolated_ui_executor_unavailable');
 const image=JSON.parse(result.stdout);
 const labels=image.Config?.Labels??{};
 if(image.Id!==id||image.Os!=='linux'||image.Config?.Volumes&&Object.keys(image.Config.Volumes).length||image.Config?.Env?.some(row=>/TOKEN|SECRET|CREDENTIAL|API_KEY|GITHUB_/i.test(row.split('=')[0]))||labels['org.integratech.ui.recipe']!==sourceRecipe||!/^sha256:[a-f0-9]{64}$/.test(labels['org.integratech.ui.base']??''))throw Error('ui_dependency_source_invalid');
 return {base_image_digest:labels['org.integratech.ui.base'],recipe:sourceRecipe};
}
async function computeSourceManifest(repo,deadline){
 const root=contained(repo,'qa-artifacts/ui-executor'),cache=contained(root,'npm-cache'),browsers=contained(root,'browsers');
 if(!existsSync(cache)||!existsSync(browsers))throw Error('isolated_ui_executor_unavailable');
 if(readdirSync(cache).some(name=>name!=='_cacache')||!existsSync(join(cache,'_cacache')))throw Error('ui_dependency_source_invalid');
 if(!readdirSync(browsers).every(name=>/^(?:chromium_headless_shell|chromium|ffmpeg)-\d+$/.test(name)))throw Error('ui_dependency_source_invalid');
 const idFile=contained(root,'docker-image-id');if(!existsSync(idFile)||lstatSync(idFile).size>128)throw Error('isolated_ui_executor_unavailable');
 const image_id=readFileSync(idFile,'utf8').trim();if(!/^sha256:[a-f0-9]{64}$/.test(image_id))throw Error('ui_dependency_source_invalid');
 const image=inspectImage(image_id);
 const pkg=readFileSync(contained(repo,'frontend/package.json')),lock=readFileSync(contained(repo,'frontend/package-lock.json'));
 if(!verifyUiPackage(JSON.parse(pkg),JSON.parse(lock)))throw Error('ui_package_contract');
 return {schema_version:1,backend:DOCKER_BACKEND,source_preparation:'explicit_public_lockfile_and_official_playwright',image_id,...image,package_sha256:digest(pkg),lock_sha256:digest(lock),cache_sha256:await sourceDigest(cache,deadline),browser_sha256:await sourceDigest(browsers,deadline)};
}
// Explicit operator/CI recording of prepared public sources. This is local
// observed identity, not an externally authenticated provenance attestation.
export async function recordUiSources(repo){
 if(process.platform!=='linux'||!existsSync(docker)||process.getuid()===0)throw Error('isolated_ui_executor_unavailable');
 const manifest=await computeSourceManifest(repo,Date.now()+120000);
 const target=contained(repo,'qa-artifacts/ui-executor/source-manifest.json');
 writeFileSync(target,JSON.stringify(manifest,null,2)+'\n',{flag:'wx',mode:0o600});
 return manifest;
}
export async function prepareUiSource({repo,deadline}){
 if(process.platform!=='linux'||!existsSync(docker)||process.getuid()===0)return blocked('isolated_ui_executor_unavailable');
 try{
  const manifestFile=contained(repo,'qa-artifacts/ui-executor/source-manifest.json');
  if(!existsSync(manifestFile)||lstatSync(manifestFile).size>8192)return blocked('isolated_ui_executor_unavailable');
  const bytes=readFileSync(manifestFile),actual=await computeSourceManifest(repo,deadline);
  if(JSON.stringify(JSON.parse(bytes))!==JSON.stringify(actual))return blocked('ui_dependency_source_changed');
  return {status:'ready',repo:realpathSync(repo),cache:contained(repo,'qa-artifacts/ui-executor/npm-cache'),browsers:contained(repo,'qa-artifacts/ui-executor/browsers'),manifest:actual,manifest_sha256:digest(bytes)};
 }catch(error){return blocked(['timeout','isolated_ui_executor_unavailable','ui_dependency_source_invalid','ui_package_contract'].includes(error.message)?error.message:'ui_dependency_source_invalid');}
}
const pairDigest=rows=>digest(JSON.stringify(rows.map(r=>[r.path,r.sha256]).sort(([a],[b])=>a.localeCompare(b,'en'))));
export function validUiExecution(value){
 if(value?.backend!==DOCKER_BACKEND||value.isolation!=='verified'||!/^sha256:[a-f0-9]{64}$/.test(value.image_id??'')||!['cache_sha256','browser_sha256','source_manifest_sha256','inputs_sha256','oracles_sha256','frozen_dependencies_sha256','candidate_dependencies_sha256','frozen_dist_sha256','candidate_dist_sha256'].every(k=>/^[a-f0-9]{64}$/.test(value[k]??'')))return false;
 return Array.isArray(value.frozen_test_files)&&Array.isArray(value.candidate_test_files)&&['browser','accessibility'].every(kind=>value.candidate_test_files.some(x=>x.kind===kind))&&[...value.frozen_test_files,...value.candidate_test_files].every(x=>typeof x.path==='string'&&/^[a-f0-9]{64}$/.test(x.sha256??'')&&Number.isSafeInteger(x.test_count)&&x.test_count>0&&['browser','accessibility'].includes(x.kind));
}
export function uiExecutionMatchesState(value,state){
 if(!validUiExecution(value))return false;
 const roots=[...state.ownership.read,...state.ownership.write],owned=state.engineering.files.filter(f=>owns(roots,f.path));
 if(value.inputs_sha256!==pairDigest(owned)||value.oracles_sha256!==pairDigest(state.oracle_files??[]))return false;
 const uiRows=rows=>rows.filter(r=>['browser','accessibility'].includes(uiTestKind(r.path))).map(r=>[r.path,r.sha256,uiTestKind(r.path)]).sort(([a],[b])=>a.localeCompare(b,'en'));
 const observed=rows=>rows.map(r=>[r.path,r.sha256,r.kind]).sort(([a],[b])=>a.localeCompare(b,'en'));
 const requested=new Set(state.delegation.evidence_required??[]);
 return JSON.stringify(uiRows(state.oracle_files??[]))===JSON.stringify(observed(value.frozen_test_files))&&JSON.stringify(uiRows(owned.filter(r=>requested.has(r.path))))===JSON.stringify(observed(value.candidate_test_files));
}
// npm creates internal relative symlinks under node_modules/.bin. Permit
// links only within that prepared tree, validate targets, reject special,
// hardlinked or setuid/setgid paths, and hash both file bytes and link
// targets. The tree is subsequently mounted readonly to candidate processes.
function treeDigest(root,deadline,{links=false}={}){
 const rows=[];let count=0,total=0;
 function visit(dir,prefix=''){
  for(const name of readdirSync(dir).sort()){
   if(Date.now()>=deadline)throw Error('timeout');
   const path=prefix?prefix+'/'+name:name,full=join(dir,name),st=lstatSync(full);
   if(++count>20000||(st.mode&0o6000))throw Error('ui_generated_inventory_invalid');
   if(st.isSymbolicLink()){
    const to=readlinkSync(full),resolved=relative(root,realpathSync(full));
    if(!links||isAbsolute(to)||isAbsolute(resolved)||resolved==='..'||resolved.startsWith('../')||!resolved)throw Error('ui_generated_inventory_invalid');
    rows.push([path,'link',to]);continue;
   }
   if(st.isDirectory()){visit(full,path);continue;}
   if(!st.isFile()||st.nlink!==1||st.size>128*1024*1024||(total+=st.size)>768*1024*1024)throw Error('ui_generated_inventory_invalid');
   const bytes=readFileSync(full);if(bytes.length!==st.size)throw Error('ui_generated_inventory_invalid');rows.push([path,'file',digest(bytes),st.mode&0o111]);
  }
 }
 visit(root);
 if(!rows.length)throw Error('ui_generated_inventory_invalid');
 return digest(JSON.stringify(rows));
}
export function parseUiNodeTap(output,path){
 const summary=output.match(/(?:^|\n)1\.\.(\d+)\n# tests (\d+)\n# suites (\d+)\n# pass (\d+)\n# fail (\d+)\n# cancelled (\d+)\n# skipped (\d+)\n# todo (\d+)\n# duration_ms [0-9.]+\n?$/);
 if(!summary||Number(summary[4])<1||Number(summary[5])!==0||Number(summary[6])!==0||Number(summary[7])!==0||Number(summary[8])!==0||Number(summary[4])!==Number(summary[2])||Number(summary[1])<1)return 0;
 if(output.split(/\r?\n/).some(line=>['# Subtest: '+path,'# Subtest: /candidate/'+path].includes(line)))return 0;
 return Number(summary[4]);
}
function readonlyStage(dir){
 for(const name of readdirSync(dir)){
  const file=join(dir,name),st=lstatSync(file);
  if(st.isDirectory())readonlyStage(file);
  else if(st.isFile())chmodSync(file,0o444);
  else throw Error('ui_generated_inventory_invalid');
 }
}
function noMountInjection(path){return !/[,\r\n]/.test(path);}
function dockerRun({source,staging,mounts,entry,args,deadline,uid,gid,workingDir='/candidate/frontend'}){
 const identity=randomUUID(),name='integratech-ui-'+identity,label='org.integratech.ui-run='+identity;
 let id;
 const expectedUser=uid+':'+gid;
 if(mounts.some(([path])=>!noMountInjection(path)))throw Error('ui_dependency_source_invalid');
 const create=['create','--pull','never','--name',name,'--label',label,'--network','none','--ipc','private','--read-only','--user',expectedUser,'--cap-drop','ALL','--security-opt','no-new-privileges','--pids-limit','256','--memory','3g','--cpus','2','--shm-size','256m','--tmpfs','/tmp:rw,nosuid,nodev,size=768m,mode=1777','--env','HOME=/tmp/home','--env','PLAYWRIGHT_BROWSERS_PATH=/browsers','--workdir',workingDir];
 for(const [path,target,writable=false]of mounts)create.push('--mount','type=bind,source='+path+',target='+target+(writable?'':',readonly'));
 create.push('--entrypoint',entry,source.manifest.image_id,...args);
 const inspect=()=>dockerCommand(['container','inspect',id,'--format','{{json .}}']);
 const list=()=>dockerCommand(['ps','-aq','--filter','label='+label],{maxBuffer:4096});
 let started=false;
 try{
  const pre=deadline-Date.now();if(pre<1)return blocked('timeout');
  const created=dockerCommand(create,{cwd:staging,timeout:Math.min(10000,pre)});
  if(created.status!==0||created.error||!/^[a-f0-9]{64}$/.test(created.stdout.trim()))return blocked('isolated_ui_executor_unavailable');
  id=created.stdout.trim();
  const inspected=inspect();if(inspected.status!==0||inspected.error)return blocked('ui_backend_probe');
  const config=JSON.parse(inspected.stdout),host=config.HostConfig;
  const binds=config.Mounts.filter(m=>m.Type==='bind');
  if(config.Id!==id||config.Image!==source.manifest.image_id||config.Config.User!==expectedUser||config.Config.Labels?.['org.integratech.ui-run']!==identity||
     host.NetworkMode!=='none'||host.IpcMode!=='private'||host.PidMode==='host'||host.Privileged||host.ReadonlyRootfs!==true||!host.CapDrop?.includes('ALL')||!host.SecurityOpt?.some(x=>x.startsWith('no-new-privileges'))||
     binds.length!==mounts.length||mounts.some(([path,target,writable=false])=>!binds.some(m=>m.Source===path&&m.Destination===target&&m.RW===writable)))return blocked('ui_backend_probe');
  const left=deadline-Date.now();if(left<1)return blocked('timeout');
  started=true;
  const executed=dockerCommand(['start','-a',id],{cwd:staging,timeout:left});
  const finished=inspect();
  if(finished.status!==0||finished.error)return blocked('ui_cleanup_unconfirmed',true);
  const state=JSON.parse(finished.stdout).State;
  if(executed.error||state.Running||state.OOMKilled||executed.status!==state.ExitCode)return blocked(executed.error?.code==='ETIMEDOUT'?'timeout':'ui_executor_failed',true);
  return {status:state.ExitCode===0?'passed':'failed',stdout:executed.stdout,execution_started:true};
 }finally{
  // Creation timeout may still have created a stopped container. Resolve only
  // this unpredictable label, then remove our exact ID and confirm absence.
  let alive=list();if(alive.status!==0||alive.error)throw Error('ui_cleanup_unconfirmed');
  const ids=alive.stdout.trim().split(/\s+/).filter(Boolean);
  if(ids.length>1||ids.some(value=>!/^[a-f0-9]{12,64}$/.test(value))||id&&ids.length&&!id.startsWith(ids[0]))throw Error('ui_cleanup_unconfirmed');
  if(ids.length){const removed=dockerCommand(['rm','-f',id??ids[0]]);if(removed.status!==0||removed.error)throw Error('ui_cleanup_unconfirmed');}
  alive=list();if(alive.status!==0||alive.error||alive.stdout.trim())throw Error('ui_cleanup_unconfirmed');
 }
}
const node='/usr/local/bin/node';
const outputs=['node_modules','dist','test-results','playwright-report'];
function prepareMounts(root,stage){
 readonlyStage(root);
 for(const dir of outputs)mkdirSync(join(root,'frontend',dir),{recursive:false});
 const deps=join(stage,'dependencies'),dist=join(stage,'dist');mkdirSync(deps);mkdirSync(dist);
 return {deps,dist};
}
export async function executeUi({source,staging,candidate,supplement,plan,deadline,inputsHash,oraclesHash,nodeFrozen,nodeRequested}){
 let started=false;
 const uid=process.getuid(),gid=process.getgid();
 const sentinel=join(staging,'host-only-sentinel');writeFileSync(sentinel,'synthetic sentinel only');
 const probe=join(executableDir,'ui-sandbox-driver.mjs');
 const status=(reason,productFailure=false)=>({status:productFailure?'failed':'blocked',reason_code:reason,execution_started:started});
 const run=(root,files,nodeFiles,label)=>{
  const stage=join(staging,'ui-'+label);mkdirSync(stage);
  const {deps,dist}=prepareMounts(root,stage),pkgDir=join(stage,'metadata');mkdirSync(pkgDir);mkdirSync(join(pkgDir,'node_modules'));
  for(const path of ['package.json','package-lock.json'])copyFileSync(join(root,'frontend',path),join(pkgDir,path));
  const pkg=JSON.parse(readFileSync(join(pkgDir,'package.json'))),lock=readFileSync(join(pkgDir,'package-lock.json'));
  if(!verifyUiPackage(pkg,JSON.parse(lock))||digest(lock)!==source.manifest.lock_sha256||digest(readFileSync(join(pkgDir,'package.json')))!==source.manifest.package_sha256)return status('ui_dependency_source_changed');
  readonlyStage(pkgDir);
  const job=join(stage,'probe.json');writeFileSync(job,JSON.stringify({checkout_path:source.repo,sentinel,uid,backend:DOCKER_BACKEND}),{mode:0o444});
  const runner=(mounts,args,workdir='/candidate/frontend')=>{
   const r=dockerRun({source,staging,mounts,entry:node,args,deadline,uid,gid,workingDir:workdir});started ||= r.execution_started===true;return r;
  };
  // Restore sees only lock/package metadata, immutable public cache, and
  // one writable staging dependency directory; it never sees candidate code.
  let r=runner([[pkgDir,'/candidate/frontend'],[deps,'/candidate/frontend/node_modules',true],[source.cache,'/npm-source'],[job,'/job.json'],[probe,'/runner/driver.mjs']],['/runner/driver.mjs','restore']);
  if(r.status!=='passed'||r.stdout.trim()!=='restore_passed')return status('ui_dependency_restore');
  const depsHash=treeDigest(deps,deadline,{links:true});
  const base=[[root,'/candidate'],[deps,'/candidate/frontend/node_modules']];
  // The trusted browser probe runs with metadata only, before Vite/candidate
  // code and with verified readonly packages. It cannot be modified by tests.
  r=runner([[pkgDir,'/candidate/frontend'],[deps,'/candidate/frontend/node_modules'],[source.browsers,'/browsers'],[job,'/job.json'],[probe,'/runner/driver.mjs']],['/runner/driver.mjs','browser']);
  if(r.status!=='passed'||r.stdout.trim()!=='browser_probe_passed')return status('ui_browser_unavailable');
  // No host-controlled candidate code precedes UI validation. Node tests run
  // with immutable source and isolated loopback/storage in each container.
  const nodeResults=[];
  for(const f of nodeFiles){
   r=runner(base,['--test','--test-reporter=tap','--test-isolation=process','/candidate/'+f.path],'/candidate');
   const count=r.status==='passed'?parseUiNodeTap(r.stdout,f.path):0;
   if(!count)return status('ui_node_tests_failed',r.status==='failed');
   nodeResults.push({...f,test_count:count});
  }
  const buildMounts=[...base,[dist,'/candidate/frontend/dist',true]];
  if(pkg.scripts.build.startsWith('tsc ')){r=runner(buildMounts,['/candidate/frontend/node_modules/typescript/bin/tsc','--noEmit']);if(r.status!=='passed')return status('ui_build_failed',r.status==='failed');}
  r=runner(buildMounts,['/candidate/frontend/node_modules/vite/bin/vite.js','build','--configLoader','runner']);
  if(r.status!=='passed'||!existsSync(join(dist,'index.html')))return status('ui_build_failed',r.status==='failed');
  const distHash=treeDigest(dist,deadline);
  const cfg=join(stage,'playwright.config.mjs');
  writeFileSync(cfg,"export default {testDir:'/candidate/frontend/tests',timeout:120000,retries:0,workers:1,forbidOnly:true,use:{headless:true},outputDir:'/tmp/test-results'};",{mode:0o444});
  const browserResults=[];
  const testMounts=[...base,[dist,'/candidate/frontend/dist'],[source.browsers,'/browsers'],[cfg,'/runner/playwright.config.mjs']];
  for(const f of files){
   const path=f.path.slice('frontend/tests/'.length),regex=path.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'$';
   r=runner(testMounts,['/candidate/frontend/node_modules/@playwright/test/cli.js','test','--config','/runner/playwright.config.mjs','--reporter=json','--workers=1','--retries=0','--forbid-only',regex]);
   let count=0;
   if(r.status==='passed'){try{count=parseUiReport(JSON.parse(r.stdout),path,f.kind==='accessibility');}catch{}}
   if(!count)return status(f.kind==='accessibility'?'ui_accessibility_failed':'ui_browser_failed',r.status==='failed');
   browserResults.push({...f,test_count:count});
  }
  if(treeDigest(deps,deadline,{links:true})!==depsHash||treeDigest(dist,deadline)!==distHash)return status('ui_generated_inventory_changed');
  if(outputs.some(dir=>readdirSync(join(root,'frontend',dir)).length))return status('ui_output_escaped');
  return {status:'passed',browserResults,nodeResults,depsHash,distHash};
 };
 try{
  const frozen=run(candidate,plan.frozenUi,nodeFrozen,'frozen');if(frozen.status!=='passed')return frozen;
  const current=run(supplement,plan.candidateUi,nodeRequested,'candidate');if(current.status!=='passed')return current;
  const again=await prepareUiSource({repo:source.repo,deadline});
  if(again.status!=='ready'||again.manifest_sha256!==source.manifest_sha256)return status('ui_dependency_source_changed');
  const evidence={backend:DOCKER_BACKEND,isolation:'verified',image_id:source.manifest.image_id,cache_sha256:source.manifest.cache_sha256,browser_sha256:source.manifest.browser_sha256,source_manifest_sha256:source.manifest_sha256,inputs_sha256:inputsHash,oracles_sha256:oraclesHash,frozen_dependencies_sha256:frozen.depsHash,candidate_dependencies_sha256:current.depsHash,frozen_dist_sha256:frozen.distHash,candidate_dist_sha256:current.distHash,frozen_test_files:frozen.browserResults,candidate_test_files:current.browserResults};
  if(!validUiExecution(evidence))return status('ui_evidence_invalid');
  return {status:'passed',execution_started:started,evidence,nodeResults:[...frozen.nodeResults,...current.nodeResults]};
 }catch(error){if(error.message==='ui_cleanup_unconfirmed')started=true;return status(['ui_cleanup_unconfirmed','timeout','ui_generated_inventory_invalid'].includes(error.message)?error.message:'ui_executor_failed');}
}
