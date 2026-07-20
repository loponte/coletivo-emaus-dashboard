// Duas identidades possíveis por conversa (075): telefone (só dígitos) e, quando o WA não
// manda senderPn, `lid:<id>`. Os espaços de nomes ficam SEPARADOS de propósito — colapsar
// os dois em dígitos faria um LID casar com um telefone de mesmos dígitos, e a allowlist é
// um portão de segurança (112). No .env, um LID entra literal: `lid:4574307954817`.
const norm = s => {
  const t = String(s ?? '').trim().toLowerCase();
  return t.startsWith('lid:') ? `lid:${t.replace(/\D/g, '')}` : t.replace(/\D/g, '');
};
export const numeroPermitido = tel => !!tel &&
  (process.env.BOT_ALLOWLIST || '').split(',').map(norm).filter(Boolean).includes(norm(tel));

/** Só os TELEFONES da allowlist (descarta entradas lid: literais). Pro boot resolver o LID
 * de cada um via onWhatsApp (120). */
export const telefonesDaAllowlist = () =>
  (process.env.BOT_ALLOWLIST || '').split(',').map(norm).filter(t => t && !t.startsWith('lid:'));
