// Only the eventual exact approved R3 tree, fictional fixture and guarded
// public sources. No adoption/create/apply or provider calls.
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
const relay=path.dirname(fileURLToPath(import.meta.url));
const [model,work,out,base,archiveSha]=process.argv.slice(2);
const h=b=>createHash('sha256').update(b).digest('hex');
const canonical=v=>h(JSON.stringify(v));
const pins=JSON.parse(fs.readFileSync(path.join(relay,'pins.json'),'utf8'));
const status={schema:'supplement-real-smoke-stage1-v1',base,tree:pins.candidate_tree,archive_sha256:archiveSha,recipe_archive_sha256:pins.recipe_archive_sha256,candidate_diff_sha256:pins.candidate_diff_sha256,classification:'disposable_toolkit_research_only',approval_granted:false,business_authorized:false,activation_performed:false,provider_invoked:false,product_build_or_install:false,network_isolation:'not_asserted',steps:[],preobservation:[],fixture:null,model_snapshot_before:null,model_snapshot_after:null,result:'blocked'};
const validHash=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
function require(x,reason='contract_mismatch'){if(!x)throw Object.assign(new Error('smoke blocked'),{safeReason:reason});}
const known=new Set(['binding_mismatch','route_blocked','source_dns_failed','source_https_failed','source_unavailable','redirect_not_followed','source_drift','source_semantic_marker_missing','contract_mismatch','fixture_mismatch','transport_mismatch','unsafe_output','model_changed','model_snapshot_failed','timeout','official_command_failed','unknown']);
function categorize(s){
  if(/proxy configurado|proxy inválido/i.test(s))return 'route_blocked';
  if(/falha de DNS/i.test(s))return 'source_dns_failed';
  if(/consulta HTTPS falhou/i.test(s))return 'source_https_failed';
  if(/mudou entre consultas|mudou; colete/i.test(s))return 'source_drift';
  if(/redirecionamento/i.test(s))return 'redirect_not_followed';
  if(/indisponível|acima do limite/i.test(s))return 'source_unavailable';
  return 'official_command_failed';
}
function exact(o,keys){return o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k));}
function read(p,max=128*1024){const s=fs.lstatSync(p);require(s.isFile()&&!s.isSymbolicLink()&&s.size<=max,'unsafe_output');const b=fs.readFileSync(p);require(b.length===s.size,'unsafe_output');const v=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(b));return {v,b};}
function snapshot(){
  const entries=[];let total=0;
  function walk(dir,rel=''){for(const name of fs.readdirSync(dir).sort()){
    require(/^[\w. @()+,-]+$/.test(name)&&name!=='.'&&name!=='..','model_snapshot_failed');
    const p=path.join(dir,name),r=rel?rel+'/'+name:name,st=fs.lstatSync(p);
    require(!st.isSymbolicLink(),'model_snapshot_failed');
    if(st.isDirectory()){entries.push([r,'directory']);walk(p,r);}
    else{require(st.isFile()&&st.size<=32*1024*1024,'model_snapshot_failed');total+=st.size;require(total<=128*1024*1024,'model_snapshot_failed');
      const b=fs.readFileSync(p);require(b.length===st.size,'model_snapshot_failed');entries.push([r,'file',st.size,h(b),st.mode&0o777]);}
    require(entries.length<=4096,'model_snapshot_failed');
  }}
  walk(model);return {files:entries.filter(e=>e[1]==='file').length,entries:entries.length,bytes:total,sha256:canonical(entries)};
}
const p=n=>path.join(work,n);
const eq=(x,y)=>JSON.stringify(x)===JSON.stringify(y);
const sourceSet=pins.sources.map(({id,url,origin})=>({id,url,origin}));
let phase='preflight';
function step(name,fn){phase=name;const result=fn();return result;}
function cli(name,args){
  phase=name;
  const result=spawnSync(process.execPath,[path.join(model,'tools/IntegraTech.IA.Toolkit/scripts/toolkit.mjs'),name,...args],{cwd:model,encoding:'utf8',timeout:180000,maxBuffer:256*1024,stdio:['ignore','pipe','pipe']});
  const row={name,exit:Number.isInteger(result.status)?result.status:null,status:'blocked'};
  status.steps.push(row);
  if(result.error||result.status!==0){row.reason=result.error?.code==='ETIMEDOUT'?'timeout':categorize(String(result.stderr??''));require(false,row.reason);}
  let obj;try{obj=JSON.parse(result.stdout);}catch{require(false,'unsafe_output');}
  require(obj&&typeof obj==='object'&&!Array.isArray(obj),'unsafe_output');
  // Only explicitly validated fields are published; raw CLI output never emitted.
  row.status='observed';return obj;
}
const receiptKeys=['final_url','accessed_at','content_sha256','bytes'];
function receipt(r,s){
  const prior=status.preobservation.find(x=>x.id===s.id);
  require(exact(r,receiptKeys)&&r.final_url===s.url&&r.accessed_at===status.fixture.date&&validHash(r.content_sha256)&&Number.isInteger(r.bytes)&&r.bytes>0&&r.bytes<=2*1024*1024,'source_drift');
  require(prior&&prior.sha256===r.content_sha256&&prior.bytes===r.bytes,'source_drift');
  return r;
}
function packet(actual,draft,origin){
  const expected=sourceSet.filter(s=>s.origin===origin);
  require(actual&&Array.isArray(actual.sources)&&actual.sources.length===expected.length,'contract_mismatch');
  const clone=structuredClone(actual);delete clone.verification;
  for(let i=0;i<expected.length;i++){
    require(clone.sources[i].id===expected[i].id&&clone.sources[i].url===expected[i].url,'binding_mismatch');
    receipt(clone.sources[i].receipt,expected[i]);delete clone.sources[i].receipt;
  }
  require(eq(clone,draft),'unsafe_output');
}
const publish=[];
try{
  require(/^[a-f0-9]{40}$/.test(base)&&validHash(archiveSha)&&process.version==='v24.24.0','binding_mismatch');
  require(!process.env.GH_TOKEN&&!process.env.GITHUB_TOKEN,'route_blocked');
  require(h(fs.readFileSync(path.join(relay,'prepare-fixture.mjs')))===pins.fixture_generator_sha256,'fixture_mismatch');
  for(const [name,digest] of Object.entries(pins.toolkit_file_sha256))require(h(fs.readFileSync(path.join(model,name)))===digest,'transport_mismatch');
  status.model_snapshot_before=snapshot();
  const lib=await import(pathToFileURL(path.join(model,'tools/IntegraTech.IA.Toolkit/scripts/lib/domain-research.mjs')));
  const route=lib.inspectResearchRoute();status.route={status:route.status,reason_code:route.reason_code,network:route.network};
  require(route.reason_code==='research_network_not_checked','route_blocked');
  phase='source_preobservation';
  // First controlled observation sets exact digests (not invented in proposal).
  // No redirect or request injection at this step.
  for(const s of sourceSet){
    let response;try{response=await lib.httpsRequest(s.url);}catch(e){require(false,categorize(String(e?.message??'')));}
    require(response.status===200,[301,302,303,307,308].includes(response.status)?'redirect_not_followed':'source_unavailable');
    require(Buffer.isBuffer(response.body)&&response.body.length>0&&response.body.length<=2*1024*1024,'source_unavailable');
    const t=new TextDecoder('utf-8',{fatal:true}).decode(response.body);let markers=false;
    if(s.id==='wcag22')markers=/Web Content Accessibility Guidelines/i.test(t)&&/WCAG\s*2\.2/i.test(t)&&/Success Criteria/i.test(t);
    if(s.id==='react-manifest'){try{const j=JSON.parse(t);markers=j.name==='react'&&j.version==='19.3.1';}catch{}}
    if(s.id==='vite-guide')markers=/dev server/i.test(t)&&/build/i.test(t)&&/static|production/i.test(t);
    status.preobservation.push({id:s.id,url:s.url,origin:s.origin,http_status:200,sha256:h(response.body),bytes:response.body.length,date:new Date().toISOString().slice(0,10),marker_check:markers?'observed':'not_observed'});
    require(markers,'source_semantic_marker_missing');
  }
  const date=new Date().toISOString().slice(0,10);
  require(status.preobservation.every(s=>s.date===date),'source_drift');
  phase='fixture_generate';
  const r=spawnSync(process.execPath,[path.join(relay,'prepare-fixture.mjs'),model,work,date],{cwd:model,encoding:'utf8',timeout:30000,maxBuffer:64*1024});
  require(r.status===0&&!r.error,'fixture_mismatch');
  const names=Object.keys(pins.original_proposal_sha256);
  require(eq(fs.readdirSync(work).sort(),names.sort()),'fixture_mismatch');
  const generated={};for(const name of names){const x=read(p(name));generated[name]={raw_sha256:h(x.b),canonical_sha256:canonical(x.v)};}
  for(const name of ['context.json','domain-draft.json'])require(generated[name].raw_sha256===pins.original_proposal_sha256[name],'fixture_mismatch');
  if(date===pins.original_proposal_date)for(const name of names)require(generated[name].raw_sha256===pins.original_proposal_sha256[name],'fixture_mismatch');
  const context=read(p('context.json')).v,dd=read(p('domain-draft.json')).v,td=read(p('technical-draft.json')).v,tech=read(p('technology-supplement-proposed.json')).v;
  require(canonical(context)===pins.context_canonical_sha256&&tech.context_sha256===pins.context_canonical_sha256&&tech.approval.status==='proposed'&&tech.approval.source_reference===null,'fixture_mismatch');
  require(eq(dd.sources.map(s=>({id:s.id,url:s.url,origin:'domain'})),sourceSet.filter(s=>s.origin==='domain'))&&eq(td.sources.map(s=>({id:s.id,url:s.url,origin:'technical'})),sourceSet.filter(s=>s.origin==='technical'))&&[...dd.sources,...td.sources].every(s=>!Object.hasOwn(s,'receipt'))&&!td.verification,'fixture_mismatch');
  require(eq(tech.options.find(x=>x.id===tech.selected_option).source_urls,sourceSet.map(s=>s.url))&&tech.research.every(s=>s.accessed_at===date&&s.status==='consulted'),'fixture_mismatch');
  status.fixture={date,generated,context_canonical_sha256:canonical(context),technology_sha256:td.technology_sha256,preparation_historical:'none_fixture_only'};
  const common=['--context-file',p('context.json')];
  const a=cli('research-collect',[...common,'--preparation-file',p('domain-draft.json'),'--output',p('domain-actual.json')]);
  require(a.status==='collected','contract_mismatch');
  const domain=read(p('domain-actual.json'));packet(domain.v,dd,'domain');require(!Object.hasOwn(domain.v,'verification'),'unsafe_output');
  const domainPin=h(domain.b);publish.push(['domain-actual.json',domain.b]);
  const b=cli('specialist-check',[...common,'--preparation-file',p('domain-actual.json')]);
  require(b.status==='ready'&&b.capability_recommendations==='complete','contract_mismatch');
  require(h(read(p('domain-actual.json')).b)===domainPin,'model_changed');
  const techArgs=[...common,'--decision-file',p('technology-supplement-proposed.json'),'--preparation-file',p('domain-actual.json')];
  const c=cli('technical-research-collect',[...techArgs,'--technical-research-file',p('technical-draft.json'),'--output',p('technical-collected.json')]);
  require(c.status==='collected'&&c.business_authorized===false,'contract_mismatch');
  const collected=read(p('technical-collected.json'));packet(collected.v,td,'technical');require(!Object.hasOwn(collected.v,'verification')&&c.technical_research_sha256===canonical(collected.v),'contract_mismatch');
  publish.push(['technical-collected.json',collected.b]);
  const d=cli('technical-research-revalidate',[...techArgs,'--technical-research-file',p('technical-collected.json'),'--output',p('technical-actual.json')]);
  require(d.status==='revalidated'&&d.business_authorized===false,'contract_mismatch');
  const actual=read(p('technical-actual.json'));packet(actual.v,td,'technical');
  const {verification,...rest}=actual.v;require(eq(rest,collected.v)&&exact(verification,['preparation_sha256','transport','transport_sha256','revalidated_at','source_map','observations'])&&verification.preparation_sha256===canonical(collected.v)&&verification.transport==='guarded-https-v1'&&validHash(verification.transport_sha256)&&verification.revalidated_at===date,'transport_mismatch');
  const expectedTransport=canonical(['domain-research.mjs','secret-patterns.mjs','technical-research.mjs'].map(n=>pins.toolkit_file_sha256['tools/IntegraTech.IA.Toolkit/scripts/lib/'+n]));
  require(verification.transport_sha256===expectedTransport,'transport_mismatch');
  const expectedMap=sourceSet.map(s=>({id:s.id,url:s.url,origin:s.origin,receipt_sha256:canonical((s.origin==='domain'?domain.v:collected.v).sources.find(t=>t.id===s.id).receipt)}));
  require(eq(verification.source_map,expectedMap)&&verification.observations.length===1&&exact(verification.observations[0],['id','receipt'])&&verification.observations[0].id==='vite-guide','contract_mismatch');
  receipt(verification.observations[0].receipt,sourceSet[2]);
  require(d.technical_research_sha256===canonical(actual.v),'contract_mismatch');
  publish.push(['technical-actual.json',actual.b]);
  const e=cli('technical-research-check',[...techArgs,'--technical-research-file',p('technical-actual.json')]);
  require(e.status==='verified_record'&&e.authenticity==='local_record_not_authenticated'&&e.business_authorized===false&&e.technical_research_sha256===canonical(actual.v)&&e.technology_sha256===td.technology_sha256&&e.context_sha256===canonical(context)&&eq(e.source_map,expectedMap)&&e.transport==='guarded-https-v1','contract_mismatch');
  require(h(read(p('domain-actual.json')).b)===domainPin&&h(read(p('technical-collected.json')).b)===h(collected.b)&&h(read(p('technical-actual.json')).b)===h(actual.b),'model_changed');
  for(const [name,pin] of Object.entries(generated))require(h(read(p(name)).b)===pin.raw_sha256,'model_changed');
  status.official_check={status:e.status,authenticity:e.authenticity,network:e.network,business_authorized:e.business_authorized,technical_research_sha256:e.technical_research_sha256,technology_sha256:e.technology_sha256,context_sha256:e.context_sha256,source_map:e.source_map,transport:e.transport};
  status.domain_receipts_count=2;status.technical_receipts_count=1;
  status.result='stage1_observed_awaiting_human_exact_approval';
}catch(e){status.failure={phase,reason:known.has(e?.safeReason)?e.safeReason:'unknown'};}
finally{
  try{status.model_snapshot_after=snapshot();require(status.model_snapshot_before&&eq(status.model_snapshot_before,status.model_snapshot_after),'model_changed');}
  catch(e){status.result='blocked';status.failure={phase:'model_snapshot',reason:'model_snapshot_failed_or_changed'};}
  // Only previously checked actual receipt packets. No raw CLI logs, source bodies or product files.
  status.artifacts={};
  if(status.model_snapshot_before&&eq(status.model_snapshot_before,status.model_snapshot_after))for(const [n,b] of publish){
    fs.writeFileSync(path.join(out,n),b,{flag:'wx',mode:0o600});status.artifacts[n]={raw_sha256:h(b),bytes:b.length};
  }
  fs.writeFileSync(path.join(out,'status.json'),JSON.stringify(status,null,2)+'\n',{flag:'wx',mode:0o600});
}
process.exitCode=status.result==='stage1_observed_awaiting_human_exact_approval'?0:2;
