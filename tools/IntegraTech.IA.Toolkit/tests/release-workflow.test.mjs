import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,existsSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {main} from '../scripts/toolkit.mjs';
const api=()=>import('../scripts/lib/release-workflow.mjs');
function fixture(t){const repo=mkdtempSync(join(tmpdir(),'release-check-'));t.after(()=>rmSync(repo,{recursive:true,force:true}));mkdirSync(join(repo,'references'));writeFileSync(join(repo,'project.json'),JSON.stringify({name:'Fixture',is_model:false}));writeFileSync(join(repo,'references/business-context.json'),'{}');writeFileSync(join(repo,'app.mjs'),'export const value=1;');return {repo,id:'v1'};}
test('release draft cannot claim readiness from empty or caller-declared checks',async t=>{const f=fixture(t);const {initializeRelease,checkRelease}=await api();const draft=initializeRelease(f);assert.equal(draft.status,'draft');const result=checkRelease(f);assert.equal(result.status,'preparing');assert.ok(result.blockers.includes('delivery'));assert.ok(result.blockers.includes('approved_scope'));assert.ok(result.metric.satisfied<result.metric.required);assert.ok(result.metric.required>=9);});
test('release initialization is idempotent and model repositories stay protected',async t=>{const f=fixture(t);const {initializeRelease}=await api();initializeRelease(f);assert.equal(initializeRelease(f).status,'exists');writeFileSync(join(f.repo,'project.json'),JSON.stringify({name:'Fixture',is_model:true}));assert.throws(()=>initializeRelease({...f,id:'v2'}));});
test('release CLI exposes preparation and assessment without publishing',async t=>{const f=fixture(t);assert.equal((await main(['release-init','--repo',f.repo,'--id',f.id])).status,'draft');const result=await main(['release-check','--repo',f.repo,'--id',f.id,'--stage','production']);assert.equal(result.status,'preparing');assert.ok(result.blockers.includes('staging_validation'));});
test('local distribution refuses missing approval and unready candidates without creating output',async t=>{const f=fixture(t);const {initializeRelease,deployRelease}=await api();const draft=initializeRelease(f);const plan=JSON.parse(readFileSync(join(f.repo,draft.path),'utf8'));plan.target={kind:'local-artifact',environment:'staging',destination:join(tmpdir(),'must-not-be-created-release.zip'),rationale:'Synthetic fixture',research:[]};writeFileSync(join(f.repo,draft.path),JSON.stringify(plan));assert.throws(()=>deployRelease(f));assert.equal(existsSync(plan.target.destination),false);});
test('streaming distributes more than 32 MiB without overwriting, accepts exact hash only, and rejects oversized files and links',async t=>{
 const {releaseArtifact,releaseArtifactLimit}=await import('../scripts/lib/release-artifact.mjs');
 const {truncateSync,symlinkSync,linkSync}=await import('node:fs');
 const {createHash}=await import('node:crypto');
 const {repo}=fixture(t);
 mkdirSync(join(repo,'qa-artifacts'));
 const path='qa-artifacts/large.zip',src=join(repo,path),dst=join(repo,'copy.zip');
 const size=33*1024*1024,digest=createHash('sha256');
 const block=Buffer.alloc(1024*1024);
 for(let n=0;n<33;n++)digest.update(block);
 const artifact={path,sha256:digest.digest('hex')};
 writeFileSync(src,'');truncateSync(src,size);
 releaseArtifact(repo,artifact,dst);
 assert.throws(()=>releaseArtifact(repo,artifact,dst),{code:'EEXIST'});
 assert.equal(readFileSync(dst).length,size);
 assert.throws(()=>releaseArtifact(repo,{...artifact,sha256:'0'.repeat(64)},join(repo,'nonexistent.zip')), /alterado/);
 assert.equal(existsSync(join(repo,'nonexistent.zip')),false);
 const duplicate=join(repo,'hardlink.zip');
 linkSync(src,duplicate);
 assert.throws(()=>releaseArtifact(repo,artifact),/hardlink/);
 rmSync(duplicate);
 truncateSync(src,releaseArtifactLimit+1);
 assert.throws(()=>releaseArtifact(repo,artifact),/256 MiB/);
 if(process.platform!=='win32'){
  symlinkSync(src,join(repo,'qa-artifacts/link.zip'));
  assert.throws(()=>releaseArtifact(repo,{...artifact,path:'qa-artifacts/link.zip'}),/link/);
 }
});
test('Windows release destination syntax rejects ADS, reserved devices and ambiguous path components',async()=>{
 const {assertWindowsDestination}=await import('../scripts/lib/release-artifact.mjs');
 const unsafe=[
  'C:/f/arquivo.zip:ads','C:/f/arquivo.zip.','C:/f/arquivo.zip ',
  'C:/f./arquivo.zip','C:/f /arquivo.zip','C:/f/CON.zip','C:/f/PRN',
  'C:/AUX/arquivo.zip','C:/f/NUL.txt','C:/f/COM1.txt','C:/f/LPT9.txt','C:/f/COM¹.txt',
  '//?/C:/f/arquivo.zip','//./C:/f/arquivo.zip','C:/f/CON .zip',
 ];
 for(const path of unsafe)assert.throws(()=>assertWindowsDestination(path),/destino Windows inválido/,path);
 for(const path of ['C:/f/arquivo.zip','C:/f/./arquivo.zip','C:/f/COM10.zip','//servidor/share/arquivo.zip'])assert.doesNotThrow(()=>assertWindowsDestination(path),path);
});
