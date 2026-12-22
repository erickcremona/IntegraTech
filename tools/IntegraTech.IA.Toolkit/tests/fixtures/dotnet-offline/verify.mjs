// CI-only real execution on public synthetic packages prepared by an explicitly
// authorized setup step. The toolkit validator itself restores offline.
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, rm, cp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve, join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { dotnetSourceDigest, validateIsolated } from '../../../scripts/lib/isolated-validation.mjs';
const feed = resolve(process.argv[2] ?? '');
if (!process.argv[2]) throw new Error('Provide the prepared local feed path.');
const fixtureRoot = fileURLToPath(new URL('./', import.meta.url));
const root = await mkdtemp(join(tmpdir(),'integratech-mstest-real-'));
const project='tests/deep/Atendimento.Tests/Atendimento.Tests.csproj';
// A fixture-only diagnostic, never an option to expose real validation logs.
// On a Windows restore failure replay the public synthetic project in a fresh
// directory with the same allowlisted environment and arguments as the validator.
// This second observation cannot change the actual validation verdict.
async function diagnosePublicFixtureRestore(){
  const staging=await mkdtemp(join(tmpdir(),'integratech-validation-'));
  try{
    const candidate=join(staging,'candidate'),localFeed=join(staging,'local-nuget-source');
    const dotnetRoot=process.env.DOTNET_ROOT;
    if(!dotnetRoot){console.log('Synthetic diagnostic: DOTNET_ROOT unset');return;}
    for(const path of [project,'tests/deep/Atendimento.Tests/AtendimentoTests.cs']){
      const dest=join(candidate,path);await mkdir(dirname(dest),{recursive:true});
      await writeFile(dest,await readFile(join(fixtureRoot,path)),{flag:'wx',mode:0o600});
    }
    await cp(feed,localFeed,{recursive:true,errorOnExist:true,force:false});
    const config=join(staging,'nuget.config');
    const escape=value=>value.replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;');
    await writeFile(config,`<configuration><packageSources><clear/><add key="offline" value="${escape(localFeed)}"/></packageSources><fallbackPackageFolders><clear/></fallbackPackageFolders></configuration>`,{flag:'wx'});
    for(const path of ['qa-artifacts','.scratch',join(dirname(project),'bin'),join(dirname(project),'obj')])await mkdir(join(candidate,path),{recursive:true});
    const systemRoot=process.env.SystemRoot??process.env.WINDIR??'C:\\Windows';
    const env={PATH:[dirname(process.execPath),join(systemRoot,'System32'),dotnetRoot].join(';'),SystemRoot:systemRoot,WINDIR:systemRoot,TEMP:staging,TMP:staging,DOTNET_ROOT:dotnetRoot,DOTNET_CLI_HOME:join(staging,'dotnet-home'),NUGET_PACKAGES:join(staging,'nuget'),DOTNET_SKIP_FIRST_TIME_EXPERIENCE:'1',DOTNET_NOLOGO:'1',DOTNET_CLI_UI_LANGUAGE:'en-US',DOTNET_CLI_TELEMETRY_OPTOUT:'1',DOTNET_CLI_WORKLOAD_UPDATE_NOTIFY_DISABLE:'true',NUGET_HTTP_CACHE_PATH:join(staging,'nuget-http'),HOME:staging,USERPROFILE:staging,APPDATA:join(staging,'appdata'),LOCALAPPDATA:join(staging,'localappdata'),MSBUILDDISABLENODEREUSE:'1'};
    const executable=join(dotnetRoot,'dotnet.exe');
    const commands=[
      ['msbuild',project,'-getProperty:TargetFramework,TargetFrameworks'],
      ['restore',project,'--source',localFeed,'--configfile',config,'-p:NuGetAudit=false','-p:RestoreAdditionalProjectSources=','-p:RestoreFallbackFolders=']
    ];
    for(const args of commands){
      const observation=spawnSync(executable,args,{cwd:candidate,env,encoding:'utf8',stdio:['ignore','pipe','pipe'],shell:false,windowsHide:true,timeout:120000,maxBuffer:65536});
      const output=[observation.stdout??'',observation.stderr??''].join('\n');
      const errorLines=output.split(/\r?\n/).filter(line=>/error|exception|failed|denied|not found/i.test(line)).slice(0,12);
      console.log('Synthetic diagnostic',JSON.stringify({stage:args[0],exit:observation.status,spawn_error:observation.error?.code??null,errors:errorLines.map(line=>line.replace(/[\x00-\x1f\x7f]/g,' ').slice(0,500))}));
      if(observation.status!==0)break;
    }
  }catch(error){console.log('Synthetic diagnostic could not run',String(error.code??error.name));}
  finally{await rm(staging,{recursive:true,force:true});}
}
try {
  const files={};
  for(const path of [project,'tests/deep/Atendimento.Tests/AtendimentoTests.cs']){
    const bytes=await readFile(join(fixtureRoot,path));
    await mkdir(dirname(join(root,path)),{recursive:true});
    await writeFile(join(root,path),bytes,{flag:'wx'});
    files[path]=createHash('sha256').update(bytes).digest('hex');
  }
  const source=await dotnetSourceDigest(feed);
  assert.ok(source.packages>0);
  const result=await validateIsolated({repo:root,files,oracles:{root,files},requestedTests:[project],
    profile:'dotnet-mstest-offline-v1',dotnetPackageSource:{path:feed,sha256:source.sha256},timeoutMs:240000});
  console.log(JSON.stringify(result,null,2));
  if(process.platform==='win32'&&result.reason_code==='dotnet_restore_failed'&&process.env.GITHUB_ACTIONS==='true'&&process.env.RUNNER_ENVIRONMENT==='github-hosted'&&process.env.RUNNER_TEMP&&feed===resolve(process.env.RUNNER_TEMP,'fixture-feed'))await diagnosePublicFixtureRestore();
  assert.equal(result.status,'passed',result.reason_code);
  assert.deepEqual(result.test_files,[{path:project,sha256:files[project],test_count:2}]);
  // Preserve and prove the older dedicated architectural console profile.
  const architectureRoot=join(root,'architecture-candidate');
  const architectureProject='tests/Architecture.Fixture/Architecture.Fixture.csproj';
  const architectureFiles={};
  for(const path of [architectureProject,'tests/Architecture.Fixture/Program.cs']){
    const bytes=await readFile(join(fixtureRoot,path));
    await mkdir(dirname(join(architectureRoot,path)),{recursive:true});
    await writeFile(join(architectureRoot,path),bytes,{flag:'wx'});
    architectureFiles[path]=createHash('sha256').update(bytes).digest('hex');
  }
  const architecture=await validateIsolated({repo:architectureRoot,files:architectureFiles,
    oracles:{root:architectureRoot,files:architectureFiles},requestedTests:[architectureProject],
    profile:'dotnet-offline-v1',timeoutMs:120000});
  console.log(JSON.stringify(architecture,null,2));
  assert.equal(architecture.status,'passed',architecture.reason_code);
  assert.deepEqual(architecture.test_files,[{path:architectureProject,sha256:architectureFiles[architectureProject]}]);
}finally{await rm(root,{recursive:true,force:true});}
