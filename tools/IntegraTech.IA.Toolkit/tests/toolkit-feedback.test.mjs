import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { captureFeedback, exportFeedback, importFeedback, listFeedback, updateFeedback } from '../scripts/lib/toolkit-feedback.mjs';

test('adoção captura feedback sem interrupção e preserva decisões append-only', t => {
  const repo = mkdtempSync(join(tmpdir(), 'toolkit-feedback-')); t.after(() => rmSync(repo, { recursive: true, force: true }));
  const item = captureFeedback({ repo, record: { id: 'TF-adoption-0001', stage: 'planejamento', description: 'O resumo divergiu do plano.', classification: 'modelo', sanitized_description: 'Resumo de retomada pode divergir do estado autoritativo.' } });
  assert.equal(item.status, 'capturado');
  updateFeedback({ repo, id: item.id, status: 'triado', reason: 'Reproduzido com arquivos desatualizados.' });
  assert.equal(listFeedback({ repo }).records[0].status, 'triado');
  assert.equal(readFileSync(join(repo, 'references/toolkit-feedback.jsonl'), 'utf8').trim().split(/\r?\n/).length, 2);
});

test('modelo importa somente o contrato sanitizado e preserva o ID de origem', t => {
  const repo = mkdtempSync(join(tmpdir(), 'feedback-import-')); t.after(() => rmSync(repo, { recursive: true, force: true }));
  const result = importFeedback({ repo, package: { schema_version: 1, records: [{ id: 'TF-origin-0001', stage: 'retomada', technical_description: 'Resumo não confere com plano autoritativo.', sanitized_evidence: { result: 'hash divergente' }, classification: 'modelo', suggested_improvement: 'comparar estado' }] } });
  assert.equal(result.status, 'imported');
  assert.equal(listFeedback({ repo }).records[0].id, 'TF-origin-0001');
  assert.equal(listFeedback({ repo }).records[0].description, 'Resumo não confere com plano autoritativo.');
});

test('captura e listagem aceitam IDs legados estáveis do feedback importado', t => {
  const repo = mkdtempSync(join(tmpdir(), 'feedback-legacy-id-')); t.after(() => rmSync(repo, { recursive: true, force: true }));
  const id = 'feedback-simple-app-review-projection-20261209';
  captureFeedback({ repo, record: { id, stage: 'resume', description: 'Review projection blocked a simple initial architecture.', classification: 'modelo' } });
  assert.equal(listFeedback({ repo }).records[0].id, id);
  assert.throws(() => captureFeedback({ repo, record: { id, stage: 'resume', description: 'duplicate', classification: 'modelo' } }), /ID inválido ou já registrado/);
});

test('exportação é sanitizada e promoção exige alteração existente e validação', t => {
  const repo = mkdtempSync(join(tmpdir(), 'toolkit-feedback-export-')); t.after(() => rmSync(repo, { recursive: true, force: true }));
  const item = captureFeedback({ repo, record: { id: 'TF-export-0001', stage: 'retomada', description: 'privado manuscrito', evidence: { path: 'private.docx', excerpt: 'segredo' }, classification: 'inconclusivo', sanitized_description: 'Verificação de resumo não compara o plano atual.', sanitized_impact: 'Dificulta identificar a próxima tarefa.' } });
  const exported = exportFeedback({ repo });
  assert.equal(exported.records[0].technical_description, 'Verificação de resumo não compara o plano atual.');
  assert.equal(exported.records[0].project_impact, 'Dificulta identificar a próxima tarefa.');
  assert.equal(JSON.stringify(exported).includes('segredo'), false);
  assert.equal(JSON.stringify(exported).includes('private.docx'), false);
  assert.throws(() => updateFeedback({ repo, id: item.id, status: 'promovido ao modelo', model_change: { path: 'model.mjs' }, evidence: { validation: 'passed' } }), /alteração existente/);
  writeFileSync(join(repo, 'model.mjs'), 'change');
  const validationText = JSON.stringify({ status: 'passed' }); writeFileSync(join(repo, 'validation.json'), validationText);
  const validation = { path: 'validation.json', sha256: createHash('sha256').update(validationText).digest('hex') };
  updateFeedback({ repo, id: item.id, status: 'promovido ao modelo', model_change: { path: 'model.mjs', version: 'abc123' }, evidence: { validation } });
  assert.throws(() => updateFeedback({ repo, id: item.id, status: 'promovido ao modelo', model_change: { path: 'model.mjs', version: 'abc123' }, evidence: { validation: { ...validation, sha256: '0'.repeat(64) } } }), /hash.*diverge/);
  assert.equal(listFeedback({ repo }).records[0].status, 'promovido ao modelo');
  assert.throws(() => updateFeedback({ repo, id: item.id, status: 'adiado' }), /exige motivo/);
});
