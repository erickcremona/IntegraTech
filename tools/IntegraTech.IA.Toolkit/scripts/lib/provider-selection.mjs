// Installation targets are distinct from providers supported by automated review.
const selections = {
  codex: ['codex'], claude: ['claude'], cursor: ['cursor'],
  both: ['codex', 'claude'], all: ['codex', 'claude', 'cursor']
};
const labels = { codex: 'Codex', claude: 'Claude Code', cursor: 'Cursor', both: 'Codex e Claude Code', all: 'Codex, Claude Code e Cursor' };
export function selectedProviders(selection) {
  if (!Object.hasOwn(selections, selection)) throw new Error('provedor de instalação inválido');
  return [...selections[selection]];
}
export function providerLabel(selection) {
  selectedProviders(selection);
  return labels[selection];
}

// A help/version probe is deliberately not a session or account probe. Keep
// these unknowns explicit for every provider, including native-only editors.
export function reviewReadinessDiagnostics() {
  return {
    session_initialization:'not_checked', authentication:'not_checked', account_identity:'not_verified',
    billing_mode:'not_verified', included_usage:'not_verified', effective_isolation:'not_verified', review_execution:'unverified',
    next_action:'A sondagem da CLI não inicializa o revisor nem verifica conta, faturamento, franquia ou isolamento efetivo. Confirme a sessão e as garantias exigidas no executor final por evidência autorizada, sem enviar documentos. Se o usuário exige apenas franquia incluída ou isolamento comprovado e não houver evidência suficiente, não despache a revisão; preserve o candidato e informe o bloqueio. Não faça fallback pago ou amplie permissões.'
  };
}
