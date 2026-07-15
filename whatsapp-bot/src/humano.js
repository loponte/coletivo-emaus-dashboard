import { enviar } from './enviar.js';

const sleep = ms => new Promise(r => setTimeout(r, ms));
const CHARS_POR_SEGUNDO = 22;   // Step 10: sleep proporcional (~22 chars/s)

/** Quebra em 2-3 mensagens quando passa de 320 chars — textão é um dos tells de bot (Step 10).
 * Se o modelo já mandou várias linhas (ele pode: montarPrompt permite "mais de uma linha"),
 * cada linha vira uma bolha própria. */
export function quebrarMensagem(texto) {
  const linhas = texto.split('\n').map(s => s.trim()).filter(Boolean);
  if (linhas.length > 1) return linhas.slice(0, 3);

  const unica = linhas[0] ?? texto.trim();
  if (unica.length <= 320) return [unica];

  const sentencas = unica.match(/[^.!?…]+[.!?…]*/g)?.map(s => s.trim()).filter(Boolean) ?? [unica];
  const partes = [];
  let atual = '';
  for (const s of sentencas) {
    if (atual && (atual + ' ' + s).length > 320) { partes.push(atual); atual = s; }
    else atual = atual ? `${atual} ${s}` : s;
  }
  if (atual) partes.push(atual);
  return partes.slice(0, 3);
}

/** Sequência anti-tell (Step 10): marca como lida → por parte: "digitando..." → sleep
 * proporcional ao tamanho → "pausado" → enviar() → no fim, "indisponível". markOnlineOnConnect
 * já é false no makeWASocket (Step 10) — aqui cobre o resto: leitura, digitação, delay, textão. */
export async function enviarHumanizado(sock, jid, msgKey, texto) {
  if (msgKey) await sock.readMessages([msgKey]).catch(() => {});
  for (const parte of quebrarMensagem(texto)) {
    await sock.sendPresenceUpdate('composing', jid).catch(() => {});
    await sleep(Math.min(8000, Math.max(700, (parte.length / CHARS_POR_SEGUNDO) * 1000)));
    await sock.sendPresenceUpdate('paused', jid).catch(() => {});
    await enviar(sock, jid, parte);
  }
  await sock.sendPresenceUpdate('unavailable', jid).catch(() => {});
}
