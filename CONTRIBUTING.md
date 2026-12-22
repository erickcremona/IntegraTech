# Contribuir com o IntegraTech

Você não precisa saber programar para ajudar. Relatos claros de uma adoção real, dificuldades e sugestões de linguagem são úteis.

## Para quem está utilizando

Abra uma issue em [IntegraTech](https://github.com/erickcremona/IntegraTech/issues) para dúvidas e melhorias não sensíveis. Informe o que queria fazer, em que etapa ficou, o resultado esperado e observado, a versão do toolkit, o provedor e o sistema operacional. Se houver uma mensagem de erro, use a parte sanitizada. Não envie projeto particular, documento privado ou credencial. Falhas de segurança seguem o [canal privado](SECURITY.md).

## Para quem quer modificar o código

1. Trabalhe em clone/branch separado do modelo oficial. Reproduza a falha com fixture fictícia antes da correção.
2. Mantenha o toolkit neutro em tecnologia de produto. Não enfraqueça aprovações, isolamento ou vínculo de evidência para fazer um teste passar.
3. Atualize documentação/fluxo, contratos, adaptadores e baseline controlados quando necessário. Execute `npm run verify` e os testes aplicáveis. Faça uma revisão independente antes de integrar.
4. Abra um PR com motivação, teste reproduzível, riscos, limites e compatibilidade. Separe o que foi observado do que ainda precisa de prova. Não publique, implante ou use modelo pago só para provar uma mudança sem autorização.

O objetivo é ajudar uma pessoa leiga a avançar da ideia à produção de maneira compreensível, profissional e segura. [Guia de manutenção](tools/IntegraTech.IA.Toolkit/README.md) · [Matriz de capacidades](docs/inicio/confiabilidade.md).
