# Demonstração: Atendimento

Veja como o IntegraTech organiza uma pequena entrega, do problema à retomada. Este é um exemplo fictício, não uma stack sugerida para outros produtos. Não instale dependências, cadastre chaves ou envie dados. Use Node.js 22+ e mantenha o modelo oficial sem adoção.

## Experimente agora

Na raiz do repositório:

```sh
node --test docs/exemplos/atendimento/atendimento.test.mjs
```

Resultado esperado: dois testes aprovados, sem conexão externa, credenciais ou IA. O arquivo [atendimento.mjs](atendimento.mjs) contém a implementação didática e [atendimento.test.mjs](atendimento.test.mjs) os critérios executáveis. Os registros ficam em memória: não há interface, banco, armazenamento permanente nem dados de usuários.

## Da ideia à entrega

Este roteiro documenta decisões **exemplificativas**, não aceites do usuário. O ensaio SDD abaixo usa aceites e recibos sintéticos em diretórios temporários exclusivos de teste.

| Momento | Exemplo de Atendimento | Evidência ou saída esperada |
|---|---|---|
| Contexto | Atendentes perdem solicitações sem responsável. O resultado desejado é acompanhar cada solicitação. | Contexto registra problema, regras, restrições e escopo. |
| Decisão | Para demonstrar o recorte, usar JavaScript em memória e testes nativos Node, sem servidor ou dependências. Não é uma recomendação tecnológica para um atendimento real. | Escolha justificada pelo objetivo limitado do exemplo; em um produto real, pesquisar a tecnologia e solicitar aprovação humana. |
| Plano SDD, cenário 1 | Registrar solicitação com assunto e responsável obrigatórios. | Teste de registro: recebe assunto e responsável, rejeita valores vazios e gera identificador único. |
| Plano SDD, cenário 2 | Listar solicitações existentes, na ordem de registro, sem alterar o histórico. | Teste de consulta: lista completa, ordenada e sem alteração indireta; os dois cenários compartilham uma tarefa no ensaio integrado. |
| Execução e validação | Implementar os dois cenários da tarefa; validar cenário e congelar candidato/testes. | Testes da implementação didática realmente executados; o ensaio SDD mostra os estados, bloqueios e vínculos. |
| Retomada | Confirmar o próximo passo por meio de plano e checkpoint, sem repetir fase concluída. | O ensaio integrado confirma a retomada e a preservação do checkpoint sem repetir a tarefa. |

## Percorra o exemplo completo com o motor SDD, sem chamar um modelo

A partir da raiz, execute:

```sh
node --test docs/exemplos/atendimento/atendimento.test.mjs docs/exemplos/atendimento/fluxo-sdd.test.mjs
```

Resultado esperado: três testes aprovados, sem chamadas a IA. O ensaio [fluxo-sdd.test.mjs](fluxo-sdd.test.mjs) usa o **mesmo código e testes acima**, em um projeto temporário que não adota o modelo. Para manter a execução curta, agrupa os dois cenários em uma fase e tarefa SDD. A preparação, o levantamento, o aceite e o dispatcher de revisões são fixtures sintéticos deliberados. O ensaio:

1. Monta o contexto, a especificação, o desenho técnico, o plano e o recibo sintético de aceite vinculados por hash.
2. Executa o plano em dry-run e materializa suas tarefas pelo motor real.
3. Congela os testes originais, inicia a tarefa e materializa o candidato com a implementação didática.
4. Executa os dois testes pelo validador real do toolkit, com o perfil Node. A execução é `host_controlled`, com isolamento `unverified`; não representa confinamento do sistema operacional.
5. Injeta pareceres explicitamente sintéticos de código e segurança, sem provedor de IA.
6. Registra o checkpoint **do ensaio sintético**, retoma pelo motor real e confirma que o plano e o checkpoint não são regravados nem a revisão repetida.

O diretório temporário é removido ao final. Esses aceites e pareceres não têm valor para outros projetos ou para uma entrega de produção. Um host com subprocessos indisponíveis pode bloquear o teste; não o trate como aprovação.

## Veja também dependências e troca de plano em duas fases

A partir da raiz, execute a suíte existente do IntegraTech:

```sh
node --test tools/IntegraTech.IA.Toolkit/tests/sdd-workflow.test.mjs
```

A suíte usa outro recorte sintético de Atendimento e executa os mecanismos reais do toolkit: contexto, preparação/especialista, especificação, plano, aceite vinculado por hash, ação SDD, tarefas, candidato, validação/revisões, checkpoints e retomada. Ela cria e remove cópias temporárias; não altera o estado de um projeto real. Abra [sdd-workflow.test.mjs](../../../tools/IntegraTech.IA.Toolkit/tests/sdd-workflow.test.mjs) para seguir o caso `SDD resumes the original workspace after preparing a separate plan, but rejects mixed inventories`, que:

1. Materializa o plano A e inicia a tarefa de registro.
2. Registra candidato, validação e revisões por meio de respostas simuladas; gera checkpoint no ensaio.
3. Prepara o plano B em uma cópia separada, sem alterar o histórico do plano A.
4. Retoma A, verifica que a tarefa de listagem está pronta e que concluir novamente o registro não reexecuta o ciclo.
5. Rejeita a mistura de inventários e uma alteração de teste sem a revisão correspondente.

Os demais casos percorrem dependências, conclusão das duas fases e rejeição de evidências incompatíveis. O relatório esperado do Node tem zero falhas.

**O que foi testado:** operações da implementação didática; execução desses mesmos testes pelo validador real e seu vínculo ao checkpoint no ensaio integrado; transições, contratos, digests e bloqueios reais do motor SDD na suíte existente, que usa seu próprio código mínimo de fixture. No ensaio integrado, a validação Node é real; a pesquisa, os aceites e pareceres são sintéticos. Na suíte existente, as observações de I/O de validação e revisão também são simuladas. Portanto não há prova de revisão independente por IA, confinamento real, nem aceite do produto. Não copie esses registros para um projeto efetivo e não promova o exemplo a produção.

## Como iniciar um projeto próprio

Crie sua própria cópia do IntegraTech. Abra-a no provedor de IA e descreva o problema em linguagem natural. Acompanhe a [entrada guiada](../../inicio/primeiro-projeto.md). Para usar o SDD em um produto efetivo, consulte [o guia do SDD](../../inicio/sdd.md) e obtenha os aceites, pesquisas e evidências reais exigidos pelo contexto; a aplicação em memória e os registros sintéticos deste exemplo não liberam implementação de negócio.
