import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,existsSync,mkdirSync,writeFileSync,mkdtempSync,rmSync,unlinkSync} from 'node:fs';
import {join,dirname} from 'node:path';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';
import {expectedFiles,install,validateInstalled,repoRoot} from '../scripts/lib/installer.mjs';
const identity=JSON.parse(readFileSync(join(repoRoot,'project.json'),'utf8'));
const slug=identity.slug;
const skillName=slug+'-privacidade';
const prefix='tools/'+identity.name+'.IA.Toolkit/';
const canonical=prefix+'fabrica/skills/'+skillName+'/SKILL.md';
const adapterPaths=['.agents','.claude','.cursor'].map(path=>path+'/skills/'+skillName+'/SKILL.md');
const entryPaths=['AGENTS.md','CLAUDE.md','.cursor/rules/'+slug+'.mdc'];
test('privacy guidance canonical file and each provider entry are distributed and checkable',()=>{
  const files=expectedFiles('all');
  assert.ok(files.has(canonical),'missing canonical privacy skill');
  const expected=files.get(canonical);
  assert.match(expected,new RegExp('^name: '+skillName+'$','m'));
  for(const path of adapterPaths)assert.equal(files.get(path),expected,path);
  for(const path of entryPaths)assert.ok(files.get(path)?.includes(skillName),path);
  const manifest=JSON.parse(readFileSync(join(repoRoot,prefix,'fabrica/project-template.json')));
  assert.ok(manifest.files.includes(canonical),'canonical skill not in adoption inventory');
  if(identity.is_model){
    const baseline=JSON.parse(readFileSync(join(repoRoot,prefix,'fabrica/template-baseline.json')));
    for(const path of [canonical,...adapterPaths])assert.ok(Object.hasOwn(baseline.files,path),path);
  }
  for(const name of ['planejamento','arquitetura','seguranca','qa','publicacao']){
    const path=prefix+'fabrica/skills/'+slug+'-'+name+'/SKILL.md';
    assert.ok(files.get(path)?.includes(skillName),path);
  }
});
test('privacy skill installation respects provider selection, recovery and customized conflict',t=>{
  for(const [provider,index] of [['codex',0],['claude',1],['cursor',2]]){
    const dest=mkdtempSync(join(tmpdir(),'privacy-install-'));t.after(()=>rmSync(dest,{recursive:true,force:true}));
    install(dest,provider);
    const installed=join(dest,adapterPaths[index]);
    assert.ok(existsSync(installed),'missing selected adapter');
    const previous=readFileSync(installed);
    for(const i of [0,1,2].filter(i=>i!==index))assert.equal(existsSync(join(dest,adapterPaths[i])),false);
    unlinkSync(installed);
    install(dest,provider);
    assert.deepEqual(readFileSync(installed),previous);
    writeFileSync(installed,'custom privacy guidance');
    assert.throws(()=>install(dest,provider),/conflito/i);
    assert.equal(readFileSync(installed,'utf8'),'custom privacy guidance');
  }
});
test('privacy guidance follows actual adoption rename and provider regeneration', {skip:!identity.is_model},async t=>{
  const dest=mkdtempSync(join(tmpdir(),'privacy-adopt-'));t.after(()=>rmSync(dest,{recursive:true,force:true}));
  const baseline=JSON.parse(readFileSync(join(repoRoot,prefix,'fabrica/template-baseline.json')));
  for(const path of [...Object.keys(baseline.files),prefix+'fabrica/template-baseline.json']){
    const out=join(dest,path);mkdirSync(dirname(out),{recursive:true});writeFileSync(out,readFileSync(join(repoRoot,path)));
  }
  const {adoptProject}=await import('./generation-fixture.mjs');
  const result=await adoptProject({repo:dest,name:'ProdutoPrivacidade',presentation:'worker',provider:'all',context:'Organizar tarefas fictícias.'});
  assert.equal(result.status,'adopted');
  const newPrefix='tools/ProdutoPrivacidade.IA.Toolkit/';
  const newSkill='produtoprivacidade-privacidade';
  const newCanonical=newPrefix+'fabrica/skills/'+newSkill+'/SKILL.md';
  assert.ok(existsSync(join(dest,newCanonical)),newCanonical);
  const module=await import(pathToFileURL(join(dest,newPrefix,'scripts/lib/installer.mjs')));
  assert.deepEqual(module.validateInstalled(dest,'all'),[]);
  const files=module.expectedFiles('all');
  for(const path of ['AGENTS.md','CLAUDE.md','.cursor/rules/produtoprivacidade.mdc']){
    assert.ok(files.get(path)?.includes(newSkill),path);
    assert.doesNotMatch(files.get(path),/integratech-privacidade/);
  }
  for(const path of ['.agents','.claude','.cursor']){
    assert.equal(files.get(path+'/skills/'+newSkill+'/SKILL.md'),files.get(newCanonical));
  }
});
test('readiness inventory lists transversal privacy skill as guidance, not a reviewer or gate',async()=>{
  const {auditToolkit}=await import('../scripts/lib/toolkit-audit.mjs');
  const result=auditToolkit(repoRoot,{hostDependencies:{
    status:'ready', provider_selection:'all', checks:[],providers:[],plugins:{status:'not_required',note:'synthetic'},authentication:'not_checked',installation_requests:[]
  }});
  assert.equal(result.structural_status,'passed');
  assert.match(result.content,new RegExp('\\| '+skillName+' \\|[^\\n]+\\| transversal, por contexto \\|'));
  assert.doesNotMatch(result.content,/privacy-reviewer/);
});
