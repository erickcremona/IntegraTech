# Transição explícita de épocas de oráculos funcionais (proposta OFF)

Este diagnóstico opcional ajuda a preparar uma revisão quando uma expectativa
de **versão histórica** já não representa o contrato atual. Não altera o
produto, não dispensa testes, não executa nada e não habilita uma transição.
O toolkit mantém o comportamento legado: a transição automática arquitetural
continua rejeitada e o validador executa todos os originais congelados.

## O caminho seguro

1. Preserve o código e os testes exatos de cada época, inclusive falhas,
   versões, recibos e limites observados. Recupere o writer/checkpoints
   autênticos, ou peça replanejamento com histórico; não invente um recibo.
2. Separe requisitos positivos (funcionalidade prometida ao usuário),
   invariantes (segurança, integridade etc.) e contratos específicos de
   versão. Só contratos específicos de versão podem ser propostos como
   histórico+sucessor. Neste inspetor conservador, uma prova positiva ou
   invariante deve continuar exatamente no mesmo teste/caso atual. Uma
   mudança de escopo exige nova decisão formal, não renomear uma expectativa.
3. Construa o teste sucessor em **novo arquivo**, mantendo o original em
   ambos inventários, e vincule exatamente os mesmos IDs de asserção.
   Execute o teste histórico na época correspondente e o sucessor no
   candidato correto. Não considere teste somente simulado equivalente
   a teste nativo ou observação do usuário: a revisão deve considerar o
   ambiente, cada asserção e os resultados reais.
4. Submeta uma proposta por escopo/época à revisão de arquitetura, QA,
   responsável humano e demais papéis aplicáveis. A ferramenta não certifica
   identidade, independência, semântica da asserção ou autoria da aprovação.
   A referência de aprovação vinculada não concede autorização.
5. Somente após futura adoção **explicitamente aprovada de um protocolo
   completo**, seria possível um writer/validador qualificado registrar
   ambas as provas, e impedir reutilização/replay. Nesta proposta OFF, ele
   não existe: mantenha os originais congelados no gate vigente. Não filtre
   os testes, mude hash de oráculo, manipule ownership ou crie flags de skip.

## Contrato de entrada fechado e diagnóstico

O módulo independente
`tools/IntegraTech.IA.Toolkit/scripts/lib/functional-oracle-epoch-off.mjs`
exporta `inspectFunctionalOracleEpoch(packetBytes, supplied)` apenas para
ensaios. Não é comando de CLI e não é chamado por outros módulos do toolkit.
Recebe bytes JSON canônicos UTF-8, sem whitespace ou chaves duplicadas,
chaves de objetos ordenadas em ordem de código numérico, arrays em ordem
declarada, números inteiros seguros. SHA-256 dos bytes UTF-8. Campo desconhecido,
entrada ausente ou inválida bloqueia. Não acessa disco/rede, não lê caminhos
arbitrários, não executa testes nem altera os mapas/estado que recebe.

- `packet.core`: schemaVersion 1, ID de transição único, escopo (identidade
  do repositório e projeto, hash de plano e arquitetura novos), duas épocas
  com IDs, hashes independentes de baseline, plano e arquitetura, hashes do
  catálogo de requisitos e lista original, e exatamente todas as linhas
  (ID, teste arquivo/hash/caso/requisitos/asserções, disposição,
  evidência histórica e teste+evidência sucessora atual).
- Disposições fechadas: `retain_current` (mesmo arquivo, bytes e caso),
  `historical_successor` (somente version_bound; novo arquivo; asserções
  identificadas iguais). Cada original é preservado no inventário antigo
  e novo. Um requisito positive_product ou invariant impede a segunda
  disposição mesmo se misturado a version_bound. Não existe `skip`.
- `packet.references`: papéis e SHA de referências de aprovação/revisão;
  cada documento referência canônico vincula exato digest do core, escopo,
  dois baselines, papel, ator e declaração de reconhecimento. Não é
  assinatura nem prova de autoridade.
- `supplied`: valores informados pelo chamador, sem confiança conferida
  pelo inspetor. Para ter utilidade numa revisão externa, precisam vir de
  fonte independente da proposta, **não** do próprio pacote: escopo, transição/épocas esperadas com hashes
  exatos, catálogo de requisitos, manifesto dos originais por caso,
  papéis exigidos, identidade do implementador, histórico de IDs/digests
  já utilizados, mapas de bytes dos dois inventários, evidências, logs e
  referências. O inspetor não verifica essa procedência: o chamador pode
  fabricar coerentemente pacote, hashes esperados, evidências e histórico.
  Cada baseline é recomputado como SHA da lista canônica
  ordenada `[{path,sha256,bytes}]` de todos os arquivos fornecidos e
  comparado também ao hash esperado previamente vinculado. O inventário
  é de bytes, não certificação de modo/links, workspace ou executabilidade.
- Evidência canônica por cada caso contém ID, escopo/época/baseline/hash de
  época, caminho/hash/ID de caso/IDs de asserção, runId, status
  `reported_pass`, contagem positiva e SHA dos bytes de relatório
  efetivamente fornecidos. Sem bytes, registro incompleto, cruzado ou
  reaproveitado não passa nem nesta inspeção. O inspetor não analisa
  TAP/JUnit, leitor de PDF, sandbox, runtime, pacote instalado ou autoridade
  do executor: **reported_pass não é prova de execução verificada**.
- Referências devem incluir owner, architecture e qa, e outras funções
  quando exigidas independentemente. Cada ator distinto do implementador
  e dos demais, com digest exato. IDs não autenticam pessoas/agentes.
- Limites: pacote256KiB, máximo1024 linhas/requisitos, 2048 arquivos por
  baseline e 2MiB por arquivo/32MiB por mapa (falha fechada, sem truncar);
  nomes de caminho relativos ASCII simples, sem traversal/colisão de
  caixa. É um perfil conservador de inspeção, não exigência de linguagem,
  framework, sistema operacional ou plataforma do produto.

A única resposta positiva é `consistent_unverified`; negativa
`blocked` com razão fechada. Todas retornam `mode:off`,
`executionAuthorized:false`, `gateSatisfied:false`,
`reviewAuthorityVerified:false`, `observedExecutionVerified:false`.
Mesmo uma fabricação internamente coerente pode retornar
`consistent_unverified`: esse nome **não** significa revisão, aceite,
execução ou autenticação. Replay consultado só do histórico fornecido; não há consumo/ledger,
transação, reserva nem proteção contra outra chamada concorrente.
Falhas não aparecem como aprovação; nenhuma mudança de estado ocorre.

Para ativação futura seriam necessários protocolo fechado de origem e
verificação independente de autoridade, identidade de executor e logs,
aprovação humana/pareceres efetivos, registro durável de histórico/lease
com atomicidade, inventário completo incluindo propriedades físicas,
vínculo com SDD/grafo, equivalência por asserção examinada por especialistas
e validação dos dois conjuntos sem alterar o fluxo legado. A evolução
deverá ser revisada e testada separadamente antes de qualquer integração.
