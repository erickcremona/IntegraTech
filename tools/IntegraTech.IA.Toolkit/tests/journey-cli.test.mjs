import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { main } from '../scripts/toolkit.mjs';

function fixture(t) {
  const repo = mkdtempSync(join(tmpdir(), 'journey-'));
  t.after(() => rmSync(repo, {recursive:true, force:true}));
  mkdirSync(join(repo,'references'));
  const save=(path,data)=>writeFileSync(join(repo,path),JSON.stringify(data));
  save('project.json',{schema_version:1,name:'Fixture',slug:'fixture',is_model:false,provider:'codex'});
  save('references/project-state.json',{scope_status:'pending',execution_workflow:'sdd-v2'});
  save('references/business-context.json',{});
  return repo;
}
test('CLI apresenta jornada e planejamento sem criar estado, iniciar testes ou publicar', async t=>{
  const repo=fixture(t);
  const before = readdirSync(repo,{recursive:true}).sort();
  const initial = await main(['product-status','--repo',repo]);
  assert.equal(initial.schema_version,1);
  assert.equal(initial.current_phase,'discovery');
  assert.ok(initial.next_action.message);
  const early=await main(['release-preflight','--repo',repo]);
  assert.equal(early.status,'not_started');
  assert.equal(early.scope,'planning_only');
  assert.deepEqual(readdirSync(repo,{recursive:true}).sort(),before);
  assert.match(await main(['help']),/product-status/);
  assert.match(await main(['help']),/release-preflight/);
  assert.match(await main(['help']),/release-validate/);
});
test('CLI não aceita atestado de entrega sem prontidão e evidência', async t=>{
  const repo=fixture(t);
  const draft=await main(['release-init','--repo',repo,'--id','v1']);
  assert.equal(draft.status,'draft');
  const path=join(repo,draft.path);
  const before=readFileSync(path);
  await assert.rejects(main(['release-validate','--repo',repo,'--id','v1','--stage','staging','--evidence-file','qa-artifacts/absent.json']),/bloqueada/);
  assert.deepEqual(readFileSync(path),before);
});
