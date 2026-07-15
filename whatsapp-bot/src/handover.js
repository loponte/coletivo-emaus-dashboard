import { marcarHumano, ultimoHumanoTs, salvarTurno, listarComHandover } from './persistencia.js';

export const PAUSA_MS = 10 * 60_000;
export const humanoNoComando = tel => Date.now() - ultimoHumanoTs(tel) < PAUSA_MS;

// Timers por conversa, chaveados por `${motivo}:${telefone}` — 'retomada' (handover) e 'nudge'
// (Step 8, exceção) não competem entre si porque têm motivos diferentes. Em memória só: não
// sobrevivem a restart, por isso rearmarRetomadas() existe.
const timers = new Map();

function agendarTimer(tel, motivo, atrasoMs, fn) {
  const chave = `${motivo}:${tel}`;
  clearTimeout(timers.get(chave));
  const t = setTimeout(() => { timers.delete(chave); fn(tel); }, Math.max(0, atrasoMs));
  t.unref?.();   // não impede o processo (nem o selfcheck) de sair só por causa de um timer de 10min
  timers.set(chave, t);
}

export function cancelarTimer(tel, motivo) {
  const chave = `${motivo}:${tel}`;
  clearTimeout(timers.get(chave));
  timers.delete(chave);
}

export function armarRetomada(tel, ts, retomarFn) {
  agendarTimer(tel, 'retomada', PAUSA_MS - (Date.now() - ts), retomarFn);
}

/** Timers setTimeout não sobrevivem a restart. Chamar 1× ao conectar (Step 10) pra rearmar a
 * retomada de quem ainda está dentro da janela de pausa — sem isso, um restart no meio do
 * handover deixa o bot mudo pra sempre naquele número. */
export function rearmarRetomadas(retomarFn) {
  for (const { telefone, ultimo_humano_ts } of listarComHandover()) {
    if (Date.now() - ultimo_humano_ts < PAUSA_MS) armarRetomada(telefone, ultimo_humano_ts, retomarFn);
  }
}

export function assumirHumano(r, cancelarDebounce, retomarFn) {
  const ts = r.tsMs > 0 ? r.tsMs : Date.now();   // tsMs=0 seria fail-OPEN (bot fala por cima). Na dúvida, PAUSA.
  marcarHumano(r.telefone, ts);                  // persiste: sobrevive a restart
  cancelarDebounce(r.telefone);                  // mata a resposta que o bot já ia mandar
  if (r.texto) salvarTurno(r.telefone, 'assistant', r.texto);  // MESMA persona: sem isso o bot volta amnésico
  armarRetomada(r.telefone, ts, retomarFn);
}

// --- nudge de conversa (Step 8, exceção 2026-07-15) — knob: desliga se pesar no antiban ---
export const NUDGE_ATRASO_MS = 2 * 60_000;   // 2min de silêncio depois de um "oii" solto

/** Agenda o nudge único da conversa. A decisão de SE deve nudgear (cliente só cumprimentou e
 * não disse o que quer) é do chamador (index.js) — aqui só o timer por-conversa. */
export const agendarNudge = (tel, fn) => agendarTimer(tel, 'nudge', NUDGE_ATRASO_MS, fn);
export const cancelarNudge = tel => cancelarTimer(tel, 'nudge');
