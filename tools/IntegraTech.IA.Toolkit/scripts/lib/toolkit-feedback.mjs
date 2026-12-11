import { existsSync, mkdirSync, readFileSync, appendFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { randomUUID, createHash } from 'node:crypto';
import { contained } from './paths.mjs';

const pathFor = repo => contained(resolve(repo), 'references/toolkit-feedback.jsonl');
const classifications = ['modelo', 'ambiente', 'produto', 'inconclusivo'];
const states = ['capturado', 'triado', 'promovido ao modelo', 'rejeitado', 'adiado'];
const validId = value => typeof value === 'string'
  && (/^TF-[A-Za-z0-9-]{8,64}$/.test(value) || /^feedback-[A-Za-z0-9][A-Za-z0-9_-]{0,120}$/.test(value));
const readEvents = repo => {
  const path = pathFor(repo);
  if (!existsSync(path)) return [];
  return readFileSync(path, 'utf8').split(/\r?\n/).filter(Boolean).map(line => JSON.parse(line));
};
const append = (repo, event) => {
  const path = pathFor(repo); mkdirSync(dirname(path), { recursive: true });
  appendFileSync(path, JSON.stringify(event) + '\n', { encoding: 'utf8', flag: 'a' });
  return event;
};

export function captureFeedback({ repo, record }) {
  if (!record || typeof record.stage !== 'string' || !record.stage.trim() || typeof record.description !== 'string' || !record.description.trim()) throw new Error('etapa e descrição observada são obrigatórias');
  if (!classifications.includes(record.classification)) throw new Error('classificação inválida');
  const id = record.id ?? `TF-${randomUUID()}`;
  if (!validId(id) || readEvents(repo).some(event => event.id === id)) throw new Error('ID inválido ou já registrado');
  const now = new Date().toISOString();
  return append(repo, { id, type: 'captured', at: now, stage: record.stage.trim(), description: record.description.trim(), evidence: record.evidence ?? null,
    project_impact: record.project_impact ?? '', classification: record.classification, suggested_improvement: record.suggested_improvement ?? '',
    sanitized_description: record.sanitized_description ?? '', sanitized_evidence: record.sanitized_evidence ?? null, sanitized_improvement: record.sanitized_improvement ?? '', sanitized_impact: record.sanitized_impact ?? '',
    status: 'capturado', model_change: null,
    history: [{ at: now, action: 'capturado' }] });
}

export function updateFeedback({ repo, id, status, reason, model_change, evidence }) {
  if (!states.slice(1).includes(status)) throw new Error('estado de triagem inválido');
  const current = readEvents(repo).filter(event => event.id === id).at(-1);
  if (!current) throw new Error('feedback não encontrado');
  if (['rejeitado', 'adiado'].includes(status) && !reason?.trim()) throw new Error('rejeição/adiamento exige motivo');
  if (status === 'promovido ao modelo') {
    const modelRepo = resolve(model_change?.repo ?? repo);
    if (!model_change?.path || !model_change?.version || !existsSync(contained(modelRepo, model_change.path))) throw new Error('promoção exige caminho e versão da alteração existente');
    const validation = evidence?.validation;
    if (!validation?.path || !/^[a-f0-9]{64}$/.test(validation.sha256 ?? '')) throw new Error('promoção exige referência e hash da evidência de validação');
    const validationPath = contained(modelRepo, validation.path);
    if (!existsSync(validationPath)) throw new Error('evidência de validação não encontrada');
    const validationText = readFileSync(validationPath, 'utf8');
    if (createHash('sha256').update(validationText).digest('hex') !== validation.sha256) throw new Error('hash da evidência de validação diverge');
    let report; try { report = JSON.parse(validationText); } catch { throw new Error('evidência de validação precisa ser JSON verificável'); }
    if (!['passed', 'valid', 'completed'].includes(report.status)) throw new Error('evidência não registra validação aprovada');
  }
  const at = new Date().toISOString();
  return append(repo, { ...current, type: 'decision', at, id, status, reason: reason ?? null, model_change: model_change ? { path: model_change.path, version: model_change.version ?? null } : current.model_change,
    resolution_evidence: evidence ?? null, history: [...current.history, { at, action: status, reason: reason ?? null, model_change: model_change?.path ?? null }] });
}

export function listFeedback({ repo }) {
  const latest = new Map();
  for (const event of readEvents(repo)) latest.set(event.id, event);
  return { status: 'available', path: 'references/toolkit-feedback.jsonl', records: [...latest.values()] };
}

export function exportFeedback({ repo, ids }) {
  const records = listFeedback({ repo }).records.filter(item => !ids?.length || ids.includes(item.id));
  return { schema_version: 1, exported_at: new Date().toISOString(), records: records.map(item => ({ id: item.id, date: item.at, stage: item.stage,
    technical_description: item.sanitized_description ?? '', sanitized_evidence: item.sanitized_evidence ?? null,
    project_impact: item.sanitized_impact ?? '', classification: item.classification, suggested_improvement: item.sanitized_improvement ?? '', status: item.status,
    model_change: item.model_change, history: item.history.map(({ at, action, reason, model_change }) => ({ at, action, reason, model_change })) })) };
}

export function importFeedback({ repo, package: input }) {
  if (input?.schema_version !== 1 || !Array.isArray(input.records)) throw new Error('pacote sanitizado inválido');
  const imported = [];
  for (const item of input.records) {
    if (typeof item.technical_description !== 'string' || !item.technical_description.trim()) throw new Error('cada item precisa de descrição técnica sanitizada');
    imported.push(captureFeedback({ repo, record: { id: item.id, stage: item.stage, description: item.technical_description,
      classification: item.classification, sanitized_description: item.technical_description, sanitized_evidence: item.sanitized_evidence,
      sanitized_improvement: item.suggested_improvement, sanitized_impact: item.project_impact, project_impact: item.project_impact } }));
  }
  return { status: 'imported', count: imported.length, ids: imported.map(item => item.id) };
}
