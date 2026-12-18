import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const toolkit = new URL('../', import.meta.url);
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
        return { code: 0, stdout: provider === 'claude' ? JSON.stringify({ type: 'result', is_error: false, structured_output: review }) : JSON.stringify({ ...review, ux_assessment: null }) };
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
    probe: async () => ({ status: 'available' }), runner: async () => ({ code: 0, stdout: JSON.stringify({ ...review, ux_assessment: null }) }) };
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
      return { code: 0, stdout: 'invalid-sensitive-response' };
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
  const good = await dispatch({ ...options, runner: async () => ({ code: 0, stdout: JSON.stringify({ ...review, ux_assessment: null }) }) });
  assert.equal(good.candidate_sha256, candidate.sha256);
  assert.equal(typeof good.package_sha256, 'string');
  const stale = await dispatch({ ...options, runner: async () => { writeFileSync(join(repo, 'README.md'), 'modified during review'); return { code: 0, stdout: JSON.stringify({ ...review, ux_assessment: null }) }; } });
  assert.equal(stale.status, 'blocked');
  let called = false;
  const mismatched = await dispatch({ ...options, runner: async () => { called = true; return { code: 0, stdout: JSON.stringify({ ...review, ux_assessment: null }) }; } });
  assert.equal(mismatched.status, 'blocked');
  assert.equal(called, false);
});

test('dispatcher: Codex recebe esquema estrito recursivo e preserva o contrato interno', async () => {
  const { dispatch } = await import(new URL('scripts/lib/dispatcher.mjs', toolkit));
  const { loadSchema, validateAgainstSchema } = await import(new URL('scripts/lib/contracts.mjs', toolkit));
  const original = loadSchema('review');
  const { repo, task, review } = fixture();
  review.verdict = 'changes_required';
  const finding = { severity: 'high', title: 'teste', evidence: 'exemplo', path: 'README.md',
    line: null, impact: 'exemplo', recommendation: 'exemplo', priority: 'P1' };
  const providerFinding = { ...Object.fromEntries(Object.keys(original.properties.findings.items.properties)
    .map(key => [key, null])), ...finding };
  let schemaPath;
  const result = await dispatch({ repo, task, provider: 'codex', phase: 'toolkit', files: ['README.md'],
    probe: async () => ({ status: 'available' }),
    runner: async invocation => {
      schemaPath = invocation.args[invocation.args.indexOf('--output-schema') + 1];
      const schema = JSON.parse(readFileSync(schemaPath, 'utf8'));
      for (const object of [schema, schema.properties.findings.items, schema.properties.ux_assessment.items]) {
        assert.deepEqual(object.required, Object.keys(object.properties));
        assert.equal(object.additionalProperties, false);
      }
      const wireReview = { ...review, findings: [providerFinding], ux_assessment: null };
      validateAgainstSchema(schema, wireReview);
      return { code: 0, stdout: JSON.stringify(wireReview) };
    } });
  assert.equal(result.status, 'completed');
  assert.deepEqual(JSON.parse(readFileSync(result.output, 'utf8')), { ...review, findings: [finding] });
  assert.equal(existsSync(schemaPath), false);
  assert.deepEqual(loadSchema('review'), original);
});

test('dispatcher: rejeita retorno Codex incompleto, inválido ou com campos extras', async () => {
  const { dispatch } = await import(new URL('scripts/lib/dispatcher.mjs', toolkit));
  for (const extra of [{}, { ux_assessment: null, unknown: true }, { ux_assessment: [] }, { ux_assessment: null, findings: null }]) {
    const { repo, task, review } = fixture();
    const result = await dispatch({ repo, task, provider: 'codex', phase: 'toolkit', files: ['README.md'],
      probe: async () => ({ status: 'available' }),
      runner: async () => ({ code: 0, stdout: JSON.stringify({ ...review, ...extra }) }) });
    assert.equal(result.reason_code, 'contract_invalid');
    assert.equal(result.output, undefined);
  }
});

test('dispatcher: null de transporte não dispensa requisitos de segurança ou UX', async () => {
  const { dispatch } = await import(new URL('scripts/lib/dispatcher.mjs', toolkit));
  const { loadSchema } = await import(new URL('scripts/lib/contracts.mjs', toolkit));
  const optionalFinding = loadSchema('review').properties.findings.items.properties;
  const finding = { ...Object.fromEntries(Object.keys(optionalFinding).map(key => [key, null])),
    severity: 'high', title: 'teste', evidence: 'exemplo', path: 'README.md', line: null,
    impact: 'exemplo', recommendation: 'exemplo' };
  const cases = [
    ['security-reviewer', 'security', 'changes_required', [finding]],
    ['ux-accessibility-reviewer', 'ux_accessibility', 'approved', []]
  ];
  for (const [role, reviewType, verdict, findings] of cases) {
    const { repo, task, review } = fixture();
    const result = await dispatch({ repo, task: { ...task, assigned_agent: role }, provider: 'codex', phase: 'toolkit',
      files: ['README.md'], probe: async () => ({ status: 'available' }),
      runner: async () => ({ code: 0, stdout: JSON.stringify({ ...review, review_type: reviewType, verdict, findings, ux_assessment: null }) }) });
    assert.equal(result.reason_code, 'contract_invalid', result.reason);
    assert.equal(result.output, undefined);
  }
});

for (const [label, source, expected, exitCode] of [
  ['revisor indisponível no spawn', null, 'process_not_started', null],
  ['revisor iniciado encerra com falha', 'process.stderr.write("MARCADOR_ERRO"); process.stdout.write("MARCADOR_SAIDA"); process.exitCode = 7;', 'process_exit_failed', 7],
  ['revisor encerra normalmente, mas devolve JSON inválido', 'process.stdout.write("MARCADOR_SAIDA");', 'invalid_json', 0]
]) {
  test(`dispatcher com processo fictício local: ${label}`, async t => {
    const { dispatch } = await import(new URL('scripts/lib/dispatcher.mjs', toolkit));
    const { runProcess } = await import(new URL('scripts/lib/providers.mjs', toolkit));
    const { inspectRun } = await import(new URL('scripts/lib/runs.mjs', toolkit));
    const { repo, task } = fixture();
    t.after(() => rmSync(repo, { recursive: true, force: true }));
    writeFileSync(join(repo, 'README.md'), 'MARCADOR_DOCUMENTO');
    let observed;
    const result = await dispatch({ repo, task, provider: 'codex', phase: 'toolkit', files: ['README.md'],
      probe: async () => ({ status: 'available' }),
      runner: async invocation => {
        observed = await runProcess({ ...invocation,
          command: source === null ? join(repo, 'MARCADOR_EXECUTAVEL_INEXISTENTE') : process.execPath,
          args: source === null ? [] : ['-e', source] });
        return observed;
      } });
    if (source !== null && observed?.error === 'EPERM') return t.skip('host não permite iniciar o Node filho');
    assert.equal(result.status, 'blocked');
    assert.equal(result.reason_code, expected);
    assert.equal('output' in result, false);
    const inspected = inspectRun(repo, result.run_id);
    assert.equal(inspected.reason_code, expected);
    assert.equal(inspected.exit_code, exitCode);
    const runPath = join(repo, 'qa-artifacts', 'runs', result.run_id);
    const audit = readFileSync(join(runPath, 'events.jsonl'), 'utf8');
    const state = readFileSync(join(runPath, 'state.json'), 'utf8');
    for (const record of [audit, state, JSON.stringify(result), JSON.stringify(inspected)])
      assert.doesNotMatch(record, /MARCADOR_/);
    const events = audit.trim().split('\n').map(row => JSON.parse(row));
    const processEvent = events.find(event => event.type === 'process_finished');
    assert.equal(processEvent.reason_code, expected === 'invalid_json' ? 'process_succeeded' : expected);
    assert.equal(processEvent.exit_code ?? null, exitCode);
    assert.equal(events.at(-1).reason_code, expected);
  });
}
