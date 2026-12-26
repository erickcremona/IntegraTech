import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, existsSync, cpSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
const scripts=fileURLToPath(new URL('../scripts/',import.meta.url));
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');

test('etapa zero diagnostica antes de Node, sem instalar nem gravar', t=>{
  if(process.platform==='win32') {t.skip('teste de shell POSIX; PowerShell tem cenário próprio');return;}
  const dir=mkdtempSync(join(tmpdir(),'bootstrap-empty-'));
  try{
    const result=spawnSync('/bin/sh',[join(scripts,'bootstrap.sh'),'--check'],{encoding:'utf8',env:{...process.env,PATH:dir,HOME:dir}});
    assert.equal(result.status,2,result.stderr);
    assert.match(result.stdout,/node=missing/);
    assert.match(result.stdout,/curl=missing/);
    assert.match(result.stdout,/status=installation_required/);
    assert.equal(existsSync(join(dir,'.cache')),false);
  }finally{rmSync(dir,{recursive:true,force:true});}
});
test('etapa zero não baixa nada sem autorização de instalação', t=>{
  if(process.platform==='win32') {t.skip('teste POSIX');return;}
  const result=spawnSync('/bin/sh',[join(scripts,'bootstrap.sh'),'--install','node'],{encoding:'utf8'});
  assert.equal(result.status,2);
  assert.match(result.stderr,/autoriz/i);
});
test('reparo usa fonte íntegra da mesma versão, repõe apenas arquivos ausentes', async t=>{
  const dir=mkdtempSync(join(tmpdir(),'bootstrap-repair-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const root=join(dir,'target'),source=join(dir,'source'),base='tools/IntegraTech.IA.Toolkit/fabrica/';
  const files={[base+'skills/example/SKILL.md']:hash('canônico\n'),[base+'governance.md']:hash('preservado\n')};
  for(const d of [root,source]){
    mkdirSync(join(d,base,'skills/example'),{recursive:true});
    writeFileSync(join(d,'project.json'),JSON.stringify({name:'IntegraTech',is_model:true}));
    writeFileSync(join(d,base,'template-baseline.json'),JSON.stringify({version:1,canonical_repository:'erickcremona/IntegraTech',files}));
  }
  writeFileSync(join(source,base,'skills/example/SKILL.md'),'canônico\n');
  writeFileSync(join(root,base,'governance.md'),'personalizado');
  writeFileSync(join(source,base,'governance.md'),'preservado\n');
  const {repairCore}=await import('../scripts/repair-core.mjs');
  const preview=repairCore({repo:root,source});
  assert.equal(preview.status,'planned'); assert.equal(preview.missing.length,1);
  assert.equal(existsSync(join(root,base,'skills/example/SKILL.md')),false);
  const repaired=repairCore({repo:root,source,apply:true});
  assert.equal(repaired.status,'repaired');
  assert.equal(readFileSync(join(root,base,'skills/example/SKILL.md'),'utf8'),'canônico\n');
  assert.equal(readFileSync(join(root,base,'governance.md'),'utf8'),'personalizado');
  rmSync(join(root,base,'skills/example/SKILL.md'));
  writeFileSync(join(source,base,'skills/example/SKILL.md'),'conteúdo errado');
  assert.throws(()=>repairCore({repo:root,source,apply:true}),/hash|integridade/i);
  assert.equal(existsSync(join(root,base,'skills/example/SKILL.md')),false);
});

test('instalador não anuncia reparo quando arquivo do núcleo que deveria copiar falta',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'bootstrap-inventory-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const prefix='tools/IntegraTech.IA.Toolkit/';
  const file=prefix+'scripts/lib/example.mjs';
  mkdirSync(join(dir,prefix,'fabrica'),{recursive:true});
  writeFileSync(join(dir,'project.json'),JSON.stringify({name:'IntegraTech',is_model:true}));
  writeFileSync(join(dir,prefix,'fabrica/project-template.json'),JSON.stringify({files:[file]}));
  const {assertCoreInventory}=await import('../scripts/lib/installer.mjs');
  assert.throws(()=>assertCoreInventory(dir),/núcleo.*ausent/i);
  mkdirSync(join(dir,prefix,'scripts/lib'),{recursive:true});
  writeFileSync(join(dir,file),'export {};');
  assert.doesNotThrow(()=>assertCoreInventory(dir));
});

test('ferramentas do produto selecionado têm diagnóstico explícito, sem executar comando arbitrário',async()=>{
  const {inspectProductTools}=await import('../scripts/lib/product-tools.mjs');
  assert.equal(inspectProductTools({}).status,'requirements_missing');
  assert.equal(inspectProductTools({required_tools:[]}).status,'ready');
  const absent=inspectProductTools({required_tools:[{id:'node',minimum_version:'99.0.0',reason:'Fixture'}]});
  assert.equal(absent.status,'blocked');
  assert.equal(absent.checks[0].status,'incompatible');
  const unknown=inspectProductTools({required_tools:[{id:'arbitrary-tool',minimum_version:'1.0.0',reason:'Fixture'}]});
  assert.equal(unknown.status,'blocked');
  assert.equal(unknown.checks[0].status,'unsupported');
});
test('criação não materializa produto quando ferramenta da opção aprovada está bloqueada',async t=>{
  const {createProject,generationOptions}=await import('./generation-fixture.mjs');
  const {decisionFor,context}=await import('./technology-fixture.mjs');
  const target=mkdtempSync(join(tmpdir(),'bootstrap-product-gate-'));
  t.after(()=>rmSync(target,{recursive:true,force:true}));
  const decision=decisionFor();
  decision.options[0].required_tools=[{id:'node',minimum_version:'99.0.0',reason:'Fixture de runtime indisponível'}];
  const args=generationOptions({name:'ProdutoGate',target,context,technologyDecision:decision});
  await assert.rejects(createProject(args),/ferramentas.*adoção|ferramentas.*bloquead/i);
  assert.equal(existsSync(join(target,'project.json')),false);
});

test('reparo online só aceita commit exato com baseline e arquivos conferidos',async t=>{
  const root=mkdtempSync(join(tmpdir(),'bootstrap-online-'));t.after(()=>rmSync(root,{recursive:true,force:true}));
  const base='tools/IntegraTech.IA.Toolkit/fabrica/',file=base+'governance.md';
  mkdirSync(join(root,base),{recursive:true});
  writeFileSync(join(root,'project.json'),JSON.stringify({name:'IntegraTech',is_model:true}));
  const baseline=JSON.stringify({version:1,canonical_repository:'https://github.com/erickcremona/IntegraTech',files:{[file]:hash('núcleo\n')}});
  writeFileSync(join(root,base,'template-baseline.json'),baseline);
  const {repairCoreFromRelease}=await import('../scripts/repair-core.mjs');
  const calls=[];
  const fake=async(url,options)=>{
    calls.push(String(url));assert.equal(options.redirect,'error');
    return new Response(String(url).endsWith('template-baseline.json')?baseline:'núcleo\n');
  };
  await assert.rejects(repairCoreFromRelease({repo:root,ref:'main',fetcher:fake}),/commit/i);
  assert.equal(calls.length,0);
  const ref='a'.repeat(40);
  assert.equal((await repairCoreFromRelease({repo:root,ref,fetcher:fake})).status,'planned');
  assert.equal(existsSync(join(root,file)),false);
  assert.equal((await repairCoreFromRelease({repo:root,ref,fetcher:fake,apply:true})).restored,1);
  assert.equal(readFileSync(join(root,file),'utf8'),'núcleo\n');
  assert.ok(calls.every(url=>url.startsWith('https://raw.githubusercontent.com/erickcremona/IntegraTech/'+ref+'/')));
});

test('PowerShell: instalação é recusada sem autorização explícita',t=>{
  if(process.platform!=='win32'){t.skip('PowerShell Windows será exercitado no CI Windows');return;}
  const exe=join(process.env.SystemRoot??'C:/Windows','System32/WindowsPowerShell/v1.0/powershell.exe');
  const r=spawnSync(exe,['-NoProfile','-File',join(scripts,'bootstrap.ps1'),'-Mode','Install','-Dependency','node'],{encoding:'utf8',windowsHide:true});
  assert.equal(r.status,2,r.stderr);
  assert.match(r.stderr,/autoriz/i);
});

test('etapa zero diferencia falha de execução de ausência',t=>{
  if(process.platform==='win32'){t.skip('POSIX');return;}
  const dir=mkdtempSync(join(tmpdir(),'bootstrap-denied-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
  writeFileSync(join(dir,'node'),'#!/bin/sh\nexit 126\n',{mode:0o700});
  const r=spawnSync('/bin/sh',[join(scripts,'bootstrap.sh'),'--install','node','--approve'],{encoding:'utf8',env:{...process.env,PATH:dir,HOME:dir}});
  assert.equal(r.status,2);
  assert.match(r.stderr,/execução não foi verificada/);
  assert.equal(existsSync(join(dir,'.cache')),false);
});
test('sondagem de npm reconhece a instalação disponível em sistemas que a possuem',async()=>{
  const {inspectHostDependencies}=await import('../scripts/lib/host-dependencies.mjs');
  const {inspectProductTools}=await import('../scripts/lib/product-tools.mjs');
  const repo=fileURLToPath(new URL('../../../',import.meta.url));
  const d=inspectHostDependencies({repo,provider:'codex'}).checks.find(c=>c.id==='npm');
  if(d.status!=='available')return;
  const p=inspectProductTools({required_tools:[{id:'npm',minimum_version:'1.0.0',reason:'Fixture de sondagem'}]},{repo});
  assert.equal(p.status,'ready',JSON.stringify(p));
});

test('inventário aceita versões nativas de cinco dígitos e quatro componentes sem liberar sondagens novas', async()=>{
  const {inspectProductTools}=await import('../scripts/lib/product-tools.mjs');
  const requirements=[
    {id:'msvc',minimum_version:'19.52.37032',reason:'Fixture de compilador'},
    {id:'windows-sdk',minimum_version:'10.0.26100.0',reason:'Fixture de SDK'},
    {id:'ffprobe',minimum_version:'7.1.0',reason:'Fixture de verificador'},
    {id:'ffmpeg',minimum_version:'7.1.0',reason:'Fixture de decoder'}
  ];
  const report=inspectProductTools({required_tools:requirements});
  assert.equal(report.status,'blocked');
  assert.deepEqual(report.checks,requirements.map(({id,minimum_version})=>({id,minimum_version,status:'unsupported'})));
});

test('comparação numérica conserva componentes antigos, zeros e quarto componente', async()=>{
  const {inspectProductTools}=await import('../scripts/lib/product-tools.mjs');
  const v=process.versions.node;
  const [major,minor,patch]=v.split('.').map(Number);
  const status=minimum_version=>inspectProductTools({required_tools:[{id:'node',minimum_version,reason:'Fixture'}]}).checks[0].status;
  assert.equal(status(v),'available');
  assert.equal(status(`${major}.${minor}`),'available');
  assert.equal(status(v+'.0'),'available');
  assert.equal(status(v+'.1'),'incompatible');
  assert.equal(status(`${major}.${minor}.${patch+1}.0`),'incompatible');
  assert.equal(status(`${major.toString().padStart(5,'0')}.${minor.toString().padStart(5,'0')}.${patch.toString().padStart(5,'0')}.00000`),'available');
  assert.equal(status('99999.0.0.0'),'incompatible');
});

test('inventário rejeita versões malformadas, caracteres de shell e números enormes', async()=>{
  const {inspectProductTools}=await import('../scripts/lib/product-tools.mjs');
  const bad=['','1','1.2.3.4.5','100000.1','1.000001','1.2.100000','1.2.3.100000','1.2\n','1.2\r',' 1.2','1.2 ','+1.2','1.-2','１.2','1..2','1.2.','1.2;echo harmless','1.2$(placeholder)','1.2e3','1.2-a','1.2\0','9'.repeat(50000)+'.1',null,12,['1.2'],{}];
  for(const minimum_version of bad)assert.throws(()=>inspectProductTools({required_tools:[{id:'unsupported-fixture',minimum_version,reason:'Fixture'}]}),/Inventário de ferramentas inválido/);
});

test('sonda interpreta token completo e limitado, não encurta versão ou aproveita número posterior', async()=>{
  const {parseProductToolVersion}=await import('../scripts/lib/product-tools.mjs');
  // Pure parsing fixtures only, no executable or host tool invocation.
  assert.equal(parseProductToolVersion('cmake','cmake version 19.52.37032.1\n'),'19.52.37032.1');
  assert.equal(parseProductToolVersion('go','go version go1.26.1 linux/amd64'),'1.26.1');
  assert.equal(parseProductToolVersion('adb','Android Debug Bridge version 1.0.41\nVersion 36.0.2-12345678'),'36.0.2');
  assert.equal(parseProductToolVersion('git','git version 2.47.0.windows.1'),'2.47.0');
  assert.equal(parseProductToolVersion('docker','Docker version 28.5.1, build 0123456'),'28.5.1');
  assert.equal(parseProductToolVersion('java','openjdk 21.0.4+7 LTS'),'21.0.4');
  // Numeric-core projection is not a stable-version qualification.
  assert.equal(parseProductToolVersion('dotnet','9.9.9-preview.1'),'9.9.9');
  assert.equal(parseProductToolVersion('cmake','cmake version 9.9-rc1'),'9.9');
  for(const junk of [';garbage','-foo;garbage','-rc1$(placeholder)','-','+','-rc..1','?garbage','/arbitrary'])assert.equal(parseProductToolVersion('cmake','cmake version 9.9.9'+junk+'\nother 2.3.4'),null);
  assert.equal(parseProductToolVersion('cmake','cmake version 1.2.3.4.5\nother 2.3.4'),null);
  assert.equal(parseProductToolVersion('cmake','cmake version 1.2.3abc\nother 2.3.4'),null);
  assert.equal(parseProductToolVersion('cmake','cmake version 1.2..3\nother 2.3.4'),null);
  assert.equal(parseProductToolVersion('cmake','cmake version 999999.2.3\nother 2.3.4'),null);
  assert.equal(parseProductToolVersion('cmake','cmake version '+'9'.repeat(50000)+'.1'),null);
  assert.equal(parseProductToolVersion('adb','Android Debug Bridge version 1.0.41\nVersion 36.0.2.3.4'),null);
});
