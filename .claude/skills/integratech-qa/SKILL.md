---
name: integratech-qa
description: Valida os casos de uso e a tecnologia escolhidos com evidência por critério de aceite.
---

Leia project.json, as decisões de tecnologia e arquitetura e o plano aprovado. Identifique o perfil de validação disponível e compatível com os critérios do produto. Execute a suíte do toolkit quando alterá-lo; para o produto, execute os testes, verificações de arquitetura, build, fluxos de interface e ciclo de vida que forem aplicáveis. Não imponha um runtime ou apresentação. Separe testes locais, simulados, execução real e evidências de isolamento; se faltar ferramenta ou perfil, registre o bloqueio concreto.

Após existir escopo, derive cenários do problema, regras e aceite confirmados; use ambientes e dados sintéticos autorizados. Não acesse sistemas reais por inferência. Registre resultado, evidência, falha e pendência por caso. Não herde aprovação de rodadas anteriores. Se houver interface aprovada, use os critérios de acessibilidade e experiência aplicáveis à plataforma.

## Portabilidade e provas por superfície

- Quando o produto mantém mais de um frontend, inclua no plano a matriz de jornadas por superfície, versão do código/artefato, executor, dados, build/interface instalada e interoperabilidade. Reutilize os testes de domínio sem declarar a UI adicional validada por eles. Se o contrato atual não representa múltiplos perfis ativos, registre candidato e limites; preserve a seleção e os gates vigentes. Valide troca de frontend, conflitos de gravação e reabertura sem duplicação.
- Antes de rodar no Windows, confira limpeza de fixtures: feche servidor, conexões SQLite/arquivos, browser e processos filhos antes de remover a pasta. Use um único teardown com try/finally ou mecanismo comprovado que preserve ordem e libere recursos mesmo após falha. Linux pode tolerar exclusão de arquivos abertos que o Windows recusa. Teste o ciclo de vida real e relate falhas de harness separadamente; nunca enfraqueça ACL, sandbox ou proteções para acelerar os testes.
- Separe jobs de lógica e UI quando a preparação nativa exigir tempo. Use shards complementares (liste a cobertura esperada e compare resultados), timeout delimitado por teste/job e estados explícitos do que não executou; nenhum shard cancelado vale como aprovação.
- Navegação deliberadamente negada pode deixar automação esperando um commit inexistente. Prove o comportamento pelo runtime e por uma origem sentinela local sem requisições, incluindo URL/conteúdo e janelas efetivos; distinga falha do produto de espera do driver. Se o harness interagir com download/print ou selecionar o destino programaticamente, diga qual efeito real foi observado e qual diálogo físico não foi exercitado. Use apenas fixtures autorizadas e não substitua o executor isolado formal por CI/diagnóstico local.

- Android: não confundir a presença do runner ou JDK com SDK/adb/emulador disponíveis. Preparar ferramentas oficiais e versões por contexto, executar prova de APK instalado com massa sintética, distinguir teste via WebView de controles nativos como seletor de documentos, registrar assinatura/ABI, reabertura real e os limites de emulador/dispositivo físico. O APK de QA depurável não é o APK de usuário; testar a abertura deste separadamente.
