import { enviar } from './enviar.js';
import { marcarCrise } from './persistencia.js';
import { logarAlto } from './log.js';

const CRISE = /\b(me matar|suic[ií]d|tirar minha vida|n[ãa]o aguento mais (viver|vida)|quero morrer|me cortar|morreu|faleceu|[óo]bito|enterro|vel[óo]rio|luto|c[âa]ncer|terminal|uti|abuso|estupro|me bate|depress[ãa]o)\b/i;
export const ehCrise = t => CRISE.test(t);
export const RESPOSTA_CRISE =
  'poxa, sinto muito de verdade. não vou te responder no automático agora.\n' +
  'se você tá em risco, liga 188 — CVV, 24h, de graça.\n' +               // 188/CVV em maiúscula de propósito (reconhecível)
  'e se quiser, me fala que eu chamo uma pessoa do coletivo pra te ouvir de verdade.';

/** Casou a crise: responde 1x com acolhimento, trava o número (permanente, só o operador solta
 * na mão via persistencia.soltarCrise) e loga ALTO — é o evento mais sensível do bot. */
export async function tratarCrise(sock, jid, telefone) {
  await enviar(sock, jid, RESPOSTA_CRISE);
  marcarCrise(telefone);
  logarAlto({ evento: 'crise', telefone });
}
