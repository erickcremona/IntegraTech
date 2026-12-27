// Public synthetic backend fixture, no product/teacher data or model calls.
// --prepare materializes fresh source only; --verify invokes the real validator.
import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync,readFileSync,cpSync,existsSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {inventory,fingerprint} from '../../../scripts/lib/candidate.mjs';
import {validateIsolated} from '../../../scripts/lib/isolated-validation.mjs';
import {recordUiSources,authorizeUiSource,pendingUiDockerJournal} from '../../../scripts/lib/ui-isolated-linux.mjs';
const [, ,action,folder,browserMode='shell']=process.argv;
assert.ok(['--prepare','--record-source','--verify'].includes(action)&&folder&&['shell','full'].includes(browserMode));
const repo=resolve(folder);
const tests=['tests/domain.test.mjs','frontend/tests/journey.spec.mjs','frontend/tests/journey.a11y.spec.mjs','tests/built-assets.test.mjs'];
const postBuildNodeTests=[tests[3]];
if(action==='--prepare'){
 assert.equal(existsSync(repo),false);
 mkdirSync(join(repo,'frontend/tests'),{recursive:true});mkdirSync(join(repo,'tests'));
 const fixture=fileURLToPath(new URL('../../../fabrica/ui/react-vite/',import.meta.url));
 for(const file of ['package.json','package-lock.json','index.html','tsconfig.json'])cpSync(join(fixture,file),join(repo,'frontend',file));
 cpSync(join(fixture,'src'),join(repo,'frontend/src'),{recursive:true});
 writeFileSync(join(repo,tests[0]),"import test from 'node:test';import assert from 'node:assert/strict';import {existsSync} from 'node:fs';test('synthetic domain without compiled assets',()=>{assert.equal(2+2,4);assert.equal(existsSync('frontend/dist/index.html'),false)});");
 writeFileSync(join(repo,tests[3]),`import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync,readdirSync,writeFileSync} from 'node:fs';
 test('real compiled index and script exist in readonly generated mount',()=>{
  const html=readFileSync('frontend/dist/index.html','utf8');assert.match(html,/<script[^>]+type="module"/);const js=readdirSync('frontend/dist/assets').find(name=>name.endsWith('.js'));assert.ok(js);assert.ok(readFileSync('frontend/dist/assets/'+js).length>0);
  assert.throws(()=>writeFileSync('frontend/dist/forbidden-fixture-write.txt','synthetic'),error=>['EROFS','EACCES','EPERM'].includes(error.code));
 });`);
 const helper=`import {test,expect} from '@playwright/test';
import {preview} from 'vite';
let server;
test.beforeAll(async()=>{server=await preview({preview:{host:'127.0.0.1',port:0,open:false}});});
test.afterAll(async()=>{await new Promise((resolve,reject)=>server.httpServer.close(err=>err?reject(err):resolve()));});
const url=()=> 'http://127.0.0.1:'+server.httpServer.address().port;
`;
 const microphone=browserMode==='full'?`
test.use({launchOptions:{args:['--use-fake-device-for-media-stream']}});
test('actual synthetic microphone through the selected local browser',async({page,context})=>{
 await page.goto(url());
 await context.grantPermissions(['microphone'],{origin:url()});
 // A fixture-only button creates a real user gesture; browser and
 // MediaRecorder remain native. No physical microphone or external input.
 await page.evaluate(()=>{
  const button=document.createElement('button');button.textContent='Synthetic microphone verification';document.body.append(button);
  window.syntheticCapture=new Promise((resolve,reject)=>button.addEventListener('click',async()=>{
   let stream;
   try{
    stream=await navigator.mediaDevices.getUserMedia({audio:true,video:false});
    const tracks=stream.getAudioTracks();
    if(tracks.length!==1||stream.getVideoTracks().length!==0||tracks[0].readyState!=='live')throw Error('audio stream not observed');
    const result=await new Promise((resolve,reject)=>{
     const recorder=new MediaRecorder(stream);let bytes=0,started=false;
     const timeout=setTimeout(()=>{if(recorder.state!=='inactive')recorder.stop();reject(Error('synthetic recording timed out'));},5000);
     recorder.addEventListener('start',()=>{started=true;},{once:true});
     recorder.addEventListener('error',()=>{clearTimeout(timeout);reject(Error('recording failed'));},{once:true});
     recorder.addEventListener('dataavailable',e=>{bytes+=e.data.size;if(bytes>0&&recorder.state==='recording')recorder.stop();});
     recorder.addEventListener('stop',()=>{clearTimeout(timeout);resolve({bytes,started,inactive:recorder.state==='inactive'});},{once:true});
     recorder.start(100);
    });
    stream.getTracks().forEach(track=>track.stop());
    resolve({...result,released:tracks[0].readyState==='ended'});
   }catch(error){stream?.getTracks().forEach(track=>track.stop());reject(error);}
  },{once:true}));
 });
 await page.getByRole('button',{name:'Synthetic microphone verification'}).click();
 const result=await page.evaluate(()=>window.syntheticCapture);
 expect(result.started).toBe(true);expect(result.inactive).toBe(true);expect(result.released).toBe(true);expect(result.bytes).toBeGreaterThan(0);
});`:'';
 writeFileSync(join(repo,tests[1]),helper+`test('real neutral reference interaction',async({page})=>{
 await page.goto(url());await expect(page.getByRole('heading',{level:1})).toHaveText('Um ponto de partida para a interface.');
 await page.keyboard.press('Tab');await expect(page.getByRole('link',{name:'Ir para o conteúdo'})).toBeFocused();
 await page.getByRole('radio',{name:'Erro',exact:true}).check();
 await page.getByRole('button',{name:'Tentar novamente'}).click();
 await expect(page.getByRole('heading',{name:'Demonstração concluída',exact:true})).toBeVisible();
});`+microphone);
 writeFileSync(join(repo,tests[2]),helper+`import AxeBuilder from '@axe-core/playwright';
test('actual axe on the local Chrome rendered page',async({page})=>{
 await page.goto(url());const axe=await new AxeBuilder({page}).analyze();
 expect(axe.violations).toHaveLength(0);expect(axe.passes.length).toBeGreaterThan(0);
 await test.info().attach('axe-initial-state',{body:JSON.stringify(axe),contentType:'application/json'});
 await page.getByRole('radio',{name:'Erro',exact:true}).check();
 await expect(page.getByRole('button',{name:'Tentar novamente'})).toBeVisible();
 const errorState=await new AxeBuilder({page}).analyze();
 expect(errorState.violations).toHaveLength(0);expect(errorState.passes.length).toBeGreaterThan(0);
 await test.info().attach('axe-error-state',{body:JSON.stringify(errorState),contentType:'application/json'});
});`);
 console.log('Synthetic fixture materialized; no model or real data.');
}else if(action==='--record-source'){
 const measured=await recordUiSources(repo);
 assert.equal(measured.manifest.browser_distribution,browserMode==='full'?'chromium-full-v1':undefined);
 const root=join(repo,'qa-artifacts/ui-executor');mkdirSync(join(root,'evidence'));
 writeFileSync(join(root,'evidence/synthetic.json'),JSON.stringify({manifest_sha256:measured.sha256,scope:'synthetic_fixture',source_type:'synthetic_fixture_ci',reference:'Synthetic GitHub CI fixture only; not approval of product source.'}));
 console.log(JSON.stringify(authorizeUiSource({repo,manifestSha256:measured.sha256,sourceReference:'evidence/synthetic.json',approvedBy:'CI synthetic fixture',scope:'synthetic_fixture'})));
}else{
 const files=Object.fromEntries(inventory(repo).map(x=>[x.path,x.sha256]));
 const oracleRoot=join(repo,'qa-artifacts/ui-executor/frozen-oracles');mkdirSync(oracleRoot,{recursive:true});
 for(const path of tests){const target=join(oracleRoot,path);mkdirSync(dirname(target),{recursive:true});const source=readFileSync(join(repo,path));writeFileSync(target,path===tests[3]?source.toString('utf8')+"\ntest('frozen-only compiled stylesheet',()=>assert.ok(readdirSync('frontend/dist/assets').some(name=>name.endsWith('.css'))));\n":source);}
 const oracles={root:oracleRoot,files:Object.fromEntries(tests.map(path=>[path,fingerprint(readFileSync(join(oracleRoot,path)))]))};
 assert.notEqual(oracles.files[tests[3]],files[tests[3]]);
 const journalRoot=join(repo,'qa-artifacts/ui-executor/fixture-journal');mkdirSync(journalRoot,{recursive:true});
 const uiJournal={root:journalRoot,run_id:'synthetic-fixture',candidate_sha256:fingerprint(inventory(repo))};
 const result=await validateIsolated({repo,files,uiJournal,profile:'node-tests-v1',oracles,requestedTests:tests,postBuildNodeTests,requiredUiChecks:['ui_build','ui_browser','ui_accessibility'],uiFramework:'react-vite',allowSyntheticFixture:true,timeoutMs:120000});
 console.log(JSON.stringify(result,null,2));
 assert.equal(result.status,'passed',result.reason_code);
 assert.equal(pendingUiDockerJournal(journalRoot),false);
 assert.equal(result.execution_mode,'isolated');assert.equal(result.isolation,'verified');
 assert.equal(result.ui_execution.backend,'linux-docker-network-none-v1');assert.equal(result.ui_execution.isolation,'verified');
 assert.equal(result.ui_execution.image_id,readFileSync(join(repo,'qa-artifacts/ui-executor/docker-image-id'),'utf8').trim());
 assert.ok(['inventory','frozen_oracles','host_controls','node-tests-v1','ui_build','ui_browser','ui_accessibility'].every(id=>result.checks.some(check=>check.id===id&&check.code===0)));
 assert.ok(tests.every(path=>result.test_files.some(f=>f.path===path&&f.sha256===files[path]&&Number.isSafeInteger(f.test_count)&&f.test_count>0)));
 assert.equal(result.ui_execution.frozen_test_files.length,3);assert.equal(result.ui_execution.candidate_test_files.length,3);
 assert.deepEqual(result.ui_execution.frozen_test_files.find(row=>row.path===tests[3]),{path:tests[3],sha256:oracles.files[tests[3]],kind:'node_after_build',test_count:2,dist_sha256:result.ui_execution.frozen_dist_sha256});
 assert.deepEqual(result.ui_execution.candidate_test_files.find(row=>row.path===tests[3]),{path:tests[3],sha256:files[tests[3]],kind:'node_after_build',test_count:1,dist_sha256:result.ui_execution.candidate_dist_sha256});
 for(const rows of [result.ui_execution.frozen_test_files,result.ui_execution.candidate_test_files])assert.equal(rows.find(row=>row.path===tests[1]).test_count,browserMode==='full'?2:1);
 assert.deepEqual(Object.fromEntries(inventory(repo).map(x=>[x.path,x.sha256])),files);
 // Adversarial preflight checks on this synthetic fixture only; do not start
 // any candidate process with absent oracles or substituted source identity.
 const options={repo,files,uiJournal,profile:'node-tests-v1',requestedTests:tests,postBuildNodeTests,requiredUiChecks:['ui_build','ui_browser','ui_accessibility'],uiFramework:'react-vite',allowSyntheticFixture:true,timeoutMs:120000};
 const invalid=await validateIsolated({...options,oracles,postBuildNodeTests:[tests[1]]});assert.equal(invalid.status,'blocked');assert.equal(invalid.reason_code,'ui_post_build_tests_invalid');assert.equal(invalid.execution_started,false);
 const missing=await validateIsolated({...options,oracles:{root:repo,files:{[tests[0]]:files[tests[0]]}}});
 assert.equal(missing.status,'blocked');assert.equal(missing.reason_code,'ui_frozen_oracles_missing');assert.equal(missing.execution_started,false);
 const root=join(repo,'qa-artifacts/ui-executor'),manifestPath=join(root,'source-manifest.json'),manifest=readFileSync(manifestPath);
 try{
  writeFileSync(manifestPath,manifest.toString()+' ');
  const altered=await validateIsolated({...options,oracles});
  assert.equal(altered.status,'blocked');assert.equal(altered.reason_code,'ui_source_approval_required');assert.equal(altered.execution_started,false);
 }finally{writeFileSync(manifestPath,manifest);}
 const imagePath=join(root,'docker-image-id'),image=readFileSync(imagePath);
 try{
  writeFileSync(imagePath,'sha256:'+'0'.repeat(64)+'\n');
  const unknown=await validateIsolated({...options,oracles});
  assert.equal(unknown.status,'blocked');assert.equal(unknown.execution_started,false);
 }finally{writeFileSync(imagePath,image);}
 console.log('Synthetic negative preflight cases: frozen oracles, source manifest mutation, unknown Docker image all blocked before execution.');

}
