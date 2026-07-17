import { FALAS_SANCIONADAS } from './conversa.js';

/** Nada sai sem passar por aqui — valida a resposta do LLM CONTRA o catálogo real (o bot PODE
 * falar preço, só não pode inventar). Bloqueou → quem chama loga, manda o fallback e NÃO salva
 * o turno (ver src/index.js). */
export function filtrarSaida(texto, pecasVivas, systemPrompt) {
  // vazou o system prompt? Policia só as REGRAS (antes dos few-shots) e ignora URLs. O bot imita
  // os exemplos DE PROPÓSITO, e o link do produto compartilha prefixo com a URL do few-shot
  // ("…coletivoemaus.com/camiseta-oversized-…") — sem isso, o filtro bloqueava respostas boas.
  // A URL já é validada logo abaixo (urlsOk). As FALAS_SANCIONADAS (ex.: a fala de identidade,
  // que o prompt EXIGE verbatim) também são descontadas das regras — senão a guarda bloqueia a
  // própria fala que ela manda o bot falar (092).
  const semUrl = s => String(s).replace(/https?:\/\/\S+/gi, ' ');
  const semSancionadas = s => FALAS_SANCIONADAS.reduce((t, f) => t.split(f).join(' '), s);
  const regras = semUrl(semSancionadas(systemPrompt.split('EXEMPLOS (few-shot')[0]));
  const saida = semUrl(texto);
  for (let i = 0; i + 40 <= regras.length; i += 20)
    if (saida.includes(regras.slice(i, i + 40))) return { ok: false, motivo: 'vazou_prompt' };

  const urlsOk = new Set((pecasVivas || []).map(p => p.url).filter(Boolean));
  for (const m of texto.matchAll(/https?:\/\/[^\s]+/gi)) {          // link inventado / phishing
    const u = m[0].replace(/[.,;)]+$/, '');
    if (!urlsOk.has(u) && !/^https?:\/\/(www\.)?coletivoemaus\.com\/?$/i.test(u))
      return { ok: false, motivo: 'url_inventada' };
  }
  const precosOk = new Set((pecasVivas || []).flatMap(p => p.grade.map(g => g.preco)).filter(Boolean).map(v => Math.round(v)));
  for (const m of texto.matchAll(/R\$\s*([\d.,]+)/gi)) {            // preço inventado (CDC art. 30)
    const v = Math.round(parseFloat(m[1].replace(/\./g, '').replace(',', '.')));
    if (!precosOk.has(v)) return { ok: false, motivo: 'preco_inventado' };
  }
  // Oferta: o ÚNICO desconto real é o bemvindo15 (15% na primeira compra — operador 2026-07-17,
  // cupom conferido no catálogo da LI). Fala de cupom/desconto só passa citando ele, e sem
  // NENHUM percentual diferente de 15. Qualquer outro cupom/percentual segue sendo invenção.
  // ponytail: percentual por extenso ("vinte por cento") passa batido — teto conhecido; o prompt
  // não ensina percentuais por extenso e o preço numérico é validado acima.
  if (/\b(cupom|desconto|%\s*off|promo(ção|cional))\b/i.test(texto)) {
    const citaOficial = /bemvindo15/i.test(texto);
    const outroPct = [...texto.matchAll(/(\d{1,3})\s*%/g)].some(m => m[1] !== '15');
    if (!citaOficial || outroPct) return { ok: false, motivo: 'oferta_inventada' };
  }
  if (texto.length > 600) return { ok: false, motivo: 'longo_demais' };
  return { ok: true };
}

/** Fallback honesto quando a saída é bloqueada — nunca expõe o motivo técnico ao cliente. */
export const MSG_FALLBACK_BLOQUEIO = 'deixa eu confirmar isso certinho — tá na página, coletivoemaus.com';

/** Busca o registro de estoque de um tamanho na grade de uma peça. `null` = tamanho fora do
 * snapshot ("não sei" — Step 3, seção TAMANHO). NUNCA `false`/0 — o LLM poderia ler isso como
 * "esgotado" quando na verdade é só ausência de dado. */
export function tamanhoNaGrade(peca, tamanho) {
  const alvo = String(tamanho).toUpperCase();
  return peca.grade.find(g => g.tamanho === alvo) ?? null;
}
