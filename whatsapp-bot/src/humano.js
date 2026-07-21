import { enviar } from './enviar.js';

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
  if (linhas.length > 1) {
    // até 3 bolhas continua sendo a regra (textão é tell de bot, Step 10) — mas o que passa disso
    // é JUNTADO na última bolha em vez de descartado. Antes, uma resposta de 4 linhas com o link
    // na última chegava sem link nenhum: venda perdida no momento do interesse, e o histórico
    // (index.js salva o texto completo) ainda afirmava que o link tinha sido mandado. (126)
    if (linhas.length <= 3) return linhas;
    const [primeira, segunda, ...resto] = linhas;
    return [primeira, segunda, resto.join(' ')];
  }

  const unica = linhas[0] ?? texto.trim();
  if (unica.length <= 320) return [unica];

  // As URLs saem de cena antes do fatiamento: o regex de sentença corta em ".", e o ".com" do
  // link é um ponto — o rejoin com espaço devolvia "https://www. coletivoemaus. com/x", um link
  // que não abre. Marcador em área de uso privado do Unicode (...) porque placeholder
  // numérico corromperia os números do próprio texto ("restam 4 no p"). (129)
  const urls = [];
  const protegido = unica.replace(/https?:\/\/\S+/gi, u => `${urls.push(u) - 1}`);
  const restaura = s => s.replace(/(\d+)/g, (_, i) => urls[i]);

  const sentencas = protegido.match(/[^.!?…]+[.!?…]*/g)?.map(s => s.trim()).filter(Boolean) ?? [protegido];
  const partes = [];
  let atual = '';
  for (const s of sentencas) {
    if (atual && (atual + ' ' + s).length > 320) { partes.push(atual); atual = s; }
    else atual = atual ? `${atual} ${s}` : s;
  }
  if (atual) partes.push(atual);
  return partes.slice(0, 3).map(restaura);
}

/** Sequência anti-tell (Step 10): marca como lida → por parte: "digitando..." → sleep
 * proporcional ao tamanho → "pausado" → enviar() → no fim, "indisponível". markOnlineOnConnect
 * já é false no makeWASocket (Step 10) — aqui cobre o resto: leitura, digitação, delay, textão. */
export async function enviarHumanizado(sock, jid, msgKey, texto) {
  if (msgKey) await sock.readMessages([msgKey]).catch(() => {});
  for (const parte of quebrarMensagem(texto)) {
    await sock.sendPresenceUpdate('composing', jid).catch(() => {});
    await sleep(Math.min(DIGITACAO_MAX_MS, Math.max(DIGITACAO_MIN_MS, (parte.length / CHARS_POR_SEGUNDO) * 1000)));
    await sock.sendPresenceUpdate('paused', jid).catch(() => {});
    await enviar(sock, jid, parte);
  }
  await sock.sendPresenceUpdate('unavailable', jid).catch(() => {});
}
