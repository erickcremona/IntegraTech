# Preparar contexto pesquisado e especialista de domínio

Quando houver tratamento real ou potencial de dados pessoais, use a skill `integratech-privacidade` para orientar a consulta contextual da legislação e fontes oficiais vigentes, registrando aplicabilidade, papéis, evidências e questões abertas. Não afirme conformidade nem substitua revisão jurídica competente.

Nome e contexto iniciam a descoberta, sem criar o projeto. A fábrica pergunta somente o que falta: problema concreto, situação atual, públicos, resultados, critérios observáveis e escopo. Também investiga regras, dados, integrações, restrições e exclusões. Ausência legítima deve ser justificada; questões essenciais abertas bloqueiam. A CLI verifica estrutura e insuficiências conhecidas; o agente avalia se as respostas realmente permitem compreender o domínio.

## Pesquisa antes da criação

Use ferramentas de pesquisa da sessão para encontrar fontes primárias adequadas ao domínio: documentação oficial, normas/reguladores quando aplicáveis e entidades reconhecidas. Compare referências conflitantes, justifique autoridade, relevância e cobertura dos temas. Não envie contexto privado nas buscas. Preserve os fatos do usuário; separe achados, recomendações e hipóteses. Informação pública não define regras privadas da empresa.

### Escolher fontes que respondem à pergunta

Para afirmações sobre uma edição específica, prefira publicações primárias com versão identificável e verificável (edição oficial, release/tag com revisão imutável, commit completo ou documento oficialmente versionado). Confirme que o trecho escolhido sustenta a mesma afirmação; URL estável, data no nome, ETag ou um hash isolado não demonstram imutabilidade. Não substitua documentação sobre a versão realmente usada por outra versão sem revisar a decisão. Para legislação e normas **vigentes**, disponibilidade, preços ou riscos atuais, a edição histórica não demonstra a situação de hoje: mantenha a consulta oficial atual e, quando aplicável, a revisão jurídica competente. A versão imutável ajuda a reduzir variação acidental, mas **não dispensa** nenhuma coleta ou reconsulta prevista pela CLI.

Prepare em `.scratch/` o contexto conforme `business-context` e o levantamento conforme `domain-preparation`. O template em `fabrica/templates/domain-preparation.json` é propositalmente incompleto. O levantamento contém:

- `context_sha256`: hash normalizado exibido por `technology-check`.
- `assessment`: domínio, fluxo principal, perguntas críticas e dimensões `rules`, `data`, `integrations`, `constraints`, `out_of_scope`, cada uma com conclusão, origem e dúvidas.
- `sources`: id, URL HTTPS, título, entidade, autoridade, relevância, achados e indicação `required`.
- `synthesis`: tópicos/achados com `source_ids` e natureza `external_finding`, `recommendation` ou `hypothesis`.
- `coverage`: temas, justificativas e fontes; todas as fontes obrigatórias precisam de cobertura.
- Riscos, hipóteses e `action_plan`: fases ordenadas com dependências anteriores, objetivos, entregáveis, critérios de aceite, validações e riscos. A última fase tem id `coherence` e cobre otimização global.
- `capability_recommendations`: avaliação obrigatória e contextual de plugins, skills, agents e ferramentas. Cada categoria deve terminar em `recommend`, `evaluate`, `defer` ou `none`, com justificativa. Cada item liga a recomendação a campos do contexto, explica adequação, alternativas e riscos; opções externas para avaliar/recomendar precisam de fontes oficiais atuais com comprovantes. Capacidades internas de skill/agent são conferidas no catálogo do toolkit.

```powershell
npm run toolkit -- onboarding --name MeuProjeto --context-file .scratch/contexto.json
npm run toolkit -- technology-check --context-file .scratch/contexto.json
npm run toolkit -- research-diagnose --context-file .scratch/contexto.json --preparation-file .scratch/levantamento.json --offline
npm run toolkit -- research-collect --context-file .scratch/contexto.json --preparation-file .scratch/levantamento.json --output .scratch/pesquisa.json
npm run toolkit -- specialist-check --context-file .scratch/contexto.json --preparation-file .scratch/pesquisa.json
```

`research-collect` consulta efetivamente as URLs, sem sobrescrever o arquivo de entrada, e acrescenta comprovantes com URL final, data e SHA-256 do conteúdo recebido. Revise a síntese contra o conteúdo consultado: o download não comprova interpretação correta. Limites: 12 fontes, 2 MiB por resposta, 15 segundos por requisição e até três redirecionamentos. Requer `curl` e Node.js; DNS direto usa `node:dns` em Windows e Linux, valida todas as respostas IPv4 e fixa os IPs aprovados na conexão `curl --resolve`, mantendo o nome do domínio para SNI e validação TLS. A cada redirecionamento, URL, DNS e política de endereços são verificados novamente. A pré-checagem `dependencies` ou `adoption-preflight` informa essa limitação em `research_route` antes da coleta, sem expor valores do ambiente e sem testar DNS/TLS; ausência de proxy continua sem prova de acesso. Configuração de proxy (`HTTPS_PROXY`/`https_proxy` e `ALL_PROXY`/`all_proxy`) bloqueia a coleta: o toolkit não dispõe de adaptador que verifique a política de destinos públicos e a resolução DNS do proxy. Não há tentativa de contornar o proxy, inclusive via `NO_PROXY`. Use um executor autorizado com DNS e HTTPS direto ou obtenha uma rota de pesquisa verificável. Credenciais embutidas no proxy são rejeitadas sem expor a URL. O curl ignora sua configuração automática e a expansão de URLs. Não há fallback offline nem desativação de TLS.

Antes de acessar a internet, **confira a preparação com `research-diagnose --offline`**: verifica contexto, contrato, URLs e coerência das recomendações existentes, sem rede nem escrita. Se a coleta falhar, execute `research-diagnose` com os mesmos arquivos, sem `--offline`. O diagnóstico tenta todas as fontes selecionadas, aponta indisponíveis e as que mudaram em relação a recibos fornecidos, sem expor conteúdo, caminho ou query da resposta; não grava nem substitui comprovantes. Uma fonte acessível não significa que o levantamento foi aprovado. Corrija a fonte ou a preparação, depois faça a coleta e revalidação formais. A coleta também confere a estrutura das recomendações presentes antes de acessar as fontes.

### Recuperar pesquisa sem repetir o mesmo bloqueio

Diferencie os resultados, inclusive quando várias fontes falharem por causas diferentes:

- **Acesso:** uma origem oficial pode alternar entre acessível e indisponível. HTTP 200 e corpo não vazio comprovam resposta, não que o documento esperado foi entregue. Em experiência de adoção, um diagnóstico de transporte encontrou 200 com bytes em quatro fontes anteriormente bloqueadas, sem gerar recibos ou verificar significado. Leia o conteúdo efetivamente recebido, confira título, entidade, edição, seção e se é a publicação esperada (não página de erro, consentimento, índice ou redirecionamento genérico). Diagnóstico não é coleta.
- **Estabilidade:** em outra consulta real, recibos foram obtidos, mas a reconsulta de páginas dinâmicas mudou bytes. Não suponha que a mudança é cosmética. Compare o conteúdo atual com os achados, reveja a fonte e seus vínculos ou selecione uma publicação primária equivalente que preserve o significado e a atualidade exigidos. A identidade da edição deve ser demonstrada, não inventada.
- **Integridade de transporte:** um pacote de evidências com manifesto e hashes corretos demonstra que os bytes recuperados correspondem ao pacote; não demonstra por si só uma consulta externa, identidade do emissor, interpretação, atualidade ou aprovação.

Comece com o diagnóstico offline já descrito e, se autorizado, o diagnóstico online. Depois da correção observável, faça a coleta e revalidação formais. Não programe retries automáticos ou novas rodadas idênticas: se o bloqueio persistir, preserve os recibos e o relatório como histórico, indique quais fontes/afirmações ainda faltam e só retome quando houver mudança material (rota autorizada restabelecida, fonte oficial equivalente confirmada ou preparação corrigida). Para substituir fonte, revise autoridade, pertinência, edição, achados, cobertura e recomendações vinculadas; preserve contexto e decisões não afetados, sem misturar recibos antigos para aparentar uma coleta atual. A CLI continua verificando **todas** as fontes exigidas pelo contrato.

Se a rede estiver bloqueada, proponha um executor compatível e autorizado; não altere proxy, TLS, DNS ou permissões para forçar resposta. Não transfira contexto privado a conectores ou executores sem autorização aplicável; não aceite documento baixado manualmente, captura, manifesto, assinatura ou recibo de outra ferramenta como substituto dos comprovantes oficiais do fluxo vigente. Mostre a causa em linguagem comum, opção recomendada e o que pode avançar independentemente: descoberta e trabalho autorizado não dependente podem continuar; materialização e demais gates dependentes continuam bloqueados enquanto faltar evidência.

Falha em fonte obrigatória ou usada na síntese/cobertura bloqueia. Fonte opcional não utilizada pode ficar sem evidência. Se uma referência necessária estiver indisponível, retome após restaurar acesso ou selecione outra fonte adequada e revise o levantamento. Não preencha comprovantes manualmente nem cite memória como consulta. A CLI reconsulta as fontes ao materializar e compara URL final e SHA-256. Se o conteúdo variar, a mensagem identifica fonte e domínio; substitua-a por uma publicação oficial equivalente, revise os achados e referências da síntese/cobertura, depois execute `research-collect` novamente para gerar um novo comprovante antes de tentar a materialização. A evidência local é auditável, mas não constitui assinatura de terceiro nem prova de autoria humana.

## Criação e adoção

Inclua também na preparação, como fontes obrigatórias com cobertura e comprovantes, todas as URLs técnicas usadas pela opção selecionada. Declarar `consulted` apenas na decisão não libera criação. Prepare também a decisão tecnológica aprovada conforme [decisao-tecnologica.md](decisao-tecnologica.md). Ela deve usar o mesmo contexto consolidado. Se a pesquisa revelar lacunas essenciais, volte às perguntas antes de gerar.

```powershell
npm run toolkit -- create-project --name MeuProjeto --target DESTINO --context-file .scratch/contexto.json --preparation-file .scratch/pesquisa.json --technology-file .scratch/tecnologia.json --provider all --dry-run
npm run toolkit -- create-project --name MeuProjeto --target DESTINO --context-file .scratch/contexto.json --preparation-file .scratch/pesquisa.json --technology-file .scratch/tecnologia.json --provider all
```

Na cópia própria do usuário, `adopt-project` aceita os mesmos documentos e protege o modelo canônico e alterações locais. `--presentation` é uma conferência opcional da decisão, nunca uma dispensa de contexto, pesquisa ou aprovação. Não há parâmetro de bypass, inclusive no dry-run. Falha de acesso impede materialização.

A geração cria a skill `<slug>-especialista-dominio` no núcleo da fábrica e nos provedores selecionados, além de `references/domain-preparation.json`, `references/domain-specialist.json` e `references/capability-recommendations.md`. A adoção/criação retorna o relatório de recomendações e exige sua apresentação antes de qualquer trabalho de produto. Sugestões não instalam, conectam nem aprovam ferramentas; cada decisão segue seu aceite e autorização próprios. O estado é `workflow_status: materialized`: ainda falta a revisão global. Não há herança do especialista ou contexto de outro projeto.

## Consulta antes de cada desenho

Em projeto real, execute `specialist-status`, leia a skill indicada e seus documentos. `precheck --phase design` exige contexto estruturado, escopo definido e especialista íntegro. Para cada funcionalidade/desenho, registre `domain-consultation` com `feature_id`, os hashes atuais `context_sha256`, `preparation_sha256`, `skill_sha256`, achados relevantes e impactos no domínio.

```powershell
npm run toolkit -- specialist-status
npm run toolkit -- precheck --phase design
npm run toolkit -- consultation-record --file .scratch/consulta.json
npm run toolkit -- consultation-check --file references/domain-consultations/registro-v1.json
```

O registro não pode sobrescrever outro; use um novo id para uma nova versão do desenho. O plano `business-plan` inclui `consultation_paths`. Cada fase funcional deve ter um registro cujo `feature_id` corresponda ao id da fase. `precheck business` verifica esses vínculos e preserva os gates de plano e aprovação. Hashes comprovam consistência, não leitura ou qualidade do raciocínio. O agente deve efetivamente consultar a skill.

Qualquer mudança no contexto normalizado exige rever pesquisa, atualizar hashes/decisão e regenerar a skill antes do novo desenho. Enquanto o contexto for o mesmo, consultas de desenho usam a pesquisa persistida e íntegra, sem exigir conexão a cada leitura.

### Atualizar recomendações de capacidades em projeto adotado

Após mudança de contexto ou regeneração do especialista, verifique `capability-status` na cópia/gestão correta (para gestão vinculada, use o `--project ID` explícito conforme o fluxo de sistemas existentes). Um relatório `stale` é uma pendência real, não erro a ocultar: compare `report_context_sha256`, `current_context_sha256` e, quando presente, `integrity_matches`. Diferencie contexto atualizado, conteúdo alterado e contexto indisponível. Use o levantamento atual vinculado ao contexto; revise a cobertura das quatro categorias (plugins, skills, agents, ferramentas) e as fontes primárias exigidas.

```powershell
npm run toolkit -- capability-status --repo CAMINHO
npm run toolkit -- research-diagnose --context-file CONTEXTO_ATUAL --preparation-file LEVANTAMENTO_ATUAL --offline
npm run toolkit -- research-diagnose --context-file CONTEXTO_ATUAL --preparation-file LEVANTAMENTO_ATUAL
npm run toolkit -- capability-report --repo CAMINHO --preparation-file LEVANTAMENTO_ATUAL_COM_COMPROVANTES
npm run toolkit -- capability-status --repo CAMINHO
```

Execute o diagnóstico online e a atualização somente com acesso autorizado e insumos atuais. O diagnóstico separa estrutura, acesso e alteração de fonte; não grava comprovantes nem aprova o relatório. A atualização oficial `capability-report` reconsulta a pesquisa e valida as recomendações antes de gravar o relatório e seu vínculo no estado, preservando a versão anterior quando alterado. Não edite o hash no estado, não copie recomendações de outro contexto, não remova fontes obrigatórias nem trate um especialista pronto como prova de relatório atual. Antes de consultar, a atualização confere a estrutura das recomendações e registra a versão exata dos insumos. O comando mantém seu próprio lock exclusivo durante a reconsulta; se outra atualização já estiver em andamento, não inicia a consulta. Contexto, estado, identidade, preparação solicitada, preparação canônica armazenada (se houver), relatório anterior, histórico previsto e metadados de catálogo/skill realmente necessários são conferidos novamente antes de gravar. A preparação passada à CLI é o documento lido para a solicitação; um arquivo arbitrário já lido não é monitorado. Se algum insumo mudar, a atualização recusa a gravação obsoleta, preserva as edições e orienta a conferir o estado atual antes de tentar novamente. Não remova um lock de outro processo. As gravações individuais são atômicas; a proteção por lock coordena atualizações que o respeitam, não é uma transação entre arquivos contra qualquer editor externo simultâneo. Se ocorrer conflito após início das gravações, a reversão é condicional aos próprios bytes e identidade observada, sem sobrescrever mudanças alheias; confira o vínculo do relatório ao estado se a recuperação não for confirmada. Se não for possível confirmar uma publicação ou restaurar o relatório, preserve também a cópia histórica anterior. Uma falha de limpeza do lock/arquivo temporário é informada separadamente, mesmo se a gravação tiver ocorrido; confira o vínculo atual antes de tentar novamente. Se a consulta falhar ou mudar, siga a recuperação de pesquisa acima antes de tentar novamente. Se a falha for genérica, confira o caminho/identidade da gestão, hashes, contrato e diagnósticos atuais, permissões/lock e divergência de histórico, sem remover locks, apagar dados ou repetir a atualização sem mudança observável. Se persistir, explique o motivo comprovado ou declare que a causa ainda não foi determinada; preserve a pendência e não contorne o gate.

Em uma atualização real, a primeira execução falhou; após diagnóstico confirmar as fontes inalteradas, a atualização oficial confirmou o relatório e preservou seu histórico, sem mudar o grafo. Isso não garante que todas as execuções futuras terão rede nem substitui outras verificações: após êxito, observe `capability-status: current`, confirme os hashes e o diff esperado (relatório, vínculo no estado e histórico aplicável), e execute os prechecks pertinentes. A atualização de recomendações não autoriza instalar ou usar capacidades, não substitui renovação do especialista nem declara plano aprovado. Se a prova vier de outro ambiente, confira o fechamento do conjunto de arquivos conforme [evidências de execução entre ambientes](confiabilidade.md#evidências-de-execução-entre-ambientes).


## Projeto existente e atualização

Sem especialista, discovery/toolkit continuam disponíveis; design/business ficam bloqueados. Prepare o contexto completo no caminho indicado pelo estado, realize pesquisa atual e execute:

```powershell
npm run toolkit -- specialist-prepare --preparation-file .scratch/pesquisa.json
```

O comando reconsulta as fontes, preserva identidade e recusa sobrescrever skills/adaptadores alterados localmente. Resolve-se o conflito como manutenção explícita, sem apagar o trabalho do usuário. A operação registra backups e journal em `.scratch/adoptions/domain-*` e tenta restauração segura em caso de falha. Em interrupção abrupta, use `restore-adoption --journal .scratch/adoptions/domain-ID/journal.json` após revisar a situação. A recuperação recusa descartar edições concorrentes; resolva o conflito preservando o trabalho local antes de retomar. Não execute preparações simultâneas.

## Otimização final do projeto inteiro

Consulte o especialista e revise estrutura, código, testes, dependências, configuração, documentação, skills e coerência com contexto/decisões aprovados. Corrija referências antigas e contradições, simplifique componentes sem justificativa e execute as validações. Não faça refatorações artificiais, não invente ganhos de desempenho e preserve arquivos locais. Mudanças funcionais e operações destrutivas mantêm seus gates de aprovação.

Prepare um relatório `domain-coherence` em `.scratch/`, com hashes do especialista e `snapshot_sha256`, avaliações das oito áreas (`structure`, `code`, `tests`, `dependencies`, `configuration`, `documentation`, `skills`, `context`), ajustes com caminho/justificativa e pendências com `blocking`. Use os contratos como referência; nenhuma pendência bloqueadora ou avaliação reprovada libera conclusão.

```powershell
npm run toolkit -- coherence-snapshot
npm run toolkit -- coherence-run
npm run toolkit -- coherence-check --report-file .scratch/coerencia.json
npm run toolkit -- coherence-status
```

`coherence-run` executa as verificações do toolkit (`npm test` e `npm run check`) e registra códigos de saída e hashes das saídas em `references/domain-validation.json`. A validação específica da tecnologia escolhida deve seguir o plano aprovado e suas evidências; a coerência do toolkit não presume ferramentas de produto. Em caso de falha, rode o comando informado individualmente para diagnóstico. `coherence-check` exige relatório atual e comandos aprovados sobre o mesmo inventário e só então registra `workflow_status: completed`. Uma alteração em arquivo ou adição de arquivo invalida a avaliação anterior. Não depender apenas do campo de estado; use `coherence-status` para conferir a conclusão atual.

O inventário inclui arquivos do projeto e adaptadores; exclui Git, `.scratch`, dependências instaladas, caches/builds, evidências geradas, credenciais e os próprios relatórios de validação/coerência. Links simbólicos e inventários acima de 128 MiB/10 mil arquivos bloqueiam. A leitura dos arquivos pode revelar novos ajustes necessários: materialização física não significa fluxo concluído. Se uma etapa falhar, mantenha o projeto e retome da pendência, sem readotar nem sobrescrever alterações locais.

### Pesquisa de tecnologia separada quando necessário

Preserve a preparação do especialista e as consultas já válidas do mesmo contexto. Se a seleção de tecnologia/interface precisar de documentação adicional, use o fluxo de [pesquisa técnica suplementar](decisao-tecnologica.md#pesquisa-técnica-suplementar-sem-perder-a-pesquisa-de-negócio). O limite de 12 fontes de domínio não precisa ser disputado com as fontes técnicas, que têm limite independente de 12 e comprovação própria. A inclusão somente técnica não exige regenerar o especialista nem repetir consultas funcionais válidas; quando o contexto de negócio ou pesquisa de domínio mudar, todos os gates de domínio existentes continuam aplicáveis. A criação/adoção mantém a revalidação do domínio existente. Não copie recibos de um contexto ou decisão para outro.

### Identificar recomendações históricas de um projeto anexado

Se o levantamento antigo menciona skills do próprio projeto (por exemplo, com
o nome original do produto), não tente renomear o levantamento ou alterar seus
recibos para fazê-lo passar no catálogo atual. O agente pode usar um diagnóstico
local do projeto anexado, em uma gestão separada, antes de recomendar a forma de
reconciliar o histórico:

```bash
npm run toolkit -- historical-catalog-diagnose --repo CAMINHO_DO_TOOLKIT --project ID_ANEXADO --preparation-file references/historical-preparation.json
```

O arquivo indicado é relativo à gestão do projeto anexado (arquivo direto `references/historical-IDENTIFICADOR.json`, sem subpastas); preserve o original e o contexto exato. A operação
exige o vínculo explícito da gestão e a identidade de um projeto anteriormente
adotado. Não muda a gestão, o fonte, o catálogo, a preparação, os recibos nem
consulta a internet. Ela compara somente metadados e hashes de arquivos
delimitados, sob a premissa de um armazenamento local estável. Não executa
skills ou código do fonte e não autentica a origem de um catálogo/registro local, nem é uma prova de isolamento de sistema de arquivos
contra um adversário concorrente com controle do host.

O resultado diferencia rótulos históricos vinculados a IDs de papéis, rótulos
canônicos e capacidades sem equivalência comprovada, incluindo skills
contextuais geradas. Mesmo se o nome, papel ou bytes coincidirem, o resultado
não concede competência ou autorização atuais. Em particular, uma skill
contextual do projeto não se torna canônica só por existir. Recomendações externas
ou locais de outro escopo não são avaliadas por esse diagnóstico. Quando houver
divergências, explique ao usuário que é necessário reconciliar a procedência,
a tecnologia e as aprovações sem modificar o histórico. O diagnóstico é
consultivo; não substitui preparação ou revalidação de pesquisa,
`capability-report`, autorização humana, testes ou gates de entrega.

## Conferência local de uma seleção atual (gestão anexada)

A partir da instalação do toolkit, indique a gestão anexada e o arquivo de preparação relativo a ela:

```bash
npm run toolkit -- current-capability-check --project ID --preparation-file references/current-preparation.json
```

O diagnóstico confere localmente a gestão, vínculo, contexto, preparação e capacidades canônicas da instalação, sem ler arquivos do fonte, consultar a rede, alterar registros ou aprovar ações. A opção `--repo`, quando utilizada, precisa apontar exatamente para a instalação que executa o comando, não para o fonte nem outra gestão. Use `references/domain-preparation.json` ou um arquivo `references/current-*.json` da gestão selecionada. Um nome atual **não comprova** origem ou atualidade da preparação; preserve arquivos históricos sem renomeá-los para forçar uma aprovação.

- `structural_match`: os registros observados correspondem estruturalmente ao catálogo e à baseline locais.
- `needs_review`: recomendações não avaliadas por este diagnóstico, ou adiadas, permanecem pendentes.
- `blocked`: incoerência, alteração concorrente detectada ou leitura não permitida; preserve os arquivos e confira a seleção.

Nenhum resultado autoriza pesquisa, execução, instalação ou aprovação. Recibos e fontes externas não são autenticados por esta conferência. O catálogo, manifesto e baseline locais podem ser alterados coerentemente; os hashes observados não autenticam o Git ou a identidade do aprovador. A preparação atual v1 vincula-se ao contexto, não à identidade de quem a produziu: documentos copiados entre contextos semanticamente idênticos podem corresponder estruturalmente, sem provar origem ou atualidade. Verificações de leitura e reobservação não são uma transação, proteção anti-replay ou garantia contra escritores externos que alterem e restaurem insumos simultaneamente. O estado é observado somente nesta execução; este comando não modifica consumidores nem gates.


## Escolher a gestão antes da coleta oficial

O agente explica ao usuário, **antes de coletar fontes ou preparar o especialista**, onde ficarão os registros e as evidências para poder continuar depois.

- **Gestão privada persistente (recomendada):** para pesquisa oficial, especialista, consultas, relatórios e histórico. Confirme acesso durável e autorizado ao mesmo toolkit, gestão e fonte, custódia, caminhos, permissões/ACLs e exclusividade. Mantenha backups originais restritos e retenção apropriada, nunca em artefatos de CI públicos. Não publique gestão, manifestos privados, recibos ou credenciais.
- **Host descartável:** estudos auxiliares com fontes e perguntas estritamente públicas. Não transfira gestão, contexto privado, dados pessoais, credenciais ou recibos. Estudo prospectivo não equivale à coleta/revalidação oficial, mesmo quando as fontes são públicas.

Se houver pausa planejada, preserve a gestão e registros originais. Na retomada, confira a mesma instalação, vínculo de fonte, contexto, preparação, catálogo e versão de toolkit. Um checkout do fonte não materializa a gestão. Se ela foi perdida ou deliberadamente apagada na limpeza de um host temporário, `attach-project` cria outro vínculo/identidade local quando o ID não existe; `restore-adoption` recupera journals previstos, não recria a gestão anexada apagada. Não confunda isso com falha de hash, nem prometa recuperação. Se houver snapshot original, revise custódia, integridade, permissão e procedimento de recuperação separadamente. Não restaure automaticamente, não refaça vínculo para forçar continuidade, não edite companions ou hashes, nem use modo independente como desvio.

### Auxiliar consultivo de continuidade

O agente pode usar o helper read-only `scripts/lib/research-continuity-preflight.mjs` da própria instalação (não é comando novo da CLI nem gate). O responsável confirma previamente custódia privada, acesso, permanência do host, caminhos e exclusividade; se incertos, não inspecione a gestão. Essas são avaliações humanas reais, não verificações de ACL efetuadas pelo helper. `captureResearchContinuity(input)` observa seleção estrutural atual e devolve uma observação para custódia privada. `researchContinuityPreflight({...input, previous: observacaoAnterior})` compara essa observação anterior preservada, não recriada retrospectivamente. Exemplo conceitual para o agente:

```javascript
// preencha os valores de revisão somente após as verificações humanas reais
const input = {
  repo: caminhoDaInstalacao, project: idRegistrado,
  preparationFile: 'references/current-input.json', stage: 'prepared',
  host: {kind:'persistent', custody:'private_reviewed', access:'reviewed',
         exclusivity:'reviewed', continuity:'reviewed', data_scope:'public_only'}
};
const antes = captureResearchContinuity(input); // observation sob custódia privada
// Após pausa, nova conferência humana do host:
const resultado = researchContinuityPreflight({...input, previous: antes.observation});
```

Use `stage:'prepared'` somente em preparação sem recibos ou companion; para coleção existente, `stage:'collected'` e o arquivo com seu vínculo oficial. O helper usa o checker oficial do par, sem recolher/revalidar rede. Recibo ou companion órfão não vira rascunho por renomeação. Para escopo privado autorizado exclusivamente local, exija avaliação explícita `private_local_reviewed`; `private_or_unknown` permanece incerto. O host descartável com escopo público não abre a gestão.

| Estado | Significado e orientação |
| --- | --- |
| `same_management_ready` | A observação privada anterior e a seleção local atual coincidem estruturalmente, incluindo vínculo, contexto, preparação, catálogo, baseline, conjunto de leitura e identidades locais de diretórios. Não autoriza nenhuma ação; revise pendências e siga as etapas oficiais. |
| `consultative_only` | Host descartável e escopo público; apenas estudo prospectivo, sem recibos oficiais. |
| `continuity_unverified` | Falta observação anterior ou revisão real de custódia, acesso, exclusividade, continuidade; há divergência ou incerteza. Preservar registros e revisar seleção. |
| `recovery_requires_review` | Seleção indisponível e existência de snapshot original informada pelo responsável. Não comprova integridade: conferir custódia e eventual recuperação separadamente, sem restaurar pelo helper. |

Não grava estado, não abre backups, não cria vínculos, não consulta rede, não registra consultas, não executa comandos, não modifica autorização, ACL, gates ou materialização. A correspondência é estrutural local, não autenticação do host, vínculo, backup, origem ou operador. Identidades de diretório não são prova criptográfica; conteúdo do código fonte não é inventariado. Use armazenamento estável, exclusivo e confiável: não é sandbox nem proteção anti-replay ou contra alterações concorrentes adversariais. A revalidação oficial de rede e gates de especialista, relatório, consulta, plano e aprovação mantêm-se obrigatórios. Mudança de contexto/seleção requer revisão oficial, sem reutilizar a observação antiga para liberar o fluxo.

## Continuar a pesquisa atual pelo fluxo oficial (gestão anexada)

Antes da coleta, escolha a [forma de continuidade](#escolher-a-gestão-antes-da-coleta-oficial). Se ocorreu uma mudança de catálogo, de contexto ou de pesquisa, mantenha os
registros anteriores. Na instalação que administra o projeto, o toolkit
confere a seleção atual antes de consultar fontes e impede que uma preparação
histórica vire uma aprovação nova por renomeação. O agente conduz os passos
abaixo; o usuário não precisa digitar comandos.

1. Crie uma nova preparação em `references/current-INPUT.json`, na gestão,
   usando os nomes canônicos atuais e o contexto já confirmado.
2. Execute o diagnóstico (sem rede com `--offline`). Para consultar as fontes
   reais, obtenha a autorização aplicável e gere uma saída nova.
3. Revalide as consultas, materialize o especialista e atualize o relatório
   utilizando exatamente a mesma preparação coletada.
4. Registre novas consultas de cada funcionalidade, com novos identificadores
   quando já há registros históricos. Confira novamente os gates do plano.
   O agente deve explicar decisões pendentes e solicitar aprovação humana
   quando exigida, antes de executar o trabalho.

```bash
npm run toolkit -- research-diagnose --project ID --preparation-file references/current-INPUT.json --offline
# Somente após a autorização de consulta aplicável:
npm run toolkit -- research-collect --project ID --preparation-file references/current-INPUT.json --output references/current-COLLECTED.json
npm run toolkit -- specialist-check --project ID --preparation-file references/current-COLLECTED.json
npm run toolkit -- specialist-prepare --project ID --preparation-file references/current-COLLECTED.json
npm run toolkit -- capability-report --project ID --preparation-file references/current-COLLECTED.json
```

As saídas acompanham arquivos locais `.capability-binding.json`, vinculados
à gestão instalada, contexto, preparação, catálogo e skills atuais. Uma
coleta explícita nova tem uma identidade local distinta, inclusive quando
os bytes de conteúdo coincidirem. Os vínculos não autenticam quem fez a
coleta, não provam proteção anti-replay e não autorizam instalação, serviço
externo, execução de negócio ou aprovação. Itens externos ou adiados continuam
pendentes de avaliação/decisão humana; o estado estrutural `ready` do check
não é validação do uso desses itens.

Um relatório de outra seleção não pode liberar o desenho anexado. A troca
do especialista bloqueia consultas anteriormente registradas para outro
vínculo, sem apagar nem reescrever as consultas. Para retomar, colete novamente
com nomes novos e registre a consulta adequada à fase. Sem relatório atual,
o desenho anexado permanece bloqueado. Se uma gravação concorrente ou
interrupção for detectada, preserve os arquivos e use a orientação de
recuperação; não apague vínculos para forçar a continuidade. Estes controles
locais não constituem uma transação contra escritores externos adversariais.

Este fluxo trata da pesquisa de domínio e do especialista/consultas/relatório
da gestão anexada. Comandos genéricos de pesquisa técnica complementar
continuam sujeitos às próprias evidências e gates, não produzem por si só
um vínculo atual anexado nem liberam atividade de produto. Projetos
independentes mantêm seus comandos e contratos anteriores.
