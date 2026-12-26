// Version probes only. No install, network, shell snippets or tool names supplied by a document.
import { spawnSyncWithFileFallback as spawnSync } from './process-fallback.mjs';
import { realpathSync, statSync } from 'node:fs';
import { resolve, relative, isAbsolute, join, delimiter, dirname } from 'node:path';
const catalog=Object.freeze({
  node:{source:'https://nodejs.org/en/download/'},
  npm:{commands:['npm'],args:['--version'],source:'https://docs.npmjs.com/downloading-and-installing-node-js-and-npm'},
  git:{commands:['git'],args:['--version'],source:'https://git-scm.com/downloads'},
  curl:{commands:['curl'],args:['--version'],source:'https://curl.se/download.html'},
  python:{commands:['python3','python'],args:['--version'],source:'https://www.python.org/downloads/'},
  dotnet:{commands:['dotnet'],args:['--version'],source:'https://dotnet.microsoft.com/download'},
  java:{commands:['java'],args:['--version'],source:'https://adoptium.net/'},
  javac:{commands:['javac'],args:['-version'],source:'https://adoptium.net/'},
  go:{commands:['go'],args:['version'],source:'https://go.dev/dl/'},
  rustc:{commands:['rustc'],args:['--version'],source:'https://www.rust-lang.org/tools/install'},
  cargo:{commands:['cargo'],args:['--version'],source:'https://www.rust-lang.org/tools/install'},
  docker:{commands:['docker'],args:['--version'],source:'https://docs.docker.com/get-docker/'},
  cmake:{commands:['cmake'],args:['--version'],source:'https://cmake.org/download/'},
  adb:{commands:['adb'],args:['version'],source:'https://developer.android.com/tools/releases/platform-tools'}
});
function outside(repo,path){const r=relative(repo,path);return r.startsWith('..')||isAbsolute(r);}
function locate(commands,repo){
  const windows=process.platform==='win32';
  for(const command of commands)for(const entry of (process.env.PATH??'').split(delimiter)){
    if(!isAbsolute(entry)||!outside(repo,resolve(entry))||/WindowsApps/i.test(entry))continue;
    for(const suffix of windows?['.exe',...(command==='npm'?['.cmd']:[])]:['']){
      try{const p=realpathSync(join(entry,command+suffix));if(outside(repo,p)&&statSync(p).isFile())return p;}catch{}
    }
  }
  return null;
}
// Two to four decimal components, each at most five digits (including leading
// zeroes). The explicit full-match comparison rejects trailing line delimiters.
function validProductVersion(value){
  return typeof value==='string'&&value.length<=23&&/^\d{1,5}(?:\.\d{1,5}){1,3}$/.exec(value)?.[0]===value;
}
export function parseProductToolVersion(id,output){
  // Capture the entire first dotted numeric token before applying the bound.
  // Do not accept a valid-looking prefix or another number later in invalid output.
  const match=id==='go'?output.match(/\bgo(\d+(?:\.\d+)+)/):id==='adb'?output.match(/(?:^|\n)Version (\d+(?:\.\d+)+)/):output.match(/(?<!\.)\b(\d+(?:\.\d+)+)/);
  if(!match||!validProductVersion(match[1]))return null;
  const suffix=output.slice(match.index+match[0].length);
  // Compare the numeric core only, not release-channel or prerelease order.
  // Admit bounded version metadata (e.g. -rc1, -preview.1, +7), and documented
  // observed catalog banner forms, rather than arbitrary punctuation or a
  // truncated token. Numeric availability is not a stable-release attestation.
  const plain=/^(?:\s|$)/.test(suffix);
  const metadata=/^[-+][a-z0-9]+(?:[.-][a-z0-9]+){0,8}(?:\+[a-z0-9]+(?:[.-][a-z0-9]+){0,8})?(?:\s|$)/i.exec(suffix);
  const vendor=id==='git'&&/^\.windows\.\d{1,5}(?:\s|$)/i.test(suffix)
    ||id==='docker'&&/^,(?:\s|$)/.test(suffix);
  if(!plain&&!vendor&&!(metadata&&metadata[0].length<=80))return null;
  return match[1];
}
function probe(id,definition,repo){
  if(id==='node')return validProductVersion(process.versions.node)?{version:process.versions.node}:{status:'unverified'};
  const path=locate(definition.commands,repo);
  if(!path)return {status:'missing'};
  let cmd=path,args=definition.args;
  let env={...process.env,DOTNET_CLI_TELEMETRY_OPTOUT:'1',DOTNET_NOLOGO:'1'};
  const cwd=process.platform==='win32'?(process.env.SystemRoot??'C:/Windows'):'/';
  // Reuse the fixed cmd invocation already proved by the host dependency probe.
  // The resolved npm directory is passed as environment data, not interpolated
  // in a command line. Remove alternate PATH spellings and repository entries.
  if(process.platform==='win32'&&path.toLowerCase().endsWith('.cmd')){
    if(id!=='npm')return {status:'unverified'};
    cmd=join(cwd,'System32/cmd.exe');
    args=['/d','/s','/c','npm --version'];
    env=Object.fromEntries(Object.entries(env).filter(([key])=>!['PATH','PATHEXT'].includes(key.toUpperCase())));
    env.PATH=[dirname(path),dirname(process.execPath),join(cwd,'System32'),cwd].join(delimiter);
    env.PATHEXT='.COM;.EXE;.BAT;.CMD';
  }
  let result;
  try{result=spawnSync(cmd,args,{cwd,encoding:'utf8',timeout:8000,maxBuffer:64*1024,windowsHide:true,stdio:['ignore','pipe','pipe'],env});}catch{return {status:'unverified',reason_code:'probe_failed'};}
  if(result.error||result.status!==0)return {status:'unverified',reason_code:result.error?.code==='EPERM'?'probe_permission_denied':result.error?.code==='ETIMEDOUT'?'probe_timeout':'probe_failed'};
  const output=String(result.stdout)+'\n'+String(result.stderr);
  const version=parseProductToolVersion(id,output);
  return version?{version}:{status:'unverified'};
}
function atLeast(actual,minimum){
  const a=actual.split('.').map(Number),b=minimum.split('.').map(Number);
  for(let i=0;i<4;i++){const d=(a[i]??0)-(b[i]??0);if(d)return d>0;}
  return true;
}
export function inspectProductTools(selection,{repo=process.cwd()}={}){
  if(!Array.isArray(selection?.required_tools))return {status:'requirements_missing',checks:[],next_action:'Registre as ferramentas indispensáveis da alternativa selecionada (lista vazia somente quando justificada).'};
  if(selection.required_tools.length>32)throw new Error('Inventário de ferramentas acima do limite.');
  const checks=[],seen=new Set();
  for(const r of selection.required_tools){
    if(!r||typeof r.id!=='string'||!/^[a-z][a-z0-9-]{0,40}$/.test(r.id)||seen.has(r.id)||!validProductVersion(r.minimum_version)||typeof r.reason!=='string'||!r.reason.trim())throw new Error('Inventário de ferramentas inválido.');
    seen.add(r.id);
    const d=Object.hasOwn(catalog,r.id)?catalog[r.id]:null;
    const p=d?probe(r.id,d,resolve(repo)):{status:'unsupported'};
    checks.push({id:r.id,minimum_version:r.minimum_version,status:p.status??(atLeast(p.version,r.minimum_version)?'available':'incompatible'),...(p.version?{version:p.version}:{}),...(p.reason_code?{reason_code:p.reason_code}:{}),...(d?{source:d.source}:{})});
  }
  const ready=checks.every(c=>c.status==='available');
  return {status:ready?'ready':'blocked',checks,next_action:ready?'Ferramentas declaradas verificadas por versão; testes e disponibilidade de serviços continuam pendentes.':'Explique as ferramentas faltantes e o motivo; solicite autorização antes de instalar/atualizar por fonte oficial. Diagnóstico não é instalação; adoção só segue após todas as verificações. Ferramenta sem sondagem exige extensão segura do diagnóstico.'};
}
export function requireProductTools(selection,repo){
  const report=inspectProductTools(selection,{repo});
  if(report.status!=='ready')throw new Error('Ferramentas da adoção bloqueadas. '+report.next_action+' '+report.checks.filter(c=>c.status!=='available').map(c=>c.id+': '+c.status).join('; '));
  return report;
}
