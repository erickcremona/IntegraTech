import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const toolkit = new URL('../', import.meta.url);
const codexWire = review => ({...review,ux_assessment:null});
async function observedRaw(path){const {readTechnicalFileSnapshot}=await import(new URL('scripts/lib/technical-research.mjs',toolkit));const {createHash}=await import('node:crypto');const ob=readTechnicalFileSnapshot(path,2*1024*1024);return {identity:ob.identity,sha256:createHash('sha256').update(ob.bytes).digest('hex')};}
function fixture() {
  const repo = mkdtempSync(join(tmpdir(), 'integratech-dispatch-'));
  mkdirSync(join(repo, 'references'));
  writeFileSync(join(repo, 'references/project-state.json'), JSON.stringify({ scope_status: 'pending', plan_gate: 'pending' }));
  writeFileSync(join(repo, 'README.md'), 'base neutra');
  const task = JSON.parse(readFileSync(new URL('fabrica/templates/delegation.json', toolkit), 'utf8'));
  const review = JSON.parse(readFileSync(new URL('fabrica/templates/review.json', toolkit), 'utf8'));
  review.verdict = 'approved';
  return { repo, task, review };
}
test('dispatcher: revisão validada produz handoff comum em ambos provedores', async () => {
  const { dispatch } = await import(new URL('scripts/lib/dispatcher.mjs', toolkit));
  for (const provider of ['codex', 'claude']) {
    const { repo, task, review } = fixture();
    const result = await dispatch({ repo, provider, task, files: ['README.md'], phase: 'toolkit',
      probe: async () => ({ status: 'available' }),
      runner: async invocation => {
        assert.equal(invocation.shell, false);
        assert.ok(invocation.input.includes('base neutra'));
        return { code: 0, stdout: provider === 'claude' ? JSON.stringify({ type: 'result', is_error: false, structured_output: review }) : JSON.stringify(codexWire(review)) };
      } });
    assert.equal(result.status, 'completed');
    const handoff = JSON.parse(readFileSync(result.handoff, 'utf8'));
    assert.equal(handoff.provider, provider);
    assert.equal(handoff.task_id, task.task_id);
    assert.equal(handoff.verdict, 'approved');
    assert.ok(existsSync(result.output));
  }
});
test('dispatcher: indisponibilidade, erro, timeout e JSON inválido não concluem', async () => {
  const { dispatch } = await import(new URL('scripts/lib/dispatcher.mjs', toolkit));
  for (const response of [{ code: 1, stdout: 'secret never copy' }, { code: null, timedOut: true }, { code: 0, stdout: '{}' }, { code: 0, stdout: 'not json' }]) {
    const { repo, task } = fixture();
    const result = await dispatch({ repo, task, provider: 'claude', phase: 'toolkit', files: ['README.md'],
      probe: async () => ({ status: 'available' }), runner: async () => response });
    assert.equal(result.status, 'blocked');
    assert.equal('output' in result, false);
    assert.ok(!JSON.stringify(result).includes('secret never copy'));
  }
  const { repo, task } = fixture();
  let called = false;
  const result = await dispatch({ repo, task, provider: 'claude', phase: 'toolkit', files: ['README.md'],
    probe: async () => ({ status: 'unavailable' }), runner: async () => { called = true; } });
  assert.equal(result.status, 'blocked');
  assert.equal(called, false);
});
test('dispatcher preserves sanitized stable diagnostics for unusable review responses', async () => {
  const { dispatch } = await import(new URL('scripts/lib/dispatcher.mjs', toolkit));
  const { inspectRun } = await import(new URL('scripts/lib/runs.mjs', toolkit));
  for (const [response, expected] of [
    [{ code: 0, stdout: '' }, 'empty_output'],
    [{ code: 0, stdout: '{' }, 'invalid_json'],
    [{ code: 0, stdout: JSON.stringify({ task_id: 'wrong', review_type: 'code' }) }, 'identity_role_mismatch'],
    [null, 'contract_invalid'],
    [{ code: null, timedOut: true, stdout: '' }, 'timeout']
  ]) {
    const { repo, task, review } = fixture();
    const actualResponse = response ?? { code: 0, stdout: JSON.stringify({ task_id: task.task_id, review_type: review.review_type }) };
    const result = await dispatch({ repo, task, provider: 'codex', phase: 'toolkit', files: ['README.md'],
      probe: async () => ({ status: 'available' }), runner: async () => actualResponse });
    assert.equal(result.reason_code, expected);
    assert.equal(inspectRun(repo, result.run_id).reason_code, expected);
  }
});
test('dispatcher: bloqueia escopo, gate, executor mutante, escape e segredos', async () => {
  const { dispatch } = await import(new URL('scripts/lib/dispatcher.mjs', toolkit));
  const { repo, task, review } = fixture();
  const opts = { repo, task, provider: 'codex', phase: 'toolkit', files: ['README.md'],
    probe: async () => ({ status: 'available' }), runner: async () => ({ code: 0, stdout: JSON.stringify(codexWire(review)) }) };
  assert.equal((await dispatch({ ...opts, phase: 'business' })).status, 'blocked');
  assert.equal((await dispatch({ ...opts, task: { ...task, human_gate: 'pending' } })).status, 'blocked');
  assert.equal((await dispatch({ ...opts, task: { ...task, assigned_agent: 'application-engineer' } })).status, 'blocked');
  assert.equal((await dispatch({ ...opts, files: ['../outside.txt'] })).status, 'blocked');
  writeFileSync(join(repo, '.env'), 'PASSWORD=do-not-send');
  assert.equal((await dispatch({ ...opts, files: ['.env'] })).status, 'blocked');
  writeFileSync(join(repo, 'README.md'), 'api_key = "never-send-this"');
  assert.equal((await dispatch(opts)).status, 'blocked');
});
test('dispatcher: apaga saída bruta e respeita ownership de leitura', async () => {
  const { dispatch } = await import(new URL('scripts/lib/dispatcher.mjs', toolkit));
  const { repo, task } = fixture();
  let rawPath;
  const result = await dispatch({ repo, task, provider: 'codex', phase: 'toolkit', files: ['README.md'],
    probe: async () => ({ status: 'available' }), runner: async invocation => {
      rawPath = invocation.outputPath;
      writeFileSync(rawPath, 'invalid-sensitive-response');
      return { code: 0, stdout: 'invalid-sensitive-response',raw_output_snapshot:await observedRaw(rawPath) };
    } });
  assert.equal(result.status, 'blocked');
  assert.equal(existsSync(rawPath), false);
  const outsideOwnership = await dispatch({ repo, task: { ...task, file_ownership: { read: ['src/'], write: [] } }, provider: 'codex',
    phase: 'toolkit', files: ['README.md'], probe: async () => { throw new Error('não deveria executar'); } });
  assert.equal(outsideOwnership.status, 'blocked');
  assert.match(outsideOwnership.reason, /ownership/i);
});

test('dispatcher binds the exact package to expected hashes and rejects mutation during review', async () => {
  const { dispatch } = await import(new URL('scripts/lib/dispatcher.mjs', toolkit));
  const { createHash } = await import('node:crypto');
  const { repo, task, review } = fixture();
  const hash = value => createHash('sha256').update(value).digest('hex');
  const candidate = { sha256: hash('candidate'), hashes: { 'README.md': hash('base neutra') }, removed: [] };
  const options = { repo, task, candidate, provider: 'codex', phase: 'toolkit', files: ['README.md'], probe: async () => ({ status: 'available' }) };
  const good = await dispatch({ ...options, runner: async () => ({ code: 0, stdout: JSON.stringify(codexWire(review)) }) });
  assert.equal(good.candidate_sha256, candidate.sha256);
  assert.equal(typeof good.package_sha256, 'string');
  const stale = await dispatch({ ...options, runner: async () => { writeFileSync(join(repo, 'README.md'), 'modified during review'); return { code: 0, stdout: JSON.stringify(codexWire(review)) }; } });
  assert.equal(stale.status, 'blocked');
  let called = false;
  const mismatched = await dispatch({ ...options, runner: async () => { called = true; return { code: 0, stdout: JSON.stringify(codexWire(review)) }; } });
  assert.equal(mismatched.status, 'blocked');
  assert.equal(called, false);
});

test('dispatcher: known secret patterns block package or task before provider invocation', async () => {
  const { dispatch } = await import(new URL('scripts/lib/dispatcher.mjs', toolkit));
  const syntheticToken = ['ghp', 'X'.repeat(36)].join('_');
  for (const location of ['file', 'task']) {
    const { repo, task } = fixture();
    if (location === 'file') writeFileSync(join(repo, 'README.md'), 'Neutral example ' + syntheticToken);
    else task.objective = 'Neutral example ' + syntheticToken;
    let calls = 0;
    const result = await dispatch({ repo, task, provider: 'codex', phase: 'toolkit', files: ['README.md'],
      probe: async () => { calls++; return { status: 'available' }; },
      runner: async () => { calls++; return { code: 0, stdout: '' }; } });
    assert.equal(result.status, 'blocked');
    assert.equal(calls, 0);
    assert.equal(JSON.stringify(result).includes(syntheticToken), false);
  }
});
test('dispatcher: known secret patterns in provider response do not persist a review', async () => {
  const { dispatch } = await import(new URL('scripts/lib/dispatcher.mjs', toolkit));
  const { repo, task, review } = fixture();
  const syntheticToken = ['ghp', 'X'.repeat(36)].join('_');
  review.residual_risk = 'Neutral example ' + syntheticToken;
  const result = await dispatch({ repo, task, provider: 'codex', phase: 'toolkit', files: ['README.md'],
    probe: async () => ({ status: 'available' }), runner: async () => ({ code: 0, stdout: JSON.stringify(codexWire(review)) }) });
  assert.equal(result.status, 'blocked');
  assert.equal(result.output, undefined);
  assert.equal(JSON.stringify(result).includes(syntheticToken), false);
});

test('shared secret scanner has bounded practical scan time on a large neutral identifier', async () => {
  const { execFileSync } = await import('node:child_process');
  const scanModule = new URL('scripts/lib/secret-patterns.mjs', toolkit).href;
  const script = `import { scanText } from ${JSON.stringify(scanModule)}; console.log(JSON.stringify(scanText('a'.repeat(160000))));`;
  const output = execFileSync(process.execPath, ['--input-type=module', '-e', script], { encoding:'utf8', timeout:5000 });
  assert.deepEqual(JSON.parse(output), []);
  const { scanText } = await import(scanModule);
  const syntheticUrl = ['https://demo', ':fictitious', '@public.example.org'].join('');
  assert.deepEqual(scanText(syntheticUrl), ['credential_url']);
});

test('dispatcher: known secret patterns in canonical governance or skill block the entire prompt before provider probe', async () => {
  const { dispatch } = await import(new URL('scripts/lib/dispatcher.mjs', toolkit));
  const syntheticToken = ['ghp','X'.repeat(36)].join('_');
  for(const origin of ['governance.md','SKILL.md']){
    const {repo,task}=fixture();
    let calls=0;
    const result=await dispatch({repo,task,provider:'codex',phase:'toolkit',files:['README.md'],
      readCanonical:(path,encoding)=>readFileSync(path,encoding)+(String(path).endsWith(origin)?'\n'+syntheticToken:''),
      probe:async()=>{calls++;return{status:'available'};},runner:async()=>{calls++;return{code:0,stdout:''};}});
    assert.equal(result.status,'blocked');
    assert.equal(calls,0);
    assert.equal(JSON.stringify(result).includes(syntheticToken),false);
  }
});

test('dispatcher only accepts explicitly permitted review types; architecture never falls back to code', async () => {
  const { dispatch } = await import(new URL('scripts/lib/dispatcher.mjs', toolkit));
  const { inspectRun } = await import(new URL('scripts/lib/runs.mjs', toolkit));
  const { repo, task, review } = fixture();
  for (const provider of ['codex', 'claude']) {
    const opts = { repo, task, provider, phase: 'toolkit', files: ['README.md'], reviewType: 'architecture',
      probe: async () => ({ status: 'available' }) };
    const envelope = report => provider === 'claude' ? { type: 'result', is_error: false, structured_output: report } : codexWire(report);
    const accepted = await dispatch({ ...opts, runner: async ({ input }) => {
      assert.match(input, /review_type architecture\.\nGOVERNANÇA/);
      return { code: 0, stdout: JSON.stringify(envelope({ ...review, review_type: 'architecture' })) };
    } });
    assert.equal(accepted.status, 'completed');
    assert.equal(inspectRun(repo, accepted.run_id).review_type, 'architecture');
    const wrongType = await dispatch({ ...opts, runner: async () => ({ code: 0, stdout: JSON.stringify(envelope(review)) }) });
    assert.equal(wrongType.status, 'blocked');
    assert.equal(wrongType.reason_code, 'identity_role_mismatch');
    assert.equal('output' in wrongType, false);

    for (const [agent, requested] of [['code-reviewer', 'security'], ['security-reviewer', 'architecture'], ['data-migration-reviewer', 'code'], ['ux-accessibility-reviewer', 'data'], ['code-reviewer', 'invented']]) {
      let reachedProvider = false;
      const blocked = await dispatch({ ...opts, task: { ...task, assigned_agent: agent }, reviewType: requested,
        probe: async () => { reachedProvider = true; return { status: 'available' }; },
        runner: async () => { reachedProvider = true; return { code: 0, stdout: '' }; } });
      assert.equal(blocked.status, 'blocked');
      assert.equal(reachedProvider, false);
      assert.equal('output' in blocked, false);
    }
  }
});

const ONE_PIXEL_PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4//8/AAX+Av4N70a4AAAAAElFTkSuQmCC', 'base64');
const sha = async bytes => (await import('node:crypto')).createHash('sha256').update(bytes).digest('hex');
async function imageFixture(provider='codex') {
  const {repo,task} = fixture();
  task.assigned_agent = 'ux-accessibility-reviewer';
  const image = 'visual/mockup.png';
  mkdirSync(join(repo,'visual'));
  writeFileSync(join(repo,image), ONE_PIXEL_PNG);
  const candidate={sha256:await sha('candidate'),hashes:{[image]:await sha(ONE_PIXEL_PNG)},removed:[]};
  let calls=0;
  const options={repo,task,provider,candidate,phase:'toolkit',files:[image],
    probe:async()=>{calls++;return{status:'available',visual_transport:'supported'}},
    runner:async()=>{calls++;return{code:0,stdout:'{}'}}};
  return {repo,image,candidate,options,calls:()=>calls};
}

test('visual review explicitly blocks without sending even a hash-bound raster; reports inventory only', async () => {
  const {dispatch}=await import(new URL('scripts/lib/dispatcher.mjs', toolkit));
  const f=await imageFixture();
  const result=await dispatch(f.options);
  assert.equal(result.status,'blocked');
  assert.equal(result.reason_code,'review_visual_transport_unavailable');
  assert.equal(f.calls(),0);
  assert.equal(result.visual_manifest.status,'inventory_only');
  assert.equal(result.visual_manifest.provider,'codex');
  assert.equal(result.visual_manifest.candidate_sha256,f.candidate.sha256);
  assert.deepEqual(result.visual_manifest.images,[{path:f.image,sha256:f.candidate.hashes[f.image],bytes:ONE_PIXEL_PNG.length,type_hint:'png'}]);
  assert.match(result.visual_manifest.manifest_sha256,/^[0-9a-f]{64}$/);
  assert.equal(result.visual_manifest.sanitized,false);
  assert.equal(result.visual_manifest.visual_inspection,'not_performed');
  assert.equal(result.visual_manifest.transmission,'not_started');
  assert.equal(result.visual_manifest.provider_capability,'not_checked');
  assert.equal(result.output,undefined);
  assert.equal(result.run_id,undefined);
  assert.equal(JSON.stringify(result).includes(ONE_PIXEL_PNG.toString('base64')),false);
});

test('visual review must bind the candidate; a caller-asserted image approval does not enable transmission', async () => {
  const {dispatch}=await import(new URL('scripts/lib/dispatcher.mjs',toolkit));
  const f=await imageFixture();
  const absent=await dispatch({...f.options,candidate:undefined});
  assert.equal(absent.reason_code,'review_visual_candidate_required');
  assert.equal(absent.visual_manifest,undefined);
  const forged=await dispatch({...f.options,imageAuthorization:{approved:true,sanitized:true,provider:'codex'}});
  assert.equal(forged.reason_code,'review_visual_transport_unavailable');
  assert.equal(f.calls(),0);
});

test('visual review identifies provider limitation without probing or omitting image', async () => {
  const {dispatch}=await import(new URL('scripts/lib/dispatcher.mjs',toolkit));
  const f=await imageFixture('claude');
  const result=await dispatch(f.options);
  assert.equal(result.reason_code,'review_visual_provider_unsupported');
  assert.equal(result.visual_manifest.provider_capability,'unsupported');
  assert.equal(f.calls(),0);
});

test('visual review rejects bytes diverging from candidate hash', async () => {
  const {dispatch}=await import(new URL('scripts/lib/dispatcher.mjs',toolkit));
  const f=await imageFixture();
  writeFileSync(join(f.repo,f.image), Buffer.concat([ONE_PIXEL_PNG,Buffer.from('synthetic')]));
  const result=await dispatch(f.options);
  assert.equal(result.reason_code,'review_visual_input_invalid');
  assert.equal(result.visual_manifest,undefined);
  assert.equal(f.calls(),0);
});

test('visual review rejects invalid image signature and bytes above strict cap',async()=>{
  const {dispatch}=await import(new URL('scripts/lib/dispatcher.mjs',toolkit));
  for(const data of [Buffer.from('not an image'), Buffer.concat([ONE_PIXEL_PNG,Buffer.alloc(4*1024*1024)])]){
    const f=await imageFixture();
    writeFileSync(join(f.repo,f.image),data);
    f.candidate.hashes[f.image]=await sha(data);
    const result=await dispatch(f.options);
    assert.equal(result.reason_code,'review_visual_input_invalid');
    assert.equal(result.visual_manifest,undefined);
    assert.equal(f.calls(),0);
  }
});

test('visual review rejects hardlinked inputs and forbidden or non-owned paths before provider',async t=>{
  const {dispatch}=await import(new URL('scripts/lib/dispatcher.mjs',toolkit));
  const {linkSync}=await import('node:fs');
  const f=await imageFixture();
  const outside=await dispatch({...f.options,task:{...f.options.task,file_ownership:{read:['README.md'],write:[]}}});
  assert.equal(outside.status,'blocked');
  assert.equal(outside.visual_manifest,undefined);
  const hidden='.hidden.png';
  writeFileSync(join(f.repo,hidden),ONE_PIXEL_PNG);
  f.candidate.hashes[hidden]=await sha(ONE_PIXEL_PNG);
  assert.equal((await dispatch({...f.options,files:[hidden]})).reason_code,'review_visual_input_invalid');
  const hard='visual/hard.png';
  try {linkSync(join(f.repo,f.image),join(f.repo,hard));} catch(error) {if(['EPERM','ENOSYS','EOPNOTSUPP'].includes(error.code)){t.skip('hardlink capability unavailable');return;}throw error;}
  f.candidate.hashes[hard]=await sha(ONE_PIXEL_PNG);
  assert.equal((await dispatch({...f.options,files:[hard]})).reason_code,'review_visual_input_invalid');
  assert.equal(f.calls(),0);
});

test('visual review rejects symbolic links, package duplicates and excessive raster counts',async t=>{
  const {dispatch}=await import(new URL('scripts/lib/dispatcher.mjs',toolkit));
  const {symlinkSync}=await import('node:fs');
  const f=await imageFixture();
  const duplicate=await dispatch({...f.options,files:[f.image,f.image]});
  assert.equal(duplicate.reason_code,'review_visual_input_invalid');
  const files=[];
  for(let i=0;i<9;i++){
    const image='visual/'+i+'.png';
    writeFileSync(join(f.repo,image),ONE_PIXEL_PNG);
    f.candidate.hashes[image]=await sha(ONE_PIXEL_PNG);
    files.push(image);
  }
  assert.equal((await dispatch({...f.options,files})).reason_code,'review_visual_input_invalid');
  const symlink='visual/link.png';
  try {symlinkSync(join(f.repo,f.image),join(f.repo,symlink),'file');} catch(error) {if(['EPERM','ENOSYS','EOPNOTSUPP'].includes(error.code)){t.skip('symlink capability unavailable');return;}throw error;}
  f.candidate.hashes[symlink]=await sha(ONE_PIXEL_PNG);
  const linked=await dispatch({...f.options,files:[symlink]});
  assert.equal(linked.status,'blocked');
  assert.equal(linked.visual_manifest,undefined);
  assert.equal(f.calls(),0);
});

test('JPEG header and raw digest can be inventoried without claiming decode or metadata safety',async()=>{
  const {dispatch}=await import(new URL('scripts/lib/dispatcher.mjs',toolkit));
  const f=await imageFixture();
  const jpeg=Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAABAAEDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwD3+iiigD//2Q==','base64');
  const image='visual/sample.JPG';
  writeFileSync(join(f.repo,image),jpeg);
  f.candidate.hashes[image]=await sha(jpeg);
  const result=await dispatch({...f.options,files:[image]});
  assert.equal(result.reason_code,'review_visual_transport_unavailable');
  assert.deepEqual(result.visual_manifest.images,[{path:image,sha256:await sha(jpeg),bytes:jpeg.length,type_hint:'jpeg'}]);
  const syntheticContent=Buffer.from('synthetic hidden metadata marker');
  const appended=Buffer.concat([jpeg,syntheticContent]);
  writeFileSync(join(f.repo,image),appended);
  f.candidate.hashes[image]=await sha(appended);
  const second=await dispatch({...f.options,files:[image]});
  assert.equal(second.status,'blocked');
  assert.equal(second.visual_manifest.sanitized,false);
  assert.notEqual(second.visual_manifest.manifest_sha256,result.visual_manifest.manifest_sha256);
  assert.equal(JSON.stringify(second).includes(syntheticContent.toString()),false);
  assert.equal(f.calls(),0);
});

test('visual inventory bounds aggregate bytes and deterministically binds the ordered image listing', async () => {
  const {dispatch}=await import(new URL('scripts/lib/dispatcher.mjs',toolkit));
  const f=await imageFixture();
  const second='visual/another.png';
  writeFileSync(join(f.repo,second),ONE_PIXEL_PNG);
  f.candidate.hashes[second]=await sha(ONE_PIXEL_PNG);
  const one=await dispatch({...f.options,files:[f.image,second]});
  const two=await dispatch({...f.options,files:[second,f.image]});
  assert.equal(one.visual_manifest.manifest_sha256,two.visual_manifest.manifest_sha256);
  assert.deepEqual(one.visual_manifest.images.map(i=>i.path),[second,f.image]);
  const large=Buffer.concat([ONE_PIXEL_PNG,Buffer.alloc((4*1024*1024)-ONE_PIXEL_PNG.length)]);
  const paths=[];
  for(let i=0;i<4;i++){
    const image='visual/large-'+i+'.png';
    writeFileSync(join(f.repo,image),large);
    f.candidate.hashes[image]=await sha(large);
    paths.push(image);
  }
  assert.equal((await dispatch({...f.options,files:paths})).reason_code,'review_visual_input_invalid');
  assert.equal(f.calls(),0);
});

test('Codex wire schema closes every object and normalizes only optional nulls', async () => {
  const {codexReviewSchema, fromCodexReview}=await import(new URL('scripts/lib/codex-review-schema.mjs',toolkit));
  const {loadSchema,validateAgainstSchema,validateContract}=await import(new URL('scripts/lib/contracts.mjs',toolkit));
  const internal=loadSchema('review'), snapshot=JSON.stringify(internal), wireSchema=codexReviewSchema(internal);
  const found=wireSchema.properties.findings.items;
  function closed(schema){if(schema.properties){assert.deepEqual([...schema.required].sort(),Object.keys(schema.properties).sort());assert.equal(schema.additionalProperties,false);Object.values(schema.properties).forEach(closed);}if(schema.items)closed(schema.items);}
  closed(wireSchema);assert.equal(JSON.stringify(internal),snapshot);
  assert.deepEqual(found.properties.line.type,['integer','null']);
  assert.equal(found.properties.priority.enum.includes(null),true);
  assert.equal(wireSchema.properties.schema_version.type,'integer');
  const review={schema_version:1,task_id:'TASK-PENDING',review_type:'code',verdict:'approved',findings:[],residual_risk:'synthetic'};
  const wire={...review,ux_assessment:null};
  validateAgainstSchema(wireSchema,wire);assert.deepEqual(fromCodexReview(internal,wire),review);
  assert.throws(()=>validateAgainstSchema(wireSchema,review),/campo obrigatório/);
  assert.throws(()=>validateAgainstSchema(wireSchema,{...wire,extra:null}),/campo adicional/);
  assert.throws(()=>validateAgainstSchema(wireSchema,{...wire,task_id:null}),/tipo esperado/);
  const f={severity:'medium',title:'x',evidence:'y',path:'README.md',line:null,impact:'x',recommendation:'x'};
  const optional=Object.fromEntries(Object.keys(found.properties).filter(k=>!Object.hasOwn(f,k)).map(k=>[k,null]));
  const wireFinding={...f,...optional};
  const w={...wire,verdict:'changes_required',findings:[wireFinding]};
  validateAgainstSchema(wireSchema,w);
  const normalized=fromCodexReview(internal,w);
  assert.deepEqual(normalized,{...review,verdict:'changes_required',findings:[f]});
  validateContract('review',normalized,review.task_id);
  for(const type of ['security','architecture','ux_accessibility'])assert.throws(()=>validateContract('review',{...normalized,review_type:type}));
  assert.throws(()=>validateContract('review',{...review,review_type:'ux_accessibility'}),/aprovação UX/);
  assert.throws(()=>validateAgainstSchema(wireSchema,{...w,findings:[{...wireFinding,severity:null}]}));
});

test('Codex wire dispatcher uses exclusive transport schema then persists only normalized review and cleans temporary files',async()=>{
  const {dispatch}=await import(new URL('scripts/lib/dispatcher.mjs',toolkit));
  const {repo,task,review}=fixture();let schemaPath,rawPath,checked=false;
  const result=await dispatch({repo,task,provider:'codex',phase:'toolkit',files:['README.md'],probe:async()=>({status:'available'}),runner:async invocation=>{
    schemaPath=invocation.args[invocation.args.indexOf('--output-schema')+1];rawPath=invocation.outputPath;
    assert.match(schemaPath,/codex-review-schema\.tmp\.json$/);
    const wire=JSON.parse(readFileSync(schemaPath,'utf8'));
    assert.equal(wire.required.includes('ux_assessment'),true);assert.equal(wire.additionalProperties,false);
    checked=true;writeFileSync(rawPath,'synthetic temporary response');
    return {code:0,stdout:JSON.stringify({...review,ux_assessment:null}),raw_output_snapshot:await observedRaw(rawPath)};
  }});
  assert.equal(checked,true);assert.equal(result.status,'completed');
  assert.deepEqual(JSON.parse(readFileSync(result.output,'utf8')),review);
  assert.equal(existsSync(schemaPath),false);assert.equal(existsSync(rawPath),false);
});

test('Codex wire dispatcher rejects missing wire optional, extras and conditional security requirement',async()=>{
  const {dispatch}=await import(new URL('scripts/lib/dispatcher.mjs',toolkit));
  const {loadSchema}=await import(new URL('scripts/lib/contracts.mjs',toolkit));
  for(const kind of ['missing','extra','security']){
    const {repo,task,review}=fixture();let schemaPath;
    let wire=kind==='missing'?review:{...review,ux_assessment:null,extra:null};
    if(kind==='security'){task.assigned_agent='security-reviewer';const finding={severity:'medium',title:'x',evidence:'x',path:'README.md',line:null,impact:'x',recommendation:'x'};const keys=Object.keys(loadSchema('review').properties.findings.items.properties);wire={...review,review_type:'security',verdict:'changes_required',ux_assessment:null,findings:[Object.fromEntries(keys.map(k=>[k,Object.hasOwn(finding,k)?finding[k]:null]))]};}
    const result=await dispatch({repo,task,provider:'codex',phase:'toolkit',files:['README.md'],probe:async()=>({status:'available'}),runner:async invocation=>{schemaPath=invocation.args[invocation.args.indexOf('--output-schema')+1];return{code:0,stdout:JSON.stringify(wire)};}});
    assert.equal(result.status,'blocked',kind);assert.equal(result.reason_code,'contract_invalid',kind);assert.equal(result.output,undefined);assert.match(schemaPath,/codex-review-schema\.tmp\.json$/);assert.equal(existsSync(schemaPath),false);
  }
});

test('Codex wire dispatcher preserves a replaced temporary schema and blocks output',async()=>{
  const {dispatch}=await import(new URL('scripts/lib/dispatcher.mjs',toolkit));
  const {renameSync}=await import('node:fs');
  const {repo,task,review}=fixture();let schemaPath,changed=false;
  const result=await dispatch({repo,task,provider:'codex',phase:'toolkit',files:['README.md'],probe:async()=>({status:'available'}),runner:async invocation=>{
    schemaPath=invocation.args[invocation.args.indexOf('--output-schema')+1];assert.match(schemaPath,/codex-review-schema\.tmp\.json$/);
    renameSync(schemaPath,schemaPath+'.original');writeFileSync(schemaPath,'foreign replacement',{flag:'wx'});changed=true;
    return{code:0,stdout:JSON.stringify({...review,ux_assessment:null})};
  }});
  assert.equal(changed,true);assert.equal(result.status,'blocked');assert.equal(result.output,undefined);
  assert.equal(readFileSync(schemaPath,'utf8'),'foreign replacement');
});

test('Codex transport schema collision is fail-closed without deleting existing bytes',async()=>{
  const fs=(await import('node:fs')).default;
  const {syncBuiltinESMExports}=await import('node:module');
  const {dispatch}=await import(new URL('scripts/lib/dispatcher.mjs',toolkit));
  const {repo,task,review}=fixture();
  const original=fs.openSync;let hit=false,file,called=false;
  fs.openSync=function(path,flags,...args){
    if(typeof path==='string'&&path.endsWith('codex-review-schema.tmp.json')&&flags==='wx'&&!hit){
      hit=true;file=path;
      const fd=original(path,'wx',0o600);try{fs.writeFileSync(fd,'preexisting independent bytes');}finally{fs.closeSync(fd);}
    }
    return original(path,flags,...args);
  };syncBuiltinESMExports();
  try{
    const result=await dispatch({repo,task,provider:'codex',phase:'toolkit',files:['README.md'],probe:async()=>({status:'available'}),runner:async()=>{called=true;return {code:0,stdout:JSON.stringify(codexWire(review))};}});
    assert.equal(hit,true);assert.equal(called,false);assert.equal(result.status,'blocked');assert.equal(result.output,undefined);assert.equal(readFileSync(file,'utf8'),'preexisting independent bytes');
  }finally{fs.openSync=original;syncBuiltinESMExports();}
});

test('dispatcher records actual harmless subprocess start and exit without persisting raw output',async()=>{
  const {runProcess}=await import(new URL('scripts/lib/providers.mjs',toolkit));
  const {dispatch}=await import(new URL('scripts/lib/dispatcher.mjs',toolkit));
  const {inspectRun}=await import(new URL('scripts/lib/runs.mjs',toolkit));
  const marker='synthetic-process-private-marker';
  const cases=[
    {inv:{command:process.execPath,args:['-e',`console.log(${JSON.stringify(marker)});process.exitCode=7`]},started:true,reason:'process_exit_failed',code:7},
    {inv:{command:process.execPath,args:['-e',`console.log(${JSON.stringify(marker)})`]},started:true,reason:'invalid_json',code:0},
    {inv:{command:join(tmpdir(),'integratech-missing-fixture-executable-0000000'),args:[]},started:false,reason:'process_not_started',code:null}
  ];
  for(const c of cases){
    const response=await runProcess({...c.inv,timeoutMs:2000});
    assert.equal(response.process_started,c.started);
    assert.equal(response.code,c.code);
    const {repo,task}=fixture();let calls=0;
    const result=await dispatch({repo,task,provider:'codex',phase:'toolkit',files:['README.md'],probe:async()=>({status:'available'}),runner:async()=>{calls++;return response;}});
    assert.equal(calls,1);assert.equal(result.status,'blocked');assert.equal(result.reason_code,c.reason);
    const record=inspectRun(repo,result.run_id);assert.equal(record.reason_code,c.reason);assert.equal(record.exit_code,c.code);assert.equal(record.attempts,1);
    const dir=join(repo,'qa-artifacts/runs',result.run_id);const events=readFileSync(join(dir,'events.jsonl'),'utf8');const state=readFileSync(join(dir,'state.json'),'utf8');
    assert.equal((events+state+JSON.stringify(result)).includes(marker),false);
    const rows=events.trim().split('\n').map(JSON.parse);assert.equal(rows.find(x=>x.type==='run_finished').exit_code??null,c.code);
  }
});
test('dispatcher retains timeout, overflow and unknown process diagnosis precedence',async()=>{
  const {dispatch}=await import(new URL('scripts/lib/dispatcher.mjs',toolkit));
  const {inspectRun}=await import(new URL('scripts/lib/runs.mjs',toolkit));
  const cases=[
    [{process_started:true,code:7,timedOut:true,stdout:''},'timeout',7],
    [{process_started:true,code:7,overflow:true,stdout:''},'output_limit',7],
    [{code:null,error:'unknown-fixture'},'process_failed',null],
    [{code:0,process_started:false,stdout:'{}'},'process_not_started',0]
  ];
  for(const [response,reason,exit]of cases){
    const {repo,task}=fixture();const result=await dispatch({repo,task,provider:'codex',phase:'toolkit',files:['README.md'],probe:async()=>({status:'available'}),runner:async()=>response});
    assert.equal(result.status,'blocked');assert.equal(result.reason_code,reason);assert.equal(inspectRun(repo,result.run_id).exit_code,exit);
  }
});

test('dispatcher prelaunch foreign raw output is preserved when schema reservation collides',async()=>{
 const fs=(await import('node:fs')).default;const {syncBuiltinESMExports}=await import('node:module');const {dirname}=await import('node:path');
 const {dispatch}=await import(new URL('scripts/lib/dispatcher.mjs',toolkit));const {repo,task,review}=fixture();const original=fs.openSync;let raw,schema,called=false;
 fs.openSync=function(p,flags,...args){
  if(typeof p==='string'&&p.endsWith('codex-review-schema.tmp.json')&&flags==='wx'&&!raw){
   schema=p;raw=join(dirname(p),'provider-response.tmp');for(const [f,b]of [[raw,'foreign raw bytes'],[p,'foreign schema bytes']]){const fd=original(f,'wx',0o600);try{fs.writeFileSync(fd,b);}finally{fs.closeSync(fd);}}
  }return original(p,flags,...args);
 };syncBuiltinESMExports();
 try{const result=await dispatch({repo,task,provider:'codex',phase:'toolkit',files:['README.md'],probe:async()=>({status:'available'}),runner:async()=>{called=true;return{code:0,stdout:JSON.stringify(codexWire(review))};}});
 assert.equal(called,false);assert.equal(result.status,'blocked');assert.equal(readFileSync(raw,'utf8'),'foreign raw bytes');assert.equal(readFileSync(schema,'utf8'),'foreign schema bytes');
 }finally{fs.openSync=original;syncBuiltinESMExports();}
});

test('actual local subprocess outputPath refuses symlink before reading and preserves target',async t=>{
 const fs=await import('node:fs');const {runProcess}=await import(new URL('scripts/lib/providers.mjs',toolkit));
 const root=mkdtempSync(join(tmpdir(),'integratech-output-link-')),target=join(root,'neutral.txt'),out=join(root,'provider-response.tmp'),marker='synthetic-linked-content-must-not-be-read';
 writeFileSync(target,marker);
 try{fs.symlinkSync(target,out,'file');fs.unlinkSync(out);}catch(error){if(['EPERM','EACCES','ENOSYS'].includes(error.code)){t.skip('symlink unavailable on this host');return;}throw error;}
 const result=await runProcess({command:process.execPath,args:['-e',"require('node:fs').symlinkSync(process.argv[1],process.argv[2],'file')",target,out],outputPath:out,timeoutMs:2000});
 assert.equal(result.process_started,true);
 assert.equal(result.error,'OUTPUT_UNVERIFIED');assert.equal(result.stdout.includes(marker),false);assert.equal(fs.lstatSync(out).isSymbolicLink(),true);assert.equal(readFileSync(target,'utf8'),marker);
});

test('dispatcher cleanup failure returns the same blocked diagnostic as persisted run',async()=>{
 const {dispatch}=await import(new URL('scripts/lib/dispatcher.mjs',toolkit));const {inspectRun}=await import(new URL('scripts/lib/runs.mjs',toolkit));
 const {repo,task}=fixture();let raw;
 const result=await dispatch({repo,task,provider:'codex',phase:'toolkit',files:['README.md'],probe:async()=>({status:'available'}),runner:async invocation=>{raw=invocation.outputPath;writeFileSync(raw,'unowned synthetic bytes');return {code:0,stdout:'not json'};}});
 assert.equal(result.status,'blocked');assert.equal(result.reason_code,'execution_failed');assert.equal(inspectRun(repo,result.run_id).reason_code,result.reason_code);assert.equal(readFileSync(raw,'utf8'),'unowned synthetic bytes');
});

test('runProcess refuses a preexisting regular output without launching the child',async()=>{
 const {runProcess}=await import(new URL('scripts/lib/providers.mjs',toolkit));
 const root=mkdtempSync(join(tmpdir(),'integratech-output-existing-')),out=join(root,'provider-response.tmp'),marker='foreign unmodified response';
 writeFileSync(out,marker);let spawned=false;const result=await runProcess({command:process.execPath,args:['-e','process.exitCode=0'],outputPath:out,timeoutMs:1000,spawnProcess:()=>{spawned=true;throw new Error('must not launch');}});
 assert.equal(spawned,false);assert.equal(result.process_started,false);assert.equal(result.error,'OUTPUT_UNVERIFIED');assert.equal(readFileSync(out,'utf8'),marker);
});

test('dispatcher cleans observed raw bytes from harmless actual subprocess but preserves replacement',async()=>{
 const {dispatch}=await import(new URL('scripts/lib/dispatcher.mjs',toolkit));const {runProcess}=await import(new URL('scripts/lib/providers.mjs',toolkit));const {renameSync}=await import('node:fs');
 for(const replacement of [false,true]){
  const {repo,task,review}=fixture();let raw;
  const result=await dispatch({repo,task,provider:'codex',phase:'toolkit',files:['README.md'],probe:async()=>({status:'available'}),runner:async invocation=>{
    raw=invocation.outputPath;const r=await runProcess({command:process.execPath,args:['-e',"require('node:fs').writeFileSync(process.argv[1],process.argv[2],{flag:'wx'})",raw,JSON.stringify(codexWire(review))],outputPath:raw,timeoutMs:2000});
    assert.equal(r.code,0);assert.equal(r.process_started,true);assert.ok(r.raw_output_snapshot);
    if(replacement){renameSync(raw,raw+'.original');writeFileSync(raw,'unrelated replacement',{flag:'wx'});}
    return r;
  }});
  if(replacement){assert.equal(result.status,'blocked');assert.equal(result.reason_code,'execution_failed');assert.equal(result.output,undefined);assert.equal(readFileSync(raw,'utf8'),'unrelated replacement');}
  else{assert.equal(result.status,'completed');assert.deepEqual(JSON.parse(readFileSync(result.output,'utf8')),review);assert.equal(existsSync(raw),false);}
 }
});
