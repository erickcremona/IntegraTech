import assert from 'node:assert/strict';
import {readFile,writeFile,access,mkdir} from 'node:fs/promises';
import {createServer,connect} from 'node:net';
assert.equal(process.getuid(),65534);
const proc=await readFile('/proc/self/status','utf8');
assert.match(proc,/^CapEff:\s+0+$/m);assert.match(proc,/^CapBnd:\s+0+$/m);assert.match(proc,/^NoNewPrivs:\s+1$/m);
await assert.rejects(writeFile('/candidate/package.json','changed'),e=>['EROFS','EACCES','EPERM'].includes(e.code));
await assert.rejects(writeFile('/usr/share/bwrap-probe','changed'),e=>['EROFS','EACCES','EPERM'].includes(e.code));
await assert.rejects(access(process.argv[2]));
await assert.rejects(access('/var/run/docker.sock'));
await assert.rejects(access('/workspace'));
assert.deepEqual(Object.keys(process.env).filter(name=>/TOKEN|SECRET|CREDENTIAL|API_KEY|GITHUB_/i.test(name)),[]);
const interfaces=(await readFile('/proc/net/dev','utf8')).split('\n').filter(line=>line.includes(':')).map(line=>line.split(':')[0].trim());
assert.deepEqual(interfaces,['lo']);
await new Promise((resolve,reject)=>{
 const conn=connect({host:'192.0.2.1',port:443});
 const timer=setTimeout(()=>{conn.destroy();reject(new Error('network probe inconclusive'));},3000);
 conn.on('connect',()=>{clearTimeout(timer);conn.destroy();reject(new Error('external socket unexpectedly connected'));});
 conn.on('error',error=>{clearTimeout(timer);if(['ENETUNREACH','EHOSTUNREACH','EACCES','EPERM'].includes(error.code))resolve();else reject(error);});
});
const server=createServer(s=>s.end('loopback works'));
await new Promise((resolve,reject)=>server.listen(0,'127.0.0.1',resolve).once('error',reject));
try{
 await new Promise((resolve,reject)=>{
  const conn=connect({host:'127.0.0.1',port:server.address().port});let data='';
  conn.on('data',chunk=>data+=chunk);conn.on('end',()=>{assert.equal(data,'loopback works');resolve();});conn.on('error',reject);
 });
}finally{await new Promise(resolve=>server.close(resolve));}
await mkdir('/tmp/home',{recursive:true});await writeFile('/tmp/home/result','temporary output only');
console.log(JSON.stringify({backend:'linux-userns-netns-bwrap-experimental',input_write_denied:true,system_write_denied:true,host_sentinel_inaccessible:true,workspace_inaccessible:true,credential_env_absent:true,external_network_denied:true,loopback:true,uid:process.getuid(),effective_caps:0,temporary_write:true,ui_browser:'not_run',ui_build:'not_run',ui_accessibility:'not_run'}));
const {cp} = await import('node:fs/promises');
const {spawnSync} = await import('node:child_process');
const {createHash}=await import('node:crypto');
function checked(command,args,options={}){
 const result=spawnSync(command,args,{stdio:'inherit',timeout:120000,...options});
 if(result.status!==0||result.error||result.signal)throw Error('fixed command failed');
}
await cp('/candidate','/tmp/frontend',{recursive:true,dereference:false,verbatimSymlinks:true});
const npmCli='/runtime/lib/node_modules/npm/bin/npm-cli.js';
const cwd='/tmp/frontend';
checked(process.execPath,[npmCli,'run','build'],{cwd});
const hasBrowser=Boolean(process.env.PLAYWRIGHT_BROWSERS_PATH);
if(hasBrowser)checked(process.execPath,[npmCli,'run','test:browser'],{cwd});
for(const path of ['package.json','package-lock.json','src/App.tsx','tests/browser.test.mjs']){
 const before=await readFile('/candidate/'+path), after=await readFile(cwd+'/'+path);
 assert.equal(createHash('sha256').update(before).digest('hex'),createHash('sha256').update(after).digest('hex'));
}
console.log(JSON.stringify({backend:'linux-userns-netns-bwrap-experimental',ui_build:'passed',ui_browser:hasBrowser?'passed':'not_run',ui_accessibility:hasBrowser?'passed_fixture_test':'not_run',fixture_only:true,delivery_valid:false}));
