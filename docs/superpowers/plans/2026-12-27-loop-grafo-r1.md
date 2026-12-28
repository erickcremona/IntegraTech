# Vínculos explícitos de testes e aprovações — Plano de implementação R1

> Para execução: TDD e revisão independente; não mudar gates.

**Goal:** Grafo SDD v2 passa a orientar impacto de requisito/tarefa com referências explícitas e distinguidas de evidência.
**Architecture:** deriveTraceability gera os vínculos existentes de forma determinística. A validação identifica declarações, não comprova teste. Sem mutar loop, plano ou aprovação.
**Tech Stack:** runtime Node já usado pelo toolkit, zero dependências.
**Spec:** docs/superpowers/specs/2026-12-27-loop-grafo-design.md, etapa 1.

## Passos
- [ ] Acrescentar testes a graph-sync.test.mjs usando fixture v2 com duas tarefas que compartilham caminho de teste, um futuro teste ausente, ambos com requisitos distintos. Assertar nós com pointers da declaração, IDs estáveis e alcance de teste/aprovação, sem vínculo cruzado. Falhar inicialmente. Testar spec/design divergente, unknown requisito, alteração/reordenação e preservação de grafo/aceite. Verificar teste v1.
- [ ] Alterar traceability-sources.mjs para validar hashes de contexto/spec/design, vincular cada tarefa ao seu test_paths[i] por ID estável, reportar requisito inexistente e relacionar requisito/tarefa ao aceite exato do plano. Em traceability-graph.mjs emitir avisos test_declaration_only e requirement_with_declared_tests_only para nós de declaração e manter o scope declared_links_only. Sem ler caminho declarado como arquivo e sem criar evidência. Retomadas consultivas usam dry-run, diagnóstico de capacidade explícito e códigos estáveis; não modificar gates. Regras existentes de limites, sync e hashes continuam.
- [ ] Rodar RED→GREEN, prova em cópia dos blobs reais de PlanejaTech, teste de alteração de spec/desenho, verificar nenhum arquivo/snapshot externo alterado. Atualizar docs/inicio/grafo-rastreabilidade.md e baseline. Rodar npm run check, npm test, npm run verify; revisar exact diff e CI antes de PR/merge. Etapa 2 separada, sem aprovar evidências por inferência.
