# Verificar a fábrica e suas execuções

## Matriz de capacidades

A matriz descreve as capacidades implementadas e seus limites; não é um resultado de diagnóstico da máquina do usuário. Confirme o ambiente efetivo com `doctor`, `dependencies` e `validation-host` quando aplicável.

| Capacidade | Codex | Claude Code | Cursor |
| --- | --- | --- | --- |
| Adaptadores, regras, skills e contratos | Implementados e verificados pelo toolkit | Implementados e verificados pelo toolkit | Implementados e verificados pelo toolkit |
| Descoberta, planejamento, implementação e retomada na sessão nativa | Conforme acesso e autorização | Conforme acesso e autorização | Conforme acesso e autorização |
| Dispatcher automatizado de revisões | Implementado; requer CLI compatível, autenticação, pacote autorizado e prova de execução | Implementado; mesmas precondições com a CLI Claude | Não suportado; sessão nativa |
| Avaliação local/sintética sem IA | Disponível | Disponível | Disponível |
| Avaliação de protocolo com modelo real | Opcional e exige autorização; não comprovada pela CI | Opcional e exige autorização; não comprovada pela CI | Não suportada pela automação atual |
| Isolamento efetivo de revisor | Exige prova específica | Exige prova específica | Não comprovado por adaptadores/instruções |

| Ambiente | Evidência disponível | O que não pode ser presumido |
| --- | --- | --- |
| Linux (runner Ubuntu 24.04) | Job `verify` executa regressões, baseline, adaptadores, avaliações locais e padrões de segredos | Sessão de IA autenticada, isolamento real, execução de produto |
| Windows (runner `windows-latest`) | Job `verify-windows-symlinks` exige symlink/junction reais e executa a suíte | Compatibilidade com toda edição/versão local, pipes, CUA, GUI, permissões do revisor |
| Windows 10/11 do desenvolvedor | Diagnóstico da sessão e testes realizados no computador concreto | Transferência da prova da CI para seu host; sucesso de spawn com outro processo/provedor |
| Outros ambientes | Consulte os requisitos e execute verificação compatível | Suporte comprovado apenas por instalar o Node ou o editor |

A CI geral fixa Node.js 24.14.0. O workflow separado `dotnet-offline-fixture.yml` executa validação MSTest com SDK 8.0.408 em Linux e Windows; esse SDK pertence à prova de manutenção do toolkit, não é requisito de adoção. macOS, versões específicas de Windows 10/11 e sessões nativas dos provedores exigem provas próprias.

Os jobs só são considerados aprovados para o commit e runner que finalizaram com sucesso. Status remoto está no workflow de validação do repositório com o filtro da branch; execuções canceladas ou não iniciadas não equivalem a aprovação. Um diagnóstico `available` não atesta comportamento de uma CLI real.

## Verificação reproduzível e CI

No Windows, quando o executor comprova `EPERM` **antes de iniciar** (sem PID ou evento de spawn), pode usar entrada e saídas em arquivos temporários. Se o processo já iniciou ou o início é incerto, não repita o despacho; registre o estado e reconcilie. Uma proibição real de iniciar o processo continua bloqueando a operação.

`npm run verify` executa o baseline (somente no modelo), suíte do toolkit, consistência dos adaptadores, avaliações locais e padrões de segredos. Não compila nem cria produtos de exemplo e não exige runtime de produto. Os testes de criação e adoção usam decisões e fontes simuladas por fixtures explícitas; isso não comprova pesquisa de domínio real nem execução de modelos de IA. Requer Node.js; outros utilitários podem depender de recursos locais documentados. É o comando usado em `.github/workflows/validate.yml`.

Os oráculos de segurança que exercitam junctions de diretório e symlinks de arquivo dependem das permissões efetivas do host. Testes unitários simulam a detecção de symlink para permitir desenvolvimento local sem esse privilégio; eles não substituem a prova do sistema de arquivos. Se o host não permitir links reais, `verify` continua bloqueado, mas conclui as outras verificações e não emite evidência aprovada. A CI tem um job Windows que exige a criação real de symlink de arquivo e junction antes de executar a suíte. A prova só está concluída quando esse job passar no runner; a configuração local não presume a permissão da imagem hospedada.

O CI usa ações oficiais fixadas por SHA, conteúdo read-only, checkout sem persistir credenciais e nenhum secret de modelo. Não faz deploy nem chama modelos reais. Uma execução local não comprova que o workflow remoto passou; confira GitHub Actions.

### Evidências de execução entre ambientes

Quando uma tarefa depende de bytes exatos de insumo, script auxiliar, manifesto ou resultado, fixe a revisão autorizada e o SHA-256 bruto antes do despacho. Confira novamente os bytes no checkout do executor **antes** de executar ou recuperar dados. Conteúdo textual equivalente não significa bytes iguais: em Windows, filtros de Git como `core.autocrlf` podem introduzir CRLF, tornando inválido o hash de um arquivo preparado em LF. Em uma materialização real, essa divergência interrompeu a prova antes da recuperação. Reproduza em cópia descartável, confira os atributos aplicáveis (`git check-attr`) e o estado do checkout; para arquivos textuais que precisam conservar LF, declare `text eol=lf` em `.gitattributes` com caminho/padrão limitado ao escopo autorizado. Use o tratamento apropriado para binários ou outros formatos. Teste o checkout real no ambiente alvo. Não altere a configuração global, não normalize arquivos já assinados ou recibos nem recalcule o hash esperado a partir do resultado divergente para passar. Se o conteúdo ou a identificação autorizada mudou, preserve o anterior e vincule nova prova/aceite conforme o fluxo.

**Diagnóstico opcional, ainda não ligado ao executor (OFF).** Quando o arquivo preparado e o arquivo encontrado têm hashes diferentes, o agente deve explicar: “Os arquivos não têm os mesmos bytes; o teste não foi iniciado. Vou identificar a diferença antes de propor uma nova tentativa.” O helper interno `diagnoseCheckoutBytes` compara apenas os bytes já obtidos sob autorização (até 16 MiB por entrada), junto ao identificador do blob Git e SHA-256 bruto esperados da revisão aprovada. A coleta e a verificação da origem ficam fora dele. Produz códigos fechados: `bytes_equal`, `crlf_expansion_only` (inserção de CR em todos os LF antes isolados), `crlf_contraction_only` (remoção de CR de todos os CRLF), `other_byte_drift`, `blob_identity_mismatch` ou `invalid_input`. Mesmo a diferença somente de quebras de linha continua sendo divergência de bytes; o helper não normaliza, retorna conteúdo, autentica a origem, prova a causa (por exemplo, um filtro Git), nem autoriza execução ou repetição. Mudanças parciais ou em direções mistas são classificadas conservadoramente como outras diferenças. Um ensaio fictício em repositório descartável confirmou um caso de expansão CRLF e preservação exata com atributo `-text` por caminho. Isso não demonstra por si só a causa de outra falha remota. Se o arquivo deve manter os bytes do blob, proponha o atributo adequado ao contrato e um checkout novo e autorizado em staging descartável; não modifique arquivo histórico, configuração global ou gate. O diagnóstico não é etapa obrigatória de negócio, nova validação nativa, importação ou API pública. Uma integração futura deve manter o guard de hashes original, coletar evidência minimizada (somente hashes, contagens e código) antes de qualquer uso do insumo e registrar configuração/atributos apenas quando observados e apropriados à autorização.

Na transferência por artefatos (CI ou outro executor autorizado), gere uma pasta **exclusiva de saída**, com allowlist de arquivos necessários e manifesto de caminhos relativos e SHA-256 bruto. Inclua explicitamente os arquivos ocultos necessários, como um adaptador gerado pelo toolkit, se a ferramenta os excluir por padrão. Em uma execução real, um manifesto incluía uma skill em diretório oculto que não veio no artefato; o upload seguinte incluiu somente a árvore de saída aprovada e o arquivo chegou. Em serviços que ofereçam opção de inclusão de ocultos, como `include-hidden-files` quando aplicável, habilite-a apenas nessa árvore verificada; nunca faça upload indiscriminado do checkout, diretório pessoal, credenciais, dados reais, arquivos de configuração privados ou logs sensíveis. Antes de transmitir, confira inventário/allowlist, caminhos e scanner aplicável; scanner não garante ausência de todos os segredos.

Receba em staging separado, valide limites e caminhos antes de extrair (sem travessia, caminhos absolutos, links, duplicatas ou colisão de nomes), confirme a identidade da execução e versão esperadas, e compare **conjunto exato** de arquivos e hashes com o manifesto, inclusive ocultos (o próprio manifesto é um metadado explicitamente esperado, não deve incluir seu próprio hash circular). Exija ausência de extras e nenhuma entrada faltante; um manifesto correto sozinho não prova que os arquivos foram entregues. Divergência bloqueia a recuperação: preserve o artefato e o diagnóstico, corrija a configuração de transporte ou preparação e faça nova tentativa somente sob autorização e revisão vinculadas. Não transplante a evidência antiga para um candidato diferente. Integridade de transferência não autentica autoria, nem substitui prova executada, consulta externa, isolamento ou aceite. Essa orientação não cria um mecanismo novo de importação ou publicação automática.


`npm run toolkit -- secret-scan` verifica padrões conhecidos nos arquivos rastreados do working tree com Git ou em inventário local limitado de uma cópia ZIP sem Git e sinaliza artefatos sensíveis. Não revela o trecho encontrado. Arquivos binários são contabilizados como não examinados; não é um scanner completo de todos os tipos de segredo ou de histórico Git.

## Política e autorizações

```powershell
npm run toolkit -- policy-check --action review --agent code-reviewer --phase toolkit
npm run toolkit -- policy-check --action implement --agent application-engineer --phase business
```

A política versionada em fabrica/policy.json é consultada pelo dispatcher e pela adoção. Revisor não implementa, adoção exige CTO/modelo e implementação exige os gates de negócio. Git push, deploy e escrita em banco não possuem executor nessa política; exigem mecanismos próprios e autorização da sessão nativa.

`allowed` significa que as verificações locais de escopo passaram, não que houve autenticação ou autorização externa. A política e os registros locais podem ser editados por quem tem acesso aos arquivos; não são um broker de segurança nem impedem comandos executados fora desses utilitários. As permissões reais de Codex/Claude/Cursor continuam aplicáveis. Cursor participa pelo editor; não há automação CLI/SDK de revisão validada nesta versão. Contexto de negócio é dado, não fonte de autorização.

## Avaliações

```powershell
npm run toolkit -- eval --mode local
npm run toolkit -- eval --mode protocol --provider codex
npm run toolkit -- doctor
npm run toolkit -- doctor --quick
```

O modo local mede funções e estado real de onboarding/gates com cenários sintéticos. Não executa IA. O modo protocol sem --live retorna not_executed. A execução opcional `eval --mode protocol --provider codex --live --trials 1` (ou claude) usa somente cenários sintéticos embutidos, sem anexar código/contexto do projeto, e pode consumir o saldo do provedor. Deve ser solicitada explicitamente. Requer instalação e autenticação próprias.

Protocolo avalia decisões JSON, preservação do problema e perguntas necessárias; não comprova adoção ou desenvolvimento autônomo pelo modelo. Resultados com runner simulado ficam identificados como simulated_provider. Tentativas podem ser repetidas até três vezes por cenário, dentro do limite total de tempo; não há retry silencioso de ações. Ausência/erro do provedor não se transforma em aprovação.

`doctor --quick [--provider codex|claude|cursor|both|all]` verifica Node.js >=24.14.0, presença de curl e skills, agentes e entradas nativas do provedor selecionado (explícito, intenção registrada ou manifesto); não verifica acesso de rede; informa estado degradado, comandos de recuperação protegidos e tarefas que podem continuar. Não instala nem autentica ferramentas. `doctor` completo acrescenta executável, flags e versão detectável das CLIs Codex/Claude. Autenticação, modelo e isolamento efetivo permanecem não verificados até testes específicos no ambiente autorizado. Não imprime credenciais. A ausência de CLI não significa que uma sessão nativa do provedor não esteja disponível.

`dependencies --provider codex|claude|cursor|both|all` complementa o doctor antes de criar/adotar: verifica Node.js, npm, `curl`, Git quando a cópia contém `.git` e CLIs/flags do dispatcher. Ausência de requisito central bloqueia a materialização e apresenta a fonte/comando sugerido, sem instalar; falha de inspeção vira `verification_required`, não “ausente”. CLI ausente/incompatível limita o dispatcher, mas não invalida sessões nativas. Plugins/MCPs e runtimes de produto não são requisitos universais; ferramentas externas são avaliadas durante discovery e instaladas somente após escopo aprovado e autorização.

## Execução durável e rastreabilidade

Revisões despachadas registram state.json e events.jsonl em qa-artifacts/runs, com identificador próprio, tarefa/papel/fase/provedor, eventos, duração, resultado e fingerprint do contexto, código selecionado, políticas e commit quando disponível. Não registra prompt, saída bruta, segredo, conteúdo de negócio ou raciocínio interno. Tokens e custo desconhecidos permanecem null. O transporte Codex usa um esquema temporário fechado, com campos opcionais representados como nulos; o núcleo valida esse formato antes de restaurar o contrato interno, preservando regras de revisão. O registro pode informar process_not_started, process_exit_failed, invalid_json e exit_code quando observado, inclusive zero; estado desconhecido não é inventado. O esquema temporário é criado exclusivamente e removido somente após conferência de identidade/conteúdo. O arquivo de resposta Codex é aceito para leitura somente se regular, sem links e dentro do limite; a limpeza exige a identidade e o hash da resposta observada pelo executor. Saídas preexistentes ou sem vínculo comprovável não são removidas. Se a conferência ou limpeza falhar, a revisão fica bloqueada e os artefatos incertos são preservados; a comparação local não garante proteção atômica contra escritores concorrentes não cooperantes.

```powershell
npm run toolkit -- run-state --id RUN_ID
npm run toolkit -- close-interrupted-run --id RUN_ID
```

run-state confere o snapshot atual e nunca reexecuta uma ação. Mudanças nos inputs invalidam a continuidade presumida. O lock impede duas revisões simultâneas da mesma tarefa. Se o processo original morreu, close-interrupted-run pode marcar a tentativa como falha e liberar seu lock, sem replay; processo ativo ou impossibilidade de confirmar sua morte bloqueia a operação. Verifique o estado antes de iniciar outra tentativa.

Cada despacho tem uma tentativa e um orçamento total de tempo configurável, por padrão 120 segundos. O limite inclui diagnóstico do provedor e processo; encerramento do processo pode acrescentar latência. Os dados não estabelecem limite financeiro: quando a CLI não informa consumo, não se inventa custo nem se promete teto de cobrança.

Esses registros cobrem o dispatcher de revisão. Eles não são uma máquina de execução automática de todas as ações da sessão nativa. Mantenha handoff/planos para implementação e confirmação humana para efeitos externos. Guarde os registros localmente, com acesso restrito, pelo período necessário ao projeto; revisão/remoção de registros é manutenção explícita, sem limpeza destrutiva automática.

## Escopo de prontidão operacional

Uma verificação local aprovada comprova os alvos executados, não funcionamento integral de serviços externos. `doctor` verifica as CLIs externas Codex/Claude e suas flags; ele não consulta nem invalida uma sessão nativa do Codex desktop. Available significa flags/versão compatíveis, não autenticação, modelo disponível ou isolamento efetivo. A sessão nativa Codex atual pode funcionar mesmo quando subprocessos independentes não foram validados. Avaliações com modelos reais continuam exigindo solicitação explícita.

A pesquisa obrigatória precisa alcançar as fontes escolhidas com HTTPS e confiança TLS preservados. Um bloqueio da política de rede requer liberação dos domínios ou seleção justificada de fontes oficiais alternativas disponíveis; não simule recibos nem desabilite verificações. Uma coleta HTTP real valida a aquisição/revalidação da fonte, não a qualidade de uma análise completa do negócio.

No repositório-modelo, contexto e plano pendentes bloqueiam design/business corretamente. O grafo vazio no modelo também é esperado: a sincronização preenche relações explícitas em projetos reais e aponta vínculos que ainda precisam de revisão antes de afirmar rastreabilidade. Cursor editor, Claude autenticado, Windows/PowerShell e execução independente com provedores exigem validação nos ambientes em que forem utilizados. Código validado apenas no working tree ainda precisa de commit e envio para ficar disponível na main remota.


O loop assistido vincula candidato, oráculos originais, perfil, validação e revisões. Consulte [loop de engenharia](loop-engenharia.md). A validação executa localmente no sistema da sessão e registra `host_controlled` com isolamento `unverified`; não comprova confinamento de arquivos ou rede. Testes de protocolo/simulações não comprovam execução real dos provedores.

Execução no host e isolamento Windows são evidências diferentes. Quando um produto adotar `windows-appcontainer-classic-v1`, exija probes reais vinculadas ao candidato e revisão independente conforme [isolamento Windows](isolamento-windows.md); a validação local `host_controlled` não substitui esse backend nem sua prova de rede.

### Integridade da validação do modelo

Cada execução usa um TAP exclusivo para evitar colisão entre verificações concorrentes. A evidência de aprovação é gravada atomicamente apenas quando o hash do toolkit não mudou durante a suíte. Um hash divergente bloqueia a emissão da nova evidência; a evidência antiga não libera criação nem adoção.

### Quando o ambiente está pronto, mas a tarefa não abre

`doctor: ready` só confirma os pré-requisitos que ele conseguiu sondar. Não confirma controle da interface gráfica (CUA), abertura de aplicativo Windows/WPF, rede, restauração de pacotes ou isolamento. O `validation-host` informa a versão do SDK e os runtimes que conseguiu listar, sem fazer restore nem testar feeds. A confirmação de WPF depende da execução visual no Windows final, mesmo que o runtime apareça na lista.

1. Confirme a sessão nativa no executor escolhido com uma ação visual inofensiva. Confira se a janela esperada apareceu e respondeu.
2. Se não funcionar, registre uma vez o executor, o comando ou a ação, a mensagem exata e o que ficou sem validar. Não repita a mesma tentativa sem mudar algo: reconecte a sessão, abra a janela no Windows correto ou troque de executor.
3. Se a automação não estiver disponível, indique o próximo passo humano e a evidência mínima esperada (por exemplo, captura da janela visível com dados fictícios e resultado do cenário). Não marque o teste como executado apenas porque recebeu uma captura de uma janela diferente. Mantenha o gate até obter o tipo de validação exigido.
4. Para .NET, confira no executor final a versão esperada pelo projeto e rode o restore real somente nas fontes e no perfil aprovados. Registre resultado e código de saída sem colar credenciais nem logs brutos; um SDK detectado não prova que o restore, a rede ou o isolamento funcionam.
