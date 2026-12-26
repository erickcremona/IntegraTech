---
name: integratech-aplicacao
description: Use when implementing an application or service using the technology and architecture approved for its product.
---

Leia project.json, SOLUTION_CONTEXT.md e docs/arquitetura/base.md. A tecnologia e a apresentação são decisões do produto, não atributos predefinidos do toolkit. Consulte a tecnologia aprovada antes de implementar. Execute precheck business antes de implementar funcionalidades.

Carregue também a skill `ponytail` para aplicar engenharia enxuta: menor solução completa e segura, respeitando requisitos, arquitetura aprovada e validações do plano. Ela complementa esta skill; não reduz escopo aprovado nem remove controles.

Se a decisão aprovada contiver interface, consulte ui-status e encaminhe o trabalho de UI a ui-engineer conforme o catálogo; preserve o backend e use a especialização registrada, sem escolher frontend por menção textual. Perfil ausente ou divergente bloqueia a implementação de interface.

Apenas se o produto exigir processamento em segundo plano, consulte a skill `integratech-worker`. Não introduza um serviço de background por padrão.

Obtenha casos de uso, regras e aceite do contexto/plano. Leia a decisão arquitetural indicada no estado e docs/inicio/arquitetura-contextual.md. Aplique o perfil aprovado:

| Perfil | Regra de implementação |
|---|---|
| simple-application | Uma aplicação ou unidade executável; organize responsabilidades conforme necessário, sem impor projetos, camadas ou mecanismo de injeção de dependências. |
| modular-monolith | Módulos com contratos públicos, implementação interna e dependências somente nos contratos declarados. Composição pelas fachadas aprovadas. |
| layered-monolith | Domínio independente, aplicação orquestra e adaptadores nas fronteiras; organização e composição seguem a arquitetura aprovada, sem nomes de pastas obrigatórios. |
| Legado sem decisão gerenciada | Preserve e analise a estrutura existente; solicite avaliação antes de propor mudança material. |

Se o produto inspecionar ou transformar contêineres multimídia ou outros formatos estruturados, valide a sintaxe e os limites reais do formato aprovado, inclusive elementos irmãos sucessivos, tamanhos desconhecidos legalmente permitidos e aninhamento. Não trate tamanho/offset sentinela como fim de todo o arquivo; avance apenas por fronteiras válidas e limitadas, sem buscar assinaturas arbitrárias dentro de payload. Rejeite truncamento, limites ilegais e falta de progresso. Se a operação promete apenas remontagem sem recodificação, preserve os pacotes/amostras e sua linha temporal conforme contrato; não atribua à fonte a duração ou timestamps sintetizados por ferramenta auxiliar. Use casos reais do runtime aprovado e negativos representativos; não imponha formato ou decoder a produtos sem esse requisito.

O nome da apresentação não escolhe camadas. Mudança de perfil segue migração aprovada e SDD, nunca a reaplicação do gerador. Não adicionar banco, autenticação, integração ou mensageria sem necessidade confirmada.

Quando uma consulta, prévia, conferência ou geração reutilizável puder materializar dados ou consumir recursos, diferencie replay da mesma chave de operação de equivalência lógica entre chaves distintas. Conforme o requisito, defina identidade pelo escopo autorizado, identidade/versão ou hash da origem, parâmetros e intenção; reutilize resultado válido com proteção contra concorrência na fronteira de persistência, sem criar cópias redundantes ao reabrir. Não deduplique resultados intencionalmente distintos nem atravesse escopos de autorização. Confira linhagem e integridade antes de reutilizar: resultado ausente, inválido ou corrompido exige tratamento explícito conforme contrato; recuse sucesso falso. Preserve originais, revisões e histórico, sem limpeza ou migração silenciosa.

Valide a fase aprovada com testes relevantes e, quando aplicável, a execução e o ciclo de vida do produto. Para mudar apresentação ou arquitetura materialmente, documente a decisão e obtenha o aceite aplicável. Não confunda compilação com validação funcional.
