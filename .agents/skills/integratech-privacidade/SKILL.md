---
name: integratech-privacidade
description: Use when o produto trata ou pode tratar dados pessoais, dados de menores ou sensíveis, perfil e cadastro, termos de uso, transparência, consentimento, IA, finalidade, compartilhamento, retenção, exclusão, direitos, backup, incidentes ou transferência internacional.
---

# Privacidade e proteção de dados por contexto

Privacidade é uma decisão de produto e de ciclo de vida, não sinônimo de segurança nem resultado de um checkbox. A skill complementa o especialista de domínio e as skills de planejamento, arquitetura, segurança, QA e publicação; não constitui parecer jurídico, certificação, nova revisão formal ou autorização de envio.

## Descoberta e aplicabilidade

Na adoção e evolução, pergunte em linguagem simples, somente o que falta: quem usa, de quem são as informações, por que são necessárias, quem decide e quem recebe, onde o produto e seus usuários operam. Verifique cadastro, armazenamento local, arquivos importados, metadados, diagnóstico/telemetria, exportação, suporte, backup, sincronização, IA e terceiros. Local/offline não é prova de ausência de tratamento; anonimização exige evidência, pseudônimo não é anonimização. Não use dados reais em pesquisa ou QA.

Para cada regime legal potencial, confirme fatos territoriais, público, papel e finalidade e consulte fontes oficiais atuais com o especialista de domínio, sem enviar contexto privado. Registre URL, versão/data, achado e limite. Classifique: aplicável (fundamento a validar), não aplicável (justificativa verificável), desconhecido (pergunta, responsável e próximo passo). Não imponha LGPD, consentimento, prazo de notificação ou mecanismo de transferência globalmente. Se o caso envolver Brasil, consulte legislação e ANPD; outras jurisdições requerem fontes correspondentes. Se fatos ou interpretação relevantes à decisão faltarem, mantenha o ponto aberto, encaminhe ao responsável competente e avance somente etapas independentes sem tratamento arriscado; respeite os gates existentes.

## Registro proporcional de decisões

O CTO mantém a ficha abaixo nos documentos aprovados de requisito, desenho, plano ou runbook, conforme a fase e o risco. O agente faz a ficha, não o usuário.

Termos contratuais, aviso de privacidade e consentimento são coisas diferentes; não converta aceite de perfil em consentimento de todos os titulares/finalidades. Não condicione um serviço essencial a autorização opcional. Não invente o responsável pelo tratamento, contato, base legal ou política dos terceiros. Menores e sensíveis exigem consulta específica, avaliação de risco e medidas proporcionais; para crianças, considere melhor interesse e autorizações/hipóteses pertinentes conforme a legislação. Não use IA externa com informações identificáveis, sensíveis ou de menores enquanto não houver fundamento, necessidade, salvaguardas, autorização aplicável e prova de separação/negação. A descoberta de catálogo IA não equivale a envio de conteúdo.

## Rastreabilidade por fase

- **Planejamento/domínio:** matriz com fontes, lacunas e perguntas concretas; requisitos e exclusões. O contexto não ganha conteúdo inventado nem registros extras obrigatórios sem alteração aprovada dos contratos.
- **Arquitetura/N4:** seguir classificação vigente, fronteiras e ownership de ida/retorno, minimização, isolamento, autorização, criptografia conforme risco, controle de logs/telemetria, migração e rollback. Integrações exigem exame dos contratos do terceiro, retenção/treinamento, localização e transferência aplicável; não assumir que usuário-configurado ou local significa isento. Acione segurança e dados conforme governança; não se autoconfira aprovação independente.
- **UX/implementação:** se previsto aceite de termo, compare versão e evidência, opção não marcada, recusa sem efeitos indevidos, reaceite sem apagar dados e proteção do fluxo também no backend. Preserve acesso à orientação, direitos e exportação/eliminação cabíveis mesmo em situação de recusa. Se prevista IA opcional, controle por finalidade e ação, recusa sem impedir recurso offline, revisão e aprovação antes de aplicação. Não substitua direitos com mera exclusão de interface.
- **QA:** dados exclusivamente sintéticos autorizados; testes positivos/negativos de acesso e segregação, menor/sensível quando aplicável, ausência de vazamento por prompts/logs/exports, recusa/revogação, direitos/identidade, retenção/purgo/restore sem ressuscitar dados indevidamente, incidente simulado, versão do termo e todas as superfícies. Vincule evidência a candidato/versão e ambiente, distinguindo simulação de provedor real. Nunca amplie permissão ou exponha dados reais para provar controle.
- **Publicação e operação:** atualizar matriz e runbook para a versão e destinos; confirmar textos, responsáveis/canais, instruções de suporte e incidentes, mecanismos e acordos aplicáveis, backup/recuperação e eliminação, limites e testes observados; solicitar revisão jurídica competente para interpretação/alto risco e manter requisitos de loja/destino quando aplicáveis. Não declarar conformidade por CI verde, segurança PASS ou mera existência de documento. Se houver impedimento material, reporte por critério existente, responsável e ação; homologação com dados fictícios pode continuar sob autorização sem valer como produção.

## Regra de proporcionalidade

Exemplo: calculadora sem conta, log de dados pessoais, telemetria ou terceiros, fora do Brasil. Verifique a premissa e a jurisdição; justifique não aplicabilidade se confirmada. Não solicite consentimento LGPD nem acrescente gate universal. Se descoberta revelar telemetria ou cadastro posterior, reavalie. A ausência de requisito jurídico comprovada não elimina controles técnicos normais.

## Resultado operacional: ficha de orientação

Entregue **duas partes**, em separado, inclusive se houver pressão de release ou um produto simples. A ficha técnica vai nos registros **já existentes e aprovados**, não em um novo contrato obrigatório. Não obrigue o usuário leigo a preencher a tabela.

**1. Explicação curta ao usuário:** situação, recomendação e razão em linguagem comum, o que pode avançar agora e qual pergunta/decisão relevante falta. Exemplo: “Podemos testar a versão com informações fictícias; antes de guardar dados de alunos precisamos esclarecer quem é responsável e como atender pedidos de correção ou exclusão.”

**2. Ficha técnica de decisão por fluxo**, nos artefatos já previstos, com esta forma compacta.

- **Aplicabilidade:** território, público, fonte/versão/data e estado (aplicável a validar, não aplicável justificado ou desconhecido). Para lacuna, escreva quem deve esclarecer e qual ação concreta fará.
- **Uma linha por finalidade material** (separe uso essencial, opcional e secundário; agrupe apenas fluxos realmente equivalentes):

| Fluxo: finalidade e dados/titulares necessários | Papéis no tratamento: quem decide, executa, recebe | Base por finalidade: confirmada + fonte ou pendente | Estado, dono da pendência → próxima ação |
|---|---|---|---|
| Exemplo: envio opcional de trecho a IA, sem confirmar se inclui registros de alunos | escola/professor: a confirmar quem decide; fornecedor: a confirmar operação/destino | pendente de análise competente, não consentimento presumido | bloqueio do envio identificável; CTO → identificar responsável e contrato do provedor; responsável competente → validar fundamento ou exclusão |

Uma linha como “avaliar papéis e bases das finalidades” não é a ficha. Nomeie o fluxo e escreva os papéis e a base **na própria linha**, mesmo que desconhecidos. Dono da pendência é quem dará o próximo passo, não necessariamente controlador nem encarregado legal. Use papel proposto quando a pessoa não for conhecida (ex.: CTO → identificar responsável competente); não atribua agente legal por inferência.

- **Decisões comuns de ciclo de vida:** quatro linhas reutilizáveis, somente com o detalhe necessário, citando os fluxos afetados. Formato de cada linha: **estado — fato/lacuna — papel responsável por esclarecer ou executar → próxima ação/evidência**.
  1. Transparência/decisão e direitos: aviso/termo/consentimento quando pertinente, recusa/revogação, canal, identidade proporcional, acesso/correção/exportação/exclusão/restrição conforme aplicabilidade.
  2. Retenção, descarte e restauração: critério/prazo ou guarda a confirmar, categoria/backup, exclusão e restauração sem reintrodução indevida.
  3. Terceiros e transferência: destinatário, país/operação, contratos/uso secundário, mecanismo quando aplicável e condição para autorizar ou negar envio.
  4. Incidentes: responsável operacional e responsável pela avaliação/notificação, canal, evidência, prazo/disparador aplicável a consultar. Se fato observado, registrar momento de ciência, alcance e risco, conter com autorização e escalar imediatamente sem aguardar CI. Não inventar prazo nem esconder ocorrência.
- **Próxima etapa e prova:** etapa que pode avançar, impedimento material, responsável e ação; requisito, candidato/versão e ambiente a verificar, teste e limite de homologação fictícia. Não autorizar por inferência.

Quando for comprovadamente anônimo/sem dados pessoais, use somente aplicabilidade justificada, prova de ausência de coleta/transmissão e razão de não aplicabilidade das demais dimensões. Se a premissa ainda for desconhecida, escreva uma linha de investigação (CTO/QA → conferir os fluxos e fontes pertinentes), com condição clara de revisão da ficha se houver tratamento. Não exija todas as linhas de um caso complexo para uma ferramenta sem tratamento comprovado. Em fluxo material afetado, estado pendente/não aplicável deve ser explícito e acompanhado do próximo responsável/ação (não apenas “a definir”). O usuário vê a explicação curta e decisões em que precisa participar; o registro técnico continua rastreável.

Não crie tipo de parecer, regra rígida ou certificação inexistente; mudanças na governança exigem proposta e aprovação próprias.
