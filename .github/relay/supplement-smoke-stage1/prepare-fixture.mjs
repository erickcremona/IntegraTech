// No network, no receipts and no approvals. Only builds a neutral proposal.
// Usage: node prepare-fixture.mjs MODEL_ROOT NEW_OUTPUT YYYY-MM-DD
// Supply date only after reviewing the three public sources in SMOKE.md.
import { mkdirSync, writeFileSync, existsSync } from 'node:fs';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
const [model,output,date]=process.argv.slice(2);
if(!model||!output||!/^\d{4}-\d{2}-\d{2}$/.test(date??'')||!Number.isFinite(Date.parse(date))||new Date(date).toISOString().slice(0,10)!==date||date>new Date().toISOString().slice(0,10))throw Error('Use MODEL_ROOT NEW_OUTPUT e data UTC efetivamente observada.');
const root=resolve(model),out=resolve(output);
if(existsSync(out))throw Error('Saída nova obrigatória');
const importLib=name=>import(pathToFileURL(join(root,'tools/IntegraTech.IA.Toolkit/scripts/lib',name)).href);
const {normalizeInitialContext}=await importLib('business-context.mjs');
const {architectureTechnologyHash}=await importLib('architecture-decision.mjs');
const {validateContract}=await importLib('contracts.mjs');
const hash=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const context=normalizeInitialContext({
 problem:'Demonstração descartável de lista local de tarefas fictícias.',
 current_situation:'Exemplo de pesquisa e preparação de interface do toolkit, não desenvolvimento de produto.',
 stakeholders:['Pessoa de teste fictícia'],
 desired_outcomes:['Preparar registro e perfil de interface sem aplicação real'],
 success_criteria:['Comprovar vínculo de pesquisa de domínio e pesquisa técnica separada, sem dados reais'],
 scope:['Somente preparação de um exemplo descartável; sem aplicação de negócio, publicação ou usuário real'],
 constraints:['Sem infraestrutura, provedor pago, credencial ou dados pessoais. Não instalar frontend nem executar gerador.'],
 known_rules:['Interface local demonstrativa deverá ter rótulos e navegação compreensíveis.']
});
const context_sha256=hash(context);
const wcag='https://www.w3.org/TR/2024/REC-WCAG22-20241212/';
const react='https://raw.githubusercontent.com/facebook/react/v19.3.1/packages/react/package.json';
const vite='https://raw.githubusercontent.com/vitejs/vite/v8.3.7/docs/guide/index.md';
const source=(id,url,title,publisher,findings)=>({id,url,title,publisher,authority:'Fonte oficial pública versionada; consultar e conferir antes de aprovar.',relevance:'Exemplo descartável de interface local acessível e stack compartilhada.',findings:[findings],required:true});
const sources=[
 source('wcag22',wcag,'WCAG 2.2 Recommendation 2024-12-12','W3C','Critérios de acessibilidade verificáveis independentes da tecnologia. Nenhuma conformidade inferida.'),
 source('react-manifest',react,'Manifesto React v19.3.1','React','Biblioteca UI, versão declarada na tag; não comprova instalação ou licenças transitivas.')
];
const technicalSource=source('vite-guide',vite,'Guia Vite v8.3.7','Vite','Guia distingue build estático de servidor de desenvolvimento; compatibilidade do produto não comprovada.');
const coverage=s=>({topic:s.title,rationale:'Evidência explícita da proposta de interface do exemplo.',source_ids:[s.id]});
const synthesis=s=>({topic:s.title,kind:'external_finding',finding:s.findings[0],source_ids:[s.id]});
const preparation={
 schema_version:1,context_sha256,
 assessment:{domain:'Exemplo local descartável',main_flow:'Escolher tecnologia, preparar perfil, não gerar aplicação',critical_questions:[],dimensions:['rules','data','integrations','constraints','out_of_scope'].map(topic=>({topic,conclusion:'Somente preparação de exemplo local sem dados reais, conforme contexto.',origin:'user',open_questions:[]}))},
 sources,coverage:sources.map(coverage),synthesis:sources.map(synthesis),
 risks:['Não declarar conformidade, build ou funcionamento de produto a partir da preparação.'],
 assumptions:['Uso exclusivo de prova descartável; ferramentas de produto não serão instaladas.'],
 action_plan:[{id:'discovery',objective:'Preparar exemplo e preservar vínculos',depends_on:[],deliverables:['Pesquisa e decisões propostas'],acceptance_criteria:['Recibos oficiais reais e aceite explícito'],validation:['Verificar contrato e status'],risks:['Bloqueio de rede exige parar']},{id:'coherence',objective:'Revisar coerência do exemplo',depends_on:['discovery'],deliverables:['Estado e perfil vinculados'],acceptance_criteria:['Nenhum efeito em produto real'],validation:['Conferir arquivos e hashes'],risks:['Não reaplicar adoção a projeto existente']}],
 capability_recommendations:{categories:['plugins','skills','agents','tools'].map(category=>({category,outcome:'none',rationale:'Exemplo somente estrutural, sem novas ferramentas externas.',item_ids:[]})),items:[]}
};
function decision(supplemental){
 const refs=supplemental?[...sources,technicalSource]:sources;
 return {schema_version:1,context_sha256,...(supplemental?{research_mode:'supplemental-v1'}:{}),drivers:['Exemplo UI local sem produto real; sem instalar stack.'],options:[{id:'local',stack:'React/Vite demonstrativo',presentation:'Web local descartável',technologies:['React 19.3.1','Vite 8.3.7'],rationale:'Perfil registry compartilhado e nenhuma implementação; a hipótese de build não será testada.',consequences:['Nenhuma dependência de produto instalada; prova restrita à materialização de perfil.'],source_urls:refs.map(s=>s.url),required_tools:[],interface:{platform:'web',framework:'react-vite',version:'19.3.1',rendering:'client',source_roots:['frontend'],component_library:'none',style_strategy:'css',design_system:'Exemplo neutro',targets:['Local descartável'],accessibility:['Teclado e semântica de controles'],validation:['Verificar perfil estrutural sem gerar produto'],source_urls:refs.map(s=>s.url)}}],selected_option:'local',research:refs.map(s=>({url:s.url,accessed_at:date,status:'consulted',findings:s.findings[0]})),validation:['Provar somente pesquisa real, vínculo, perfil e estado'],approval:{status:'proposed',source_reference:null}};
}
const legacy=decision(false),supplemental=decision(true);
const technical={schema_version:1,context_sha256,technology_sha256:architectureTechnologyHash(supplemental),sources:[technicalSource],coverage:[coverage(technicalSource)],synthesis:[synthesis(technicalSource)]};
function architecture(name,d){
 return {schema_version:1,mode:'initial',profile:'simple-application',layout:{name,presentation:d.options[0].presentation,stack:d.options[0].stack},context_sha256,technology_sha256:architectureTechnologyHash(d),source_binding_sha256:null,requirements:{schema_version:1,context_sha256,domain_complexity:'simple',modules:[],drivers:[],unknowns:[]},rationale:['Exemplo neutro descartável, sem módulos de negócio.'],alternatives:[{profile:'modular-monolith',reason:'Sem domínio complexo ou fronteira de produto no exemplo.'}],research:d.research.map(({status,...x})=>x),validation_strategy:['Verificar preparação e vínculos, sem código de produto.'],migration:null,approval:{status:'proposed'}};
}
for(const [k,v]of [['business-context',context],['domain-preparation',preparation],['technology-decision',legacy],['technology-decision',supplemental],['technical-research',technical]])validateContract(k,v);
mkdirSync(out,{recursive:true});
for(const [name,data]of Object.entries({'context.json':context,'domain-draft.json':preparation,'technology-legacy-proposed.json':legacy,'technology-supplement-proposed.json':supplemental,'technical-draft.json':technical,'architecture-legacy-proposed.json':architecture('ResearchLegacySmoke',legacy),'architecture-supplement-proposed.json':architecture('ResearchSmoke',supplemental)}))writeFileSync(join(out,name),JSON.stringify(data,null,2)+'\n',{flag:'wx'});
console.log(JSON.stringify({status:'proposal_only',context_sha256,technology_sha256:architectureTechnologyHash(supplemental),network:'not_executed',approval:'not_granted',output:out},null,2));
