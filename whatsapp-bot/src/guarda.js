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
  // Domínio NU (sem http): o WhatsApp transforma em link clicável, então "pix-emaus.com/checkout"
  // chega como link de verdade pro cliente — e a checagem acima só enxerga URL com esquema. Só o
  // host da loja passa. TLD por LISTA e não regex genérico: com genérico, "opa.tudo bem?" e
  // "vale.muito a pena" viravam "domínio" e a resposta boa era bloqueada (fallback + turno perdido,
  // o mesmo estrago do 087). Medido: 0 phishing passa, 0 falso positivo. (124)
  const TLD = 'com|com\\.br|br|net|org|xyz|io|ly|me|co|app|site|shop|store|online|info|biz|link|click|top|vip|live|dev|tk|cc';
  const DOMINIO_NU = new RegExp('\\b(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\\.)+(?:' + TLD + ')\\b(?![a-z])', 'gi');
  for (const m of semUrl(texto).matchAll(DOMINIO_NU))
    if (!/^(www\.)?coletivoemaus\.com$/i.test(m[0])) return { ok: false, motivo: 'dominio_nu' };

  const precosOk = new Set((pecasVivas || []).flatMap(p => p.grade.map(g => g.preco)).filter(Boolean).map(v => Math.round(v)));
  // aceita "R$ 98" E "98 reais" — sem isso, "sai por 250 reais" escapava da checagem e o bot podia
  // anunciar preço que não existe (CDC art. 30, mesmo risco do 121). (124)
  // ponytail: preço por extenso ("duzentos e cinquenta") segue passando — teto conhecido, o prompt
  // não ensina a escrever assim.
  for (const m of texto.matchAll(/(?:R\$\s*([\d.,]+)|\b([\d.,]+)\s*(?:reais|real))/gi)) {
    const v = Math.round(parseFloat(String(m[1] ?? m[2]).replace(/\./g, '').replace(',', '.')));
    if (!precosOk.has(v)) return { ok: false, motivo: 'preco_inventado' };
  }
  // Oferta: o ÚNICO desconto real é o lop10 (10% em qualquer produto do site — operador
  // 2026-07-17, cupom conferido ao vivo na LI). O que bloqueia é a oferta MATERIAL — um
  // percentual que não é 10, ou um código de cupom que não é o lop10. Falar de promoção sem
  // percentual e sem código não é oferta, é conversa: a regra antiga exigia citar o lop10 em
  // QUALQUER frase com a palavra "promoção", então "não tem promoção rolando agora" era
  // bloqueado e o bot só podia mentir ou ser barrado (113).
  // ponytail: percentual e código por extenso ("vinte por cento", "cupom natal") passam batidos
  // — teto conhecido; o prompt não ensina isso e o preço numérico já é validado acima.
  const outroPct = [...texto.matchAll(/(\d{1,3})\s*%/g)].some(m => m[1] !== '10');
  const outroCupom = [...texto.matchAll(/\b([a-z]{2,}\d{1,3})\b/gi)].some(m => !/^lop10$/i.test(m[1]));
  if (outroPct || outroCupom) return { ok: false, motivo: 'oferta_inventada' };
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
