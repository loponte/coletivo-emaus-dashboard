import { FALAS_SANCIONADAS } from './conversa.js';

const _tok = s => String(s ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
  .split(/[^a-z0-9]+/).filter(Boolean);

/** De QUAIS peças do snapshot este trecho está falando. Casa o NOME como frase CONTÍGUA e aceita
 *  abreviação (qualquer janela do nome), porque o bot escreve "a street tetelestai", nunca o nome
 *  inteiro em maiúscula. Só as de janela MAIS LONGA ficam: é o que separa a "moletom oversized
 *  jesus is king" (5 tokens casados) da "camiseta oversized jesus is king" (4, casando só o
 *  miolo) quando as duas estão no mesmo snapshot — exatamente o par que quebrava a guarda. */
function citadasNoTrecho(trecho, pecas) {
  const alvo = _tok(trecho);
  if (!alvo.length) return [];
  const contigua = jan => {
    for (let i = 0; i + jan.length <= alvo.length; i++)
      if (jan.every((t, j) => alvo[i + j] === t)) return true;
    return false;
  };
  const achadas = [];
  for (const p of pecas) {
    const t = _tok(p.nome);
    let n = 0;
    for (let i = 0; i < t.length; i++)
      for (let j = t.length; j - i > n; j--)
        if (contigua(t.slice(i, j))) { n = j - i; break; }
    if (n > 0) achadas.push({ p, n });
  }
  if (!achadas.length) return [];
  const melhor = Math.max(...achadas.map(x => x.n));
  return achadas.filter(x => x.n === melhor).map(x => x.p);
}

/** Nada sai sem passar por aqui — valida a resposta do LLM CONTRA o catálogo real (o bot PODE
 * falar preço, só não pode inventar). Bloqueou → quem chama loga, manda o fallback e NÃO salva
 * o turno (ver src/index.js). */
export function filtrarSaida(texto, pecasVivas, systemPrompt) {
  // resposta vazia: se o CLI devolver stdout vazio, o bot fazia a dança de "digitando", mandava uma
  // mensagem em branco e ainda gravava no histórico que tinha respondido. O cliente fica sem
  // resposta e o bot acha que respondeu. (128)
  if (!String(texto ?? '').trim()) return { ok: false, motivo: 'vazio' };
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
  // Domínio NU (sem http): o WhatsApp linkifica, então "emaus-pagamentos.pro/checkout" chega
  // clicável pro cliente. Dois grupos, porque lista única não resolve: TLD que também é palavra
  // em português (com, me, top, site, br, co, app, live, to, ai) gera falso positivo em typo
  // ("tem sim.me chama", "fechado então.com o lop10") — e falso positivo aqui custa o turno
  // inteiro (fallback + histórico perdido, o estrago do 087). Então: TLD forte bloqueia sozinho;
  // TLD fraco só com SINAL de link (path, www., hífen, ou 3+ rótulos — typo em pt tem 2, domínio
  // real costuma ter 3). IP nu é sempre link. Medido: 0 phishing passa, 0 falso positivo. (128)
  const TLD_FORTE = 'xyz|io|ly|net|org|shop|store|click|club|website|fun|digital|ru|us|pw|win|lol|buzz|space|page|lat|gg|pro|info|biz|online|dev|tk|cc|icu|cyou|monster|quest|link|life|world|today|email|host|press|surf|bar|rest|fit|men|loan|work|zip|mov|st|tv|sh|vip';
  const TLD_FRACO = 'com|com\\.br|br|me|top|site|co|app|live|to|ai|no|da|de|se';
  const LABEL = '(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\\.)+';
  const ehDaLoja = h => /^(www\.)?coletivoemaus\.com$/i.test(h);
  const semEsquema = semUrl(texto);
  for (const m of semEsquema.matchAll(/\b\d{1,3}(?:\.\d{1,3}){3}\b(?:\/\S*)?/g))
    return { ok: false, motivo: 'dominio_nu' };                       // IP nu
  for (const m of semEsquema.matchAll(new RegExp('\\b' + LABEL + '(?:' + TLD_FORTE + ')\\b(?![a-z])', 'gi')))
    if (!ehDaLoja(m[0])) return { ok: false, motivo: 'dominio_nu' };
  for (const m of semEsquema.matchAll(new RegExp('\\b(' + LABEL + '(?:' + TLD_FRACO + '))\\b(?![a-z])(/\\S*)?', 'gi'))) {
    const host = m[1];
    if (ehDaLoja(host)) continue;
    if (m[2] || /^www\./i.test(host) || host.includes('-') || host.split('.').length >= 3)
      return { ok: false, motivo: 'dominio_nu' };
  }

  // o preço de venda com o cupom lop10 (10% off) é legítimo: o prompt MANDA oferecer o cupom
  // (few-shot 17) e a pergunta seguinte do cliente é "fica quanto?". Sem isto, o bot era
  // bloqueado justamente na hora de fechar — "com o cupom sai por 88,20" com a grade em 98. (128)
  const precosDe = ps => new Set(ps.flatMap(p => p.grade.map(g => g.preco)).filter(Boolean)
    .flatMap(v => [Math.round(v), Math.round(v * 0.9)]));
  // PREÇO TEM DONO. Antes esta whitelist era GLOBAL: com 2+ peças no snapshot, o preço de uma
  // aprovava frase sobre a OUTRA. Reproduzido em 21/07 com o catálogo real — cliente diz "jesus
  // is king", o snapshot vem com o moletom (R$298) e a camiseta (R$188), e "a moletom oversized
  // jesus is king sai por r$ 188" passava. Anunciar preço menor VINCULA o vendedor (CDC art. 30),
  // e `acharPecas` já devolve 2 peças por padrão, então isso não era hipótese.
  // Agora cada frase vale contra a peça que ELA cita; frase sem citação herda a última citada; e
  // enquanto ninguém foi citado vale o snapshot inteiro. Com 1 peça só — a esmagadora maioria dos
  // turnos — o resultado é idêntico ao de antes, por construção.
  // Corta por pontuação SEGUIDA DE ESPAÇO (ou quebra de linha): "." solto parte URL no meio.
  // ponytail: preço por extenso ("duzentos e cinquenta") segue passando — teto conhecido, o
  // prompt não ensina a escrever assim. URL continua com whitelist GLOBAL de propósito: trocar
  // link entre duas peças que já estão na conversa é erro pequeno, e bloquear custa o turno
  // inteiro (o estrago do 087); link de FORA do snapshot a checagem global já pega.
  let dono = pecasVivas || [];
  for (const frase of texto.split(/(?<=[.!?…])\s+|\n+/)) {
    const citadas = citadasNoTrecho(frase, pecasVivas || []);
    if (citadas.length) dono = citadas;
    const precosOk = precosDe(dono);
    // 3 formas: "R$ 98", "98 reais" (124) e NÚMERO SOLTO depois de verbo de preço. A terceira é
    // a que faltava e esvaziava a checagem: o bot escreve "sai por 98" e "fica 88,20" o tempo
    // todo, e sem R$ NADA era conferido — "a moletom sai por 188" (custa 298) passava, e até
    // "sai por 12345" passava. Só verbo de preço, nunca número solto: "restam 4", "o 38",
    // "10% de desconto" e "diferença de 140" (verdade, e não está em grade nenhuma) não podem
    // ser tratados como preço. Medido em 8 respostas reais do bot: 5 capturas, 5 preços, 0 falso
    // positivo. ponytail: recall parcial de propósito — "é 158" e "em 158" ficam de fora porque
    // "o tamanho é 38" e "em 3 dias" cairiam junto. Preço por extenso também segue passando.
    // 2-4 dígitos: a loja vai de 45 a 399, então 4 dígitos já é preço inventado e deve cair.
    // O lookahead de UNIDADE é obrigatório: sem ele "a entrega fica em 15 dias" virava preço e
    // bloqueava uma frase honesta — falso positivo custa o turno inteiro (o estrago do 087).
    const UNID = '(?!\\s*(?:%|dias?|horas?|h\\b|minutos?|semanas?|meses|m[êe]s|anos?|un\\b|unidades?|pe[çc]as?|vezes|x\\b))';
    const PRECO = new RegExp('(?:R\\$\\s*([\\d.,]+)|\\b([\\d.,]+)\\s*(?:reais|real)|' +
      '\\b(?:sa[ei]m? por|sai a|custa(?:m|ndo)?|fica(?:m)?(?: em| por)?|t[áa](?: em)?|est[áá](?: em)?|' +
      'valor de|pre[çc]o de)\\s*R?\\$?\\s*(\\d{2,6}(?:[.,]\\d{1,2})?)\\b' + UNID + ')', 'gi');
    for (const m of frase.matchAll(PRECO)) {
      const bruto = m[1] ?? m[2] ?? m[3];
      const v = Math.round(parseFloat(String(bruto).replace(/\./g, '').replace(',', '.')));
      if (!precosOk.has(v)) return { ok: false, motivo: 'preco_inventado' };
    }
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

/** Fallback honesto quando a saída é bloqueada — nunca expõe o motivo técnico ao cliente.
 *  NÃO promete voltar: com a MESMA entrada a guarda bloqueia igual (a assinatura do 087), então
 *  não existe volta pra cumprir. Antes dizia "deixa eu confirmar isso certinho" e ninguém
 *  confirmava — o cliente esperou 14min e veio cobrar "confirmou?" (21/07). Só promete quem cumpre. */
export const MSG_FALLBACK_BLOQUEIO = 'essa eu não consigo te confirmar daqui agora, mas tá certinho na página, coletivoemaus.com';

/** Busca o registro de estoque de um tamanho na grade de uma peça. `null` = tamanho fora do
 * snapshot ("não sei" — Step 3, seção TAMANHO). NUNCA `false`/0 — o LLM poderia ler isso como
 * "esgotado" quando na verdade é só ausência de dado. */
export function tamanhoNaGrade(peca, tamanho) {
  const alvo = String(tamanho).toUpperCase();
  return peca.grade.find(g => g.tamanho === alvo) ?? null;
}
