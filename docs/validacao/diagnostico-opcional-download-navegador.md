# Diagnóstico opcional de download no navegador

Quando um teste ponta a ponta falha ao salvar um arquivo, não presuma que o
produto está errado ou que o ambiente está correto. Para distinguir as
observações, a equipe de QA pode executar dois downloads sintéticos em
loopback: um Blob e um anexo HTTP. São textos fictícios, com tamanho e SHA-256
esperados, sem arquivos do usuário ou requisições externas.

Use apenas em aplicações cujo plano prevê download em navegador. Não instala
bibliotecas, não habilita gates de UI, não altera permissões ou sandbox e não
torna Playwright uma dependência da fábrica. O adaptador opcional
`scripts/lib/playwright-download-canary.mjs` aceita um contexto Playwright já
configurado pelo executor. Outros executores podem implementar os controles
usando o contrato fechado de `browser-download-diagnostic.mjs`.

## Como registrar

1. Antes da execução, crie um ID aleatório específico desta execução,
   registre SHA-256 do executável observado, nome/versão do controlador e
   hashes canônicos das configurações efetivamente aplicadas à inicialização
   e ao contexto. Não inclua caminhos, nomes de máquina, tokens ou parâmetros
   privados no relatório. Mantenha sandbox ativa. O hash da configuração
   declarada não substitui a observação de que ela realmente foi aplicada.
2. Use o mesmo processo/contexto do teste do produto, preferencialmente logo
   antes e depois da operação, com o mesmo diretório privado de download e
   permissões. O adaptador cria e fecha uma página independente em origem
   loopback. Não entregue contexto ou implementações provenientes de código
   não confiável ao adaptador.
3. Compare os bytes reais de ambos os arquivos com os canários. O resultado
   nunca publica caminhos ou mensagens brutas de exceção. Um arquivo acima de
   4 KiB não recebe digest de um prefixo como se fosse o arquivo completo.
4. Registre a classificação junto do resultado original da aplicação.
   A fábrica não reclassifica aprovação, não repete automaticamente e não
   dispensa validação. Se a associação entre executor e configuração não for
   demonstrada, os resultados são incomparáveis.

| Classificação | O que permite afirmar |
| --- | --- |
| `independent_download_failure_observed` | Cancelamento ou divergência dos bytes reproduzido fora da aplicação na configuração declarada. Não estabelece a causa. |
| `application_failure_not_reproduced_by_canary` | Os canários passaram, mas a falha original permanece. Investigar fluxo da aplicação e condições específicas. |
| `canary_bytes_verified_only` | Os dois downloads sintéticos foram verificados. Não aprova a aplicação. |
| `canary_inconclusive` | O adaptador não suporta o fluxo, expirou ou falhou sem evidência conclusiva. |
| `incomparable_binding` | Configuração ou execução diferente. Não correlacionar resultados. |

Todos os resultados têm autoridade e efeito de gate nulos. O estado da
aplicação continua exatamente como registrado. O esquema é fechado, limitado,
sem prova criptográfica de autenticidade do executor; deve ser submetido a
revisão dos resultados observados. O adaptador usa somente loopback, duas
respostas fictícias limitadas, prazos explícitos e limpeza da página/servidor.
Nenhum controle autoriza desativar proteções, contornar bloqueios do ambiente
ou manipular arquivos/segredos do professor.

## Prova de propriedade e encerramento (adaptador v2)

O chamador fornece também o diretório privado e exclusivo de downloads usado
na inicialização do navegador. Deve existir, ter caminho canônico, pertencer
à identidade executora e não permitir acesso a terceiros. O adaptador atual
comprova essa fronteira de arquivos em plataformas POSIX com abertura sem
seguir links e leitura não bloqueante; em outras plataformas retorna
`unsupported`, sem iniciar nova página. Essa limitação não dispensa o teste
da aplicação. A execução Windows requer adaptador capaz de comprovar ACL e
identidade no ambiente indicado, sem relaxar proteções.

A leitura exige arquivo regular novo, direto nesse diretório, sem link
simbólico ou físico adicional, tamanho máximo de 4 KiB, mesma identidade,
tamanho e tempos antes/depois. Nunca leia arquivo preexistente, caminho
externo ou dispositivo; o nome/caminho não é incluído no resultado.
Somente o identificador de download do próprio controlador permite
`download.delete()`; não há remoção genérica por caminho. Confere-se o
inventário limitado do diretório antes e depois. Isso não prova atomicidade
contra outro processo malicioso sob a mesma identidade.

O resultado v2 também registra `cleanupStatus` e `contextReuse`. Falha ou
incerteza em fechamento, remoção, resolução tardia ou identidade gera
`canary_cleanup_uncertain` e `reset_required` (mesmo diante de bytes corretos).
O contexto é marcado como não reutilizável; o adaptador não abre outra página
nele. A limpeza tardia é tentada, mas não converte a incerteza em sucesso.
Interrompa o uso desse contexto, preserve a evidência e use um novo contexto
somente após encerramento/reinicialização explícita pelo responsável. Não
interprete a classificação como autorização para repetir teste ou dispensar
gate. Registros v1 permanecem legíveis como histórico e não atestam a
limpeza do adaptador v2.
