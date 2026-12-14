import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { snapshot, taskPaths } from './task-loop.mjs';
import { changes, inventory } from './candidate.mjs';

const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');

function snapshotSummary(repo, state) {
  const matches = state.snapshot_matches ?? snapshot(repo, { file_ownership: state.ownership }) === state.snapshot;
  const before = state.engineering?.files ?? state.baseline_files;
  if (!Array.isArray(before)) return { matches, inventory: 'unavailable' };
  let after;
  try { after = inventory(repo); }
  catch { return { matches, inventory: 'unavailable' }; }
  const previous = new Set(before.map(file => file.path));
  const current = new Set(after.map(file => file.path));
  const groups = { added: [], removed: [], modified: [] };
  for (const path of changes(before, after)) {
    const group = !previous.has(path) ? 'added' : !current.has(path) ? 'removed' : 'modified';
    groups[group].push(path);
  }
  return {
    matches,
    inventory: 'compared',
    reference: state.engineering ? 'candidate' : 'task_baseline',
    files: Object.fromEntries(Object.entries(groups).map(([kind, paths]) => [kind, {
      count: paths.length, paths: paths.slice(0, 10)
    }]))
  };
}

function nextAction(state) {
  const status=state.effective_status??state.status;
  switch (status) {
    case 'awaiting_gate': return state.human_gate==='none'
      ? 'Reavalie os gates com loop-advance --id <run_id> --revision <revision> --event gate_checked.'
      : 'Atenda ao gate humano registrado e reavalie os gates antes de avançar.';
    case 'implementation_pending': return 'Implemente somente os arquivos em ownership.write.';
    case 'validation_pending':
    case 'validation_blocked': return 'Investigue o bloqueio e execute loop-validate --id <run_id> --revision <revision>.';
    case 'review_pending':
    case 'review_blocked': {
      const completed=new Set((state.engineering?.reviews??[]).map(item=>item.type));
      const pending=(state.engineering?.required_reviews??[]).filter(type=>!completed.has(type));
      return pending.length?`Resolva os pareceres pendentes (${pending.join(', ')}) e reavalie o gate.`:'Reconcilie os pareceres e gates antes de avançar.';
    }
    case 'correction_pending': return 'Corrija os achados e registre um novo candidato autorizado.';
    case 'ready_for_delivery': return 'Apresente a entrega e conclua a tarefa pelo fluxo SDD aplicável.';
    case 'stale': return 'Reconcilie o candidato e as evidências atuais antes de concluir a tarefa.';
    default: return 'Consulte o estado completo para determinar a próxima ação.';
  }
}

export function taskRunSummary({ repo, state }) {
  const statePath = `qa-artifacts/loops/${state.id}/state.json`;
  const stateBytes = readFileSync(taskPaths(repo, state.id).state);
  const persisted=JSON.parse(stateBytes.toString('utf8'));
  const projection=structuredClone(state);
  for(const key of ['snapshot_matches','ux_gate','effective_status','delivery_valid','automatic_executor'])delete projection[key];
  if(JSON.stringify(persisted)!==JSON.stringify(projection))throw new Error('Registro mudou durante o resumo; consulte loop-status novamente.');
  const validation = state.engineering?.validation;
  const checks = validation?.checks ?? [];
  const lastGate = [...(state.events ?? [])].reverse().find(event => event.type === 'gate_checked');
  const status = state.effective_status ?? state.status;
  return {
    summary_type: 'task-run-summary',
    schema_version: 1,
    id: state.id,
    task_id: state.task_id,
    run_id: state.id,
    phase: state.phase,
    provider: state.provider,
    revision: state.revision,
    status: state.status,
    effective_status: status,
    snapshot: snapshotSummary(repo, state),
    gates: {
      human: state.human_gate,
      last_check: lastGate ? { result: lastGate.result, reason: lastGate.reason ?? null } : null,
      required_reviews: [...(state.engineering?.required_reviews ?? [])],
      completed_reviews: (state.engineering?.reviews ?? []).map(item => item.type)
    },
    validation: validation ? {
      status: validation.status,
      reason_code: validation.reason_code ?? null,
      execution_mode: validation.execution_mode ?? null,
      isolation: validation.isolation ?? null,
      diagnostics: validation.diagnostics ?? [],
      checks: {
        passed: checks.filter(item => item.code === 0).length,
        failed: checks.filter(item => item.code !== 0 && item.code !== null).length,
        unrecognized: checks.filter(item => item.code === null).length
      }
    } : null,
    reviews: (state.engineering?.reviews ?? []).map(({ type, verdict, candidate_sha256 }) => ({ type, verdict, candidate_sha256 })),
    ownership: { write: [...(state.ownership?.write ?? [])] },
    delivery_valid: state.delivery_valid ?? null,
    next_action: nextAction(state),
    state: { path: statePath, sha256: sha256(stateBytes) }
  };
}

export function traceabilitySummary(report) {
  const changes = report?.changes ?? {};
  const count = key => Array.isArray(changes[key]) ? changes[key].length : 0;
  return {
    status: report?.status ?? 'unknown',
    changes: {
      added_nodes: count('add_nodes'), updated_nodes: count('update_nodes'), removed_nodes: count('remove_nodes'),
      added_edges: count('add_edges'), removed_edges: count('remove_edges')
    },
    changed_sources: report?.changed_sources?.length ?? 0,
    review_required: report?.review_required?.length ?? 0,
    warnings: report?.warnings?.length ?? 0,
    suggestions: report?.suggestions?.length ?? 0,
    errors: (report?.errors ?? []).map(error => error.code).filter(code => typeof code === 'string')
  };
}
