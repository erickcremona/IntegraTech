# Triagem do feedback de adoção

Esta rota recebe somente pacote sanitizado exportado pelo projeto adotado:

```powershell
npm run toolkit -- feedback-import --file pacote-sanitizado.json
npm run toolkit -- feedback-list
```

Compare IDs/descrições técnicas para localizar recorrências. Confira evidência sanitizada e reproduza o comportamento no modelo quando possível. Classifique a causa como `modelo`, `ambiente`, `produto` ou `inconclusivo`; pedidos específicos do produto adotado não viram regra global. Prepare uma alteração pequena e genérica somente quando evidência apontar para comportamento do IntegraTech. Nunca importe código, documentos do produto, dados pessoais ou credenciais.

Para registrar decisão, crie um JSON com `reason` e, quando promovido, `model_change: { repo, path, version }` e `evidence: { validation }`, depois execute:

```powershell
npm run toolkit -- feedback-triage --id TF-ID-ESTAVEL --status triado --file decisao.json
```

Estados permitidos: `triado`, `rejeitado`, `adiado` e `promovido ao modelo`. Rejeição e adiamento exigem motivo. Promoção exige caminho existente no modelo e evidência de validação. Eventos são acrescentados ao JSONL; não altere nem remova decisões antigas. Capturado/triado não significa resolvido. Registre o caminho/versão validada e só depois marque promoção.
