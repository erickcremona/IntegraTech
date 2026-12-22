// CI-only real execution on public synthetic packages prepared by an explicitly
// authorized setup step. The toolkit validator itself restores offline.
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve, join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { dotnetSourceDigest, validateIsolated } from '../../../scripts/lib/isolated-validation.mjs';
const feed = resolve(process.argv[2] ?? '');
if (!process.argv[2]) throw new Error('Provide the prepared local feed path.');
const fixtureRoot = fileURLToPath(new URL('./', import.meta.url));
const root = await mkdtemp(join(tmpdir(),'integratech-mstest-real-'));
const project='tests/deep/Atendimento.Tests/Atendimento.Tests.csproj';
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
