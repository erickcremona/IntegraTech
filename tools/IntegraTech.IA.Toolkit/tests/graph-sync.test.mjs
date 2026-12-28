import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,readFileSync,writeFileSync,existsSync,symlinkSync} from 'node:fs';
import {dirname,join} from 'node:path';
import {tmpdir} from 'node:os';
import {symlinkTest} from './host-capability-fixture.mjs';
import {createHash} from 'node:crypto';
import {fullContext} from './domain-fixture.mjs';
import {decisionFor} from './technology-fixture.mjs';
const moduleUrl=new URL('../scripts/lib/traceability-sync.mjs',import.meta.url);
const digest=v=>createHash('sha256').update(v).digest('hex');
function fixture(){
 const repo=mkdtempSync(join(tmpdir(),'graph-sync-'));
 const save=(path,data)=>{mkdirSync(dirname(join(repo,path)),{recursive:true});writeFileSync(join(repo,path),typeof data==='string'?data:JSON.stringify(data));};
 const read=path=>JSON.parse(readFileSync(join(repo,path),'utf8'));
 const context=structuredClone(fullContext);context.scope=['Registrar pedidos','Consultar pedidos'];
 const state={context_path:'references/business-context.json',technology_decision_path:'references/technology-decision.json',plan_path:'references/business-plan.json',approval_path:'references/approval.json'};
 save('references/business-context.json',context); save('references/project-state.json',state);
 save('references/aceite-tecnologia.md','Fixture: responsável aprovou a decisão tecnológica.');
 save('references/technology-decision.json',decisionFor(context));
 const plan={schema_version:1,context_sha256:digest(readFileSync(join(repo,state.context_path))),objective:'Acompanhar pedidos',scope:context.scope,out_of_scope:[],risks:[],phases:[{id:'fase-1',deliverables:['Consulta de pedidos'],acceptance_criteria:['Pedidos disponíveis para consulta'],validation_commands:['npm test']}]};
 save(state.plan_path,plan);save('references/aceite-plano.md','Fixture: responsável aprovou o plano.');
 save(state.approval_path,{schema_version:1,decision:'approved',context_sha256:plan.context_sha256,plan_sha256:digest(readFileSync(join(repo,state.plan_path))),approved_by:'Responsável',approved_at:'2026-11-10T12:00:00Z',source_reference:'references/aceite-plano.md'});
 save('references/traceability-graph.json',{schema_version:1,nodes:[],edges:[]});
 return {repo,save,read,context,state,plan,graph:()=>read('references/traceability-graph.json')};
}
test('sync: dry-run não escreve; contexto/decisão/plano/aceites são extraídos sem inventar testes',async()=>{
 const {syncGraph}=await import(moduleUrl);const f=fixture();const before=readFileSync(join(f.repo,'references/traceability-graph.json'));
 const planned=syncGraph({repo:f.repo,dryRun:true});assert.equal(planned.status,'planned');assert.ok(planned.changes.add_nodes.length>=7);
 assert.deepEqual(readFileSync(join(f.repo,'references/traceability-graph.json')),before);assert.equal(existsSync(join(f.repo,'references/traceability-graph.json.lock')),false);
 assert.equal(syncGraph({repo:f.repo}).status,'synced');const g=f.graph();
 assert.ok(g.nodes.some(n=>n.kind==='requirement'&&n.source.pointer==='/scope/0'));
 assert.ok(g.nodes.some(n=>n.kind==='task'&&n.source.pointer==='/phases/0'));
 assert.equal(g.nodes.some(n=>n.kind==='test'),false);
 assert.ok(g.nodes.some(n=>n.kind==='approval'));assert.ok(g.sync.nodes.length>0);
 assert.ok(planned.suggestions.some(s=>s.code==='requirement_mapping_needed'));
 assert.equal(syncGraph({repo:f.repo}).status,'unchanged');
});
test('sync: vínculos manuais são preservados e edição de nó gerenciado bloqueia',async()=>{
 const {syncGraph}=await import(moduleUrl);const f=fixture();syncGraph({repo:f.repo});
 let g=f.graph();f.save('references/manual.md','Uma referência manual.');g.nodes.push({id:'MANUAL',kind:'component',source:{path:'references/manual.md',pointer:''}});g.edges.push({from:g.nodes[0].id,to:'MANUAL',relation:'informs'});f.save('references/traceability-graph.json',g);
 assert.equal(syncGraph({repo:f.repo}).status,'unchanged');assert.ok(f.graph().nodes.some(n=>n.id==='MANUAL'));
 g=f.graph();const managed=g.nodes.find(n=>g.sync.nodes.some(item=>item.id===n.id));managed.kind='evidence';f.save('references/traceability-graph.json',g);
 assert.equal(syncGraph({repo:f.repo,acceptChanges:true}).status,'blocked');assert.equal(f.graph().nodes.find(n=>n.id===managed.id).kind,'evidence');
});
test('sync: hashes e mudanças exigem reconhecimento; aprovações não são alteradas',async()=>{
 const {syncGraph}=await import(moduleUrl);const f=fixture();syncGraph({repo:f.repo});
 const approval=readFileSync(join(f.repo,f.state.approval_path)); const before=readFileSync(join(f.repo,'references/traceability-graph.json'));
 f.save('references/aceite-tecnologia.md','Fixture: registro revisado pelo responsável, conteúdo mudou.');
 const pending=syncGraph({repo:f.repo});assert.equal(pending.status,'needs_review');assert.ok(pending.changed_sources.includes('references/aceite-tecnologia.md'));
 assert.deepEqual(readFileSync(join(f.repo,'references/traceability-graph.json')),before);
 assert.equal(syncGraph({repo:f.repo,acceptChanges:true}).status,'synced');assert.deepEqual(readFileSync(join(f.repo,f.state.approval_path)),approval);
});
test('sync: reordenação mantém IDs; documento divergente não pode ser aprovado pelo grafo',async()=>{
 const {syncGraph}=await import(moduleUrl);const f=fixture();syncGraph({repo:f.repo});
 const old=f.graph().nodes.find(n=>n.source.path===f.state.context_path&&n.source.pointer==='/scope/0').id;
 f.context.scope.reverse();f.save(f.state.context_path,f.context);
 const blocked=syncGraph({repo:f.repo,acceptChanges:true});
 assert.equal(blocked.status,'blocked'); // Plano/decisão ainda vinculam o contexto anterior.
 assert.ok(blocked.review_required.length>0);assert.ok(blocked.changed_sources.includes(f.state.context_path));
 f.state.technology_decision_path=null;f.state.plan_path=null;f.state.approval_path=null;f.save('references/project-state.json',f.state);
 // Explicit null means no linked document: do not silently fall back to the unlinked files.
 const pending=syncGraph({repo:f.repo});assert.equal(pending.status,'needs_review');assert.ok(pending.review_required.length>0);
 assert.equal(syncGraph({repo:f.repo,acceptChanges:true}).status,'synced');
 assert.equal(f.graph().nodes.find(n=>n.source.path===f.state.context_path&&n.source.pointer==='/scope/1').id,old);
});
test('sync: não elimina nó gerenciado referenciado manualmente',async()=>{
 const {syncGraph}=await import(moduleUrl);const f=fixture();f.state.technology_decision_path=null;f.state.plan_path=null;f.state.approval_path=null;f.save('references/project-state.json',f.state);syncGraph({repo:f.repo});
 const g=f.graph(),req=g.nodes.find(n=>n.source.pointer==='/scope/0');f.save('references/manual.md','Manual');g.nodes.push({id:'M',kind:'component',source:{path:'references/manual.md',pointer:''}});g.edges.push({from:req.id,to:'M',relation:'implemented_by'});f.save('references/traceability-graph.json',g);
 f.context.scope.shift();f.save(f.state.context_path,f.context);
 assert.equal(syncGraph({repo:f.repo,acceptChanges:true}).status,'blocked');assert.ok(f.graph().nodes.some(n=>n.id===req.id));
});
test('sync: caminhos/locks e fonte malformada falham sem sobrescrever',async()=>{
 const {syncGraph}=await import(moduleUrl);
 for(const scenario of ['escape','lock','json']){
 const f=fixture(),before=readFileSync(join(f.repo,'references/traceability-graph.json'));
 if(scenario==='escape'){f.state.context_path='../escape.json';f.save('references/project-state.json',f.state);}
 if(scenario==='lock')f.save('references/traceability-graph.json.lock','existing lock');
 if(scenario==='json')f.save(f.state.context_path,'{private-invalid');
 assert.equal(syncGraph({repo:f.repo}).status,'blocked');assert.deepEqual(readFileSync(join(f.repo,'references/traceability-graph.json')),before);
 }
});
symlinkTest(test,'sync: rejeita fonte atravessada por junction',async()=>{
 const {syncGraph}=await import(moduleUrl);const f=fixture();const before=readFileSync(join(f.repo,'references/traceability-graph.json'));
 symlinkSync(join(f.repo,'references'),join(f.repo,'linked'),'junction');f.state.context_path='linked/business-context.json';f.save('references/project-state.json',f.state);
 assert.equal(syncGraph({repo:f.repo}).status,'blocked');assert.deepEqual(readFileSync(join(f.repo,'references/traceability-graph.json')),before);
});
test('sync: CLI e rota do agente são reais e retomada mantém os gates',async()=>{
 const f=fixture();const {main}=await import('../scripts/toolkit.mjs');
 const run=async args=>({code:0,result:await main([...args,'--repo',f.repo])});
 assert.equal((await run(['graph','sync','--dry-run'])).result.status,'planned');assert.equal((await run(['graph','sync'])).result.status,'synced');
 f.save('references/project-state.json',{...f.state,scope_status:'pending',plan_gate:'pending'});
 const ready=await run(['precheck','--phase','discovery']);assert.equal(ready.result.status,'ready');assert.ok(ready.result.traceability);
 assert.equal((await main(['route','--category','traceability'])).name,'traceability-maintainer');
});
test('sync: mapeamento manual confirmado não reaparece como sugestão pendente',async()=>{
 const {syncGraph}=await import(moduleUrl);const f=fixture();syncGraph({repo:f.repo});
 const g=f.graph(),req=g.nodes.find(n=>n.source.pointer==='/scope/0'),task=g.nodes.find(n=>n.kind==='task');
 g.edges.push({from:req.id,to:task.id,relation:'implemented_by'});f.save('references/traceability-graph.json',g);
 const result=syncGraph({repo:f.repo,dryRun:true});assert.ok(!result.suggestions.some(s=>s.node===req.id&&s.code==='requirement_mapping_needed'));
});
test('sync: modelo vazio permanece vazio e agente não recebe escrita de negócio',async()=>{
 const {syncGraph}=await import(moduleUrl);const f=fixture();f.save(f.state.context_path,{problem:'',scope:[]});
 assert.equal(syncGraph({repo:f.repo}).status,'empty');assert.deepEqual(f.graph(),{schema_version:1,nodes:[],edges:[]});
 const {checkPolicy}=await import('../scripts/lib/policy.mjs');
 assert.equal(checkPolicy({repo:f.repo,action:'implement',agent:'traceability-maintainer',phase:'business'}).status,'blocked');
 assert.equal(checkPolicy({repo:f.repo,action:'maintain_traceability',agent:'traceability-maintainer',phase:'discovery'}).status,'allowed');
});
test('sync: graph validate também detecta metadata de ownership adulterada',async()=>{
 const {syncGraph}=await import(moduleUrl);const {validateGraph}=await import('../scripts/lib/traceability-graph.mjs');const f=fixture();syncGraph({repo:f.repo});
 const g=f.graph();g.sync.nodes[0].sha256='0'.repeat(64);f.save('references/traceability-graph.json',g);
 assert.equal(validateGraph({repo:f.repo}).status,'blocked');
});

function v2Fixture(){
 const f=fixture(); const contextHash=f.plan.context_sha256;
 const spec={schema_version:1,context_sha256:contextHash,requirements:['a','b'].map(id=>({id,description:`Pedido ${id}`,scenarios:[{id:`scenario-${id}`,given:'Pedido válido',when:'Registrar',then:'Pedido salvo'}]}))};
 const sp='references/functional-spec.json',dp='references/technical-design.json'; f.save(sp,spec);
 const specHash=digest(readFileSync(join(f.repo,sp)));
 f.save(dp,{schema_version:1,context_sha256:contextHash,specification_sha256:specHash,architecture:['Camada local'],decisions:['Sem serviço externo'],validation_strategy:['Testes de comportamento']});
 const task=(id,paths)=>({id:`task-${id}`,requirement_ids:[id],scenario_ids:[`scenario-${id}`],owner:'application-engineer',read_files:['tests'],write_files:['src'],deliverables:['Pedido salvo'],validation_commands:['node --test tests/shared.test.mjs'],test_paths:paths});
 const plan={schema_version:2,context_sha256:contextHash,objective:f.plan.objective,scope:f.plan.scope,out_of_scope:[],risks:[],consultation_paths:['references/consultation.json'],specification_path:sp,specification_sha256:specHash,design_path:dp,design_sha256:digest(readFileSync(join(f.repo,dp))),phases:[{id:'phase',deliverables:['Pedidos'],acceptance_criteria:['Validar'],validation_commands:['node --test tests/shared.test.mjs'],depends_on:[],tasks:[task('a',['tests/shared.test.mjs','tests/future.test.mjs']),task('b',['tests/shared.test.mjs'])]}]};
 f.save(f.state.plan_path,plan); const approval=f.read(f.state.approval_path);approval.plan_sha256=digest(readFileSync(join(f.repo,f.state.plan_path)));f.save(f.state.approval_path,approval);
 return {...f,plan,spec,sp,dp};
}
test('SDD v2 grafo liga somente declarações explícitas de teste por tarefa e aprovação exata, não declara execução',async()=>{
 const f=v2Fixture(); const {syncGraph}=await import(moduleUrl);const {graphImpact,validateGraph}=await import('../scripts/lib/traceability-graph.mjs');
 assert.equal(syncGraph({repo:f.repo}).status,'synced'); const g=f.graph();const planned=g.nodes.filter(n=>n.kind==='test');assert.equal(planned.length,3);
 assert.equal(existsSync(join(f.repo,'tests/future.test.mjs')),false);assert.ok(planned.every(n=>n.source.path===f.state.plan_path&&/\/test_paths\/\d+$/.test(n.source.pointer)));
 const req=g.nodes.find(n=>n.source.path===f.sp&&n.source.pointer==='/requirements/0');const impact=graphImpact({repo:f.repo,id:req.id});assert.equal(impact.affected.filter(n=>n.kind==='test').length,2);assert.equal(impact.review_required.length,1);
 assert.equal(validateGraph({repo:f.repo}).warnings.filter(w=>w.code==='test_declaration_only').length,3);assert.equal(syncGraph({repo:f.repo}).status,'unchanged');
 const ids=planned.map(n=>n.id).sort();f.plan.phases[0].tasks[0].test_paths.reverse();f.save(f.state.plan_path,f.plan);const approval=f.read(f.state.approval_path);approval.plan_sha256=digest(readFileSync(join(f.repo,f.state.plan_path)));f.save(f.state.approval_path,approval);
 const result=syncGraph({repo:f.repo,dryRun:true});assert.equal(result.status,'needs_review');assert.deepEqual(result.proposed_graph.nodes.filter(n=>n.kind==='test').map(n=>n.id).sort(),ids);assert.deepEqual(f.graph(),g);
});
test('SDD v2 grafo não renova vínculos quando especificação ou desenho divergem do plano aprovado',async()=>{
 const {syncGraph}=await import(moduleUrl);
 for(const key of ['sp','dp']){const f=v2Fixture();assert.equal(syncGraph({repo:f.repo}).status,'synced');const before=f.graph();const path=f[key];f.save(path,readFileSync(join(f.repo,path),'utf8')+'\n');const result=syncGraph({repo:f.repo,acceptChanges:true});assert.equal(result.status,'blocked');assert.ok(result.review_required.length>0);assert.deepEqual(f.graph(),before);}
});
test('requisito de contexto alcança aceites cujo hash inclui o contexto, sem inferir tarefa',async()=>{
 const f=v2Fixture();const {syncGraph}=await import(moduleUrl);const {graphImpact}=await import('../scripts/lib/traceability-graph.mjs');assert.equal(syncGraph({repo:f.repo}).status,'synced');const req=f.graph().nodes.find(n=>n.source.path===f.state.context_path&&n.source.pointer==='/scope/0');const impact=graphImpact({repo:f.repo,id:req.id});assert.equal(impact.review_required.length,2);assert.equal(impact.affected.some(n=>n.kind==='task'),false);
});
test('SDD v2 grafo não inventa vínculo de requisito que não consta na especificação',async()=>{
 const f=v2Fixture();f.plan.phases[0].tasks[0].requirement_ids=['desconhecido'];f.save(f.state.plan_path,f.plan);const approval=f.read(f.state.approval_path);approval.plan_sha256=digest(readFileSync(join(f.repo,f.state.plan_path)));f.save(f.state.approval_path,approval);
 const {syncGraph}=await import(moduleUrl);const before=f.graph();const result=syncGraph({repo:f.repo});assert.equal(result.status,'blocked');assert.ok(result.errors.some(e=>e.code==='task_requirement_unknown'));assert.deepEqual(f.graph(),before);
});
test('retomada apresenta enriquecimento do grafo sem escrever artefato inventariado',async()=>{
 const f=v2Fixture();f.save('references/project-state.json',{...f.state,scope_status:'pending',plan_gate:'pending'});const {main}=await import('../scripts/toolkit.mjs');const before=readFileSync(join(f.repo,'references/traceability-graph.json'));
 const result=await main(['precheck','--phase','discovery','--repo',f.repo]);assert.equal(result.status,'ready');assert.equal(result.traceability.status,'planned');assert.ok(result.traceability.warning_codes?.includes('test_declaration_only'));assert.equal(result.traceability.next_action,'review_graph_before_freeze');assert.deepEqual(readFileSync(join(f.repo,'references/traceability-graph.json')),before);assert.equal(existsSync(join(f.repo,'references/traceability-graph.json.lock')),false);
});
test('requisito com testes apenas declarados permanece advertido, sem confundir cobertura real',async()=>{
 const f=v2Fixture();const {syncGraph}=await import(moduleUrl);const {validateGraph}=await import('../scripts/lib/traceability-graph.mjs');assert.equal(syncGraph({repo:f.repo}).status,'synced');const req=f.graph().nodes.find(n=>n.source.path===f.sp&&n.source.pointer==='/requirements/0');assert.ok(validateGraph({repo:f.repo}).warnings.some(w=>w.code==='requirement_with_declared_tests_only'&&w.node===req.id));
});
test('grafo acima da capacidade informa limite, preserva índice e não muda gate de descoberta',async()=>{
 const f=v2Fixture();f.plan.phases[0].tasks[0].test_paths=Array.from({length:251},(_,i)=>`tests/case-${i}.test.mjs`);f.save(f.state.plan_path,f.plan);const approval=f.read(f.state.approval_path);approval.plan_sha256=digest(readFileSync(join(f.repo,f.state.plan_path)));f.save(f.state.approval_path,approval);const {syncGraph}=await import(moduleUrl);const before=f.graph();const result=syncGraph({repo:f.repo});assert.equal(result.status,'blocked');assert.equal(result.errors[0].code,'graph_capacity_exceeded');assert.deepEqual(f.graph(),before);
 f.save('references/project-state.json',{...f.state,scope_status:'pending',plan_gate:'pending'});const {main}=await import('../scripts/toolkit.mjs');const observed=await main(['precheck','--phase','discovery','--repo',f.repo]);assert.equal(observed.status,'ready');assert.equal(observed.traceability.status,'blocked');assert.deepEqual(f.graph(),before);
});
