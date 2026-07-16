import { enviar, enviarImagem } from './enviar.js';

const sleep = ms => new Promise(r => setTimeout(r, ms));
// Step 10: sleep proporcional (~22 chars/s); knobs por env pra teste (075), defaults = produção
const CHARS_POR_SEGUNDO = Number(process.env.BOT_CHARS_POR_SEGUNDO || 22);
const DIGITACAO_MIN_MS  = Number(process.env.BOT_DIGITACAO_MIN_MS  ?? 700);
const DIGITACAO_MAX_MS  = Number(process.env.BOT_DIGITACAO_MAX_MS  ?? 8000);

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
export async function enviarHumanizado(sock, jid, msgKey, texto, imagemUrl = null) {
  if (msgKey) await sock.readMessages([msgKey]).catch(() => {});
  if (imagemUrl) {
    await sock.sendPresenceUpdate('composing', jid).catch(() => {});
    await sleep(DIGITACAO_MIN_MS);                    // um tiquinho, como quem anexa a foto
    await sock.sendPresenceUpdate('paused', jid).catch(() => {});
    await enviarImagem(sock, jid, imagemUrl, null).catch(() => {});   // foto quebrou? segue no texto
  }
  for (const parte of quebrarMensagem(texto)) {
    if (!parte.trim()) continue;                      // texto vazio (ex.: só veio [foto:]) → só a imagem
    await sock.sendPresenceUpdate('composing', jid).catch(() => {});
    await sleep(Math.min(DIGITACAO_MAX_MS, Math.max(DIGITACAO_MIN_MS, (parte.length / CHARS_POR_SEGUNDO) * 1000)));
    await sock.sendPresenceUpdate('paused', jid).catch(() => {});
    await enviar(sock, jid, parte);
  }
  await sock.sendPresenceUpdate('unavailable', jid).catch(() => {});
}
