// Módulo próprio (como limites.js) porque importar src/index.js EXECUTA start() e conectaria no
// WhatsApp — assim o selfcheck testa a REGEX DE VERDADE em vez de reconstruí-la a partir do
// texto-fonte, que é frágil e já me deu teste falso (o split quebrava o "oi+e*" no meio).

// Cumprimento OU devolução de cumprimento ("tudo bem e vc?"). Enquanto a conversa é só isso, o
// cliente ainda não disse o que quer — e é exatamente aí que o nudge cabe.
const SAUDA = '(?:oi+e*|ol[áa]|opa|e\\s*a[íi]|bom\\s*dia|boa\\s*tarde|boa\\s*noite|blz|de\\s*boa|' +
  'tudo(?:\\s*(?:bem|bom|certo|[óo]timo|joia|j[óo]ia))?|td\\s*(?:bem|bom)?)';

export const SO_SAUDACAO = new RegExp(
  `^\\s*${SAUDA}(?:[,\\s]+${SAUDA})*(?:[,\\s]*e\\s*(?:voc[êe]|vc|tu|a[íi])\\s*\\??)?\\s*[!?.…]*\\s*$`, 'i');

/** "oie" + "tudo bem e vc?" + um "bom dia" ainda é conversa parada. Acima disso, se a pessoa
 *  só cumprimenta, insistir vira robô. */
export const MAX_SAUDACOES = 3;

/** A conversa ainda não saiu do cumprimento? (nudge só cabe aqui) */
export const soCumprimentou = (mensagensCliente) =>
  mensagensCliente.length > 0 &&
  mensagensCliente.length <= MAX_SAUDACOES &&
  mensagensCliente.every(m => SO_SAUDACAO.test(m.content));
