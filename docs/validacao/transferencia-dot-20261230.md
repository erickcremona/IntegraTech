# Transferência para Dot — IntegraTech PR #77 — 30/12/2026

## Referências e estado remoto observado

Repositório: https://github.com/erickcremona/IntegraTech
PR #77: https://github.com/erickcremona/IntegraTech/pull/77
Estado observado pela API GitHub em 30/12: OPEN, DRAFT, não mergeado, mergeable=false; base main em cb965649d5266a99f9491b6642b72471e6ed1ec9; head dot/pr7-dispatcher-reconciliation em c6c83663a8f840fb2270e10586c3046d01844b0a; checks/statuses atuais retornaram lista vazia. A main remota está em c1b89c2f054292326973fd395c1da2d4e7c81876. Não atualizamos PR #77, não fizemos merge e não publicamos a branch de transferência como PR.

A transferência da prova local está baseada no head do PR #77, sem integrar main. O worktree candidate-integratech-pr77-20261229 tinha 16 arquivos staged (821 inserções, 10 remoções) decorrentes da reconciliação local de fluxo, diagnóstico e canários OFF. Eles não fazem parte do head remoto c6c8366 até o commit da nova branch de transferência. Não foi repetido o conjunto de testes.

## Evidência preservada e status de verificação

- Evidência previamente registrada no worktree: toolkit validate PASS (16 papéis) e git diff --check PASS. A verificação ampla ficou parada no primeiro de 63 testes após mais de dois minutos; resultado global NOT VERIFIED. Não foi repetida.
- O corpo atual de PR #77 declara historicamente 795 testes pass, 1 skip histórico Windows, check/verify do toolkit e revisão estática favorável no candidato original. Isso é conteúdo do PR, não status CI atual nem prova para os 16 arquivos locais adicionais.
- Status checks GitHub observado para c6c8366: vazio. Não há CI verde para o candidato de transferência.
- Sem teste real do dispatcher: dispatch_invocations=0 nesta retomada. Não emitir parecer PASS nem aprovar PR.

## O que falta para a prova real do dispatcher

1. Confirmar a rota efetiva do executor, conta e franquia disponíveis e custo adicional zero para uma única invocação. Essa confirmação não existe nos registros; nenhuma chamada foi feita.
2. Provar no contexto efetivamente usado pelo dispatcher a política de aprovação e sandbox: leitura permitida no checkout descartável; gravação negada e observada; checkout privado inacessível; resultado do processo e entrega registrados. Configuração/flags e suporte de protocolo não bastam.
3. Reservar uma tentativa única com commit/ref, pacote sanitizado e limite de tempo/saída previamente fixados. Não usar evaluation/caminho paralelo nem credenciais de usuário reais. Registrar receipt e hashes do candidato realmente entregue.
4. Validar contrato do retorno e handoff, registrar falha sem replay automático. Depois, revisar os artefatos do novo head e obter CI e revisão independente pelo fluxo oficial antes de atualizar PR #77.

## Próximo passo

Dot deve revisar o diff local de 16 arquivos e o receipt deste handoff, verificar se o plano/testes continuam coerentes com a main c1b89c2 e decidir como preparar um PR de reconciliação atualizado. Não fazer merge da main nem declarar qualificação de executor enquanto os requisitos acima não estiverem demonstrados.
