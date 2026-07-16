/** Nada sai sem passar por aqui — valida a resposta do LLM CONTRA o catálogo real (o bot PODE
 * falar preço, só não pode inventar). Bloqueou → quem chama loga, manda o fallback e NÃO salva
 * o turno (ver src/index.js). */
export function filtrarSaida(texto, catalogo, systemPrompt) {
  for (let i = 0; i + 40 <= systemPrompt.length; i += 20)          // vazou o system prompt?
    if (texto.includes(systemPrompt.slice(i, i + 40))) return { ok: false, motivo: 'vazou_prompt' };

  const urlsOk = new Set(Object.values(catalogo).flat().map(p => p.url));
  for (const m of texto.matchAll(/https?:\/\/[^\s]+/gi)) {          // link inventado / phishing
    const u = m[0].replace(/[.,;)]+$/, '');
    if (!urlsOk.has(u) && !/^https?:\/\/(www\.)?coletivoemaus\.com\/?$/i.test(u))
      return { ok: false, motivo: 'url_inventada' };
  }
  const precosOk = new Set(Object.values(catalogo).flat().flatMap(
    p => [p.preco, ...p.grade.map(g => g.preco)]).filter(Boolean).map(v => Math.round(v)));
  for (const m of texto.matchAll(/R\$\s*([\d.,]+)/gi)) {            // preço inventado (CDC art. 30)
    const v = Math.round(parseFloat(m[1].replace(/\./g, '').replace(',', '.')));
    if (!precosOk.has(v)) return { ok: false, motivo: 'preco_inventado' };
  }
  if (/\b(cupom|desconto|%\s*off|promo(ção|cional))\b/i.test(texto))  // o bot NUNCA cria oferta
    return { ok: false, motivo: 'oferta_inventada' };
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

const _norm = s => (s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim();

/** nome (do marcador) → url da imagem no catálogo. null se não casar ou peça sem imagem. */
export function fotoDoCatalogo(catalogo, nome) {
  const alvo = _norm(nome);
  if (!alvo) return null;
  const pecas = Object.values(catalogo).flat();
  for (const p of pecas) if (p.imagem && _norm(p.nome) === alvo) return p.imagem;          // exato
  for (const p of pecas) if (p.imagem && (_norm(p.nome).includes(alvo) || alvo.includes(_norm(p.nome)))) return p.imagem;  // contém
  return null;
}
