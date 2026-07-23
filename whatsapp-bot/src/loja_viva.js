// Estoque ao vivo da Loja Integrada — SOMENTE LEITURA (só GET, por construção).
// Espelha o painel: produto_estoque/<id> (app-gestao.js:103-115) e a leitura
// de quantidade de qtdDe (app-gestao.js:60). Auth = web/inc/loja_client.php:13.
import fs from 'node:fs';
import path from 'node:path';

const BASE = 'https://api.awsli.com.br/v1';
const ENV_LOJA = process.env.LOJA_ENV ||
  path.join(import.meta.dirname, '..', '..', 'collector', '.env');
const LOJA_URL = 'https://www.coletivoemaus.com';   // COM www (app-gestao.js:31)

function lerCredencial() {          // parse mínimo, SEM poluir process.env
  // 1) do próprio ambiente do bot (.env do bot no repo separado). O bot já limpa essas
  //    chaves do env do CLI filho (conversa.js), então lê-las aqui é seguro. (145)
  let api = process.env.LOJA_API_KEY, app = process.env.LOJA_APP_KEY;
  // 2) fallback: parsear o arquivo (LOJA_ENV → default collector/.env) — retrocompat no monorepo.
  if (!api) {
    try {
      const txt = fs.readFileSync(ENV_LOJA, 'utf8');
      const pega = k => txt.match(new RegExp(`^${k}=(.*)$`, 'm'))?.[1]?.trim().replace(/^["']|["']$/g, '');
      api = pega('LOJA_API_KEY'); app = pega('LOJA_APP_KEY');
    } catch { /* sem arquivo: fica no que veio do env */ }
  }
  if (!api) return null;
  return { Authorization: app ? `chave_api ${api} aplicacao ${app}` : `chave_api ${api}` };
}
const CRED = lerCredencial();                        // 1× no load; null se não achar .env → pecaViva vira no-op

/** Só o BOOLEANO — nunca exporte nem logue o valor da credencial. Sem ela, pecaViva devolve
 * null pra tudo e o bot vira educado e inútil; o index avisa alto no boot. (127) */
export const TEM_CRED = !!CRED;

export async function estoqueDe(id, headers) {   // → número ou null (erro/timeout)
  try {
    const r = await fetch(`${BASE}/produto_estoque/${id}`, { headers, signal: AbortSignal.timeout(10_000) });
    if (!r.ok) return null;
    const j = await r.json();
    const q = j.quantidade_disponivel ?? j.estoque_quantidade ?? j.quantidade;
    return q == null ? null : Number(q);
  } catch { return null; }
}

async function produtoLI(id) {                       // GET produto/<id> → objeto do produto | null
  if (!CRED) return null;
  try {
    const r = await fetch(`${BASE}/produto/${id}`, { headers: CRED, signal: AbortSignal.timeout(10_000) });
    if (!r.ok) return null;
    const j = await r.json();
    return j?.data ?? j;                              // defensivo: a LI ora embrulha em {data}, ora não
  } catch { return null; }
}

const _idDeUri = u => String(u).replace(/\/+$/, '').split('/').pop();
const _tamanho = o => {                               // igual ao painel (app-gestao.js:54-59)
  const m = String(o?.nome || '').match(/Tamanho:\s*(.+)$/i);
  if (m) return m[1].trim().toUpperCase();
  const s = String(o?.sku || ''); const i = s.lastIndexOf('-');
  return i >= 0 ? s.slice(i + 1).toUpperCase() : 'ÚNICO';
};
// preço de VENDA: o promocional é o que o cliente PAGA; só cai no cheio quando não há promoção.
// preco_promocional vem null sem promoção (LI, confirmado ao vivo 2026-07-20); o guard > 0 evita
// cotar R$0 se a API mandar 0. Anunciar o cheio numa peça em promoção é oferta enganosa (CDC
// art. 30) — era o que acontecia com a precedência invertida (121).
// ponytail: não trata promocional >= cheio (promoção que "encarece" não existe); guard > 0 basta.
export const _preco = o => {
  const promo = Number(o?.preco_promocional);
  return promo > 0 ? promo : (o?.preco_cheio ?? null);
};

// cache curto por id: numa conversa o cliente volta na MESMA peça vários turnos, e cada
// pecaViva = 5-9 GETs na LI (~100/min de teto). Sem isso, refetch a cada mensagem estoura o
// rate-limit → produtoLI devolve null → o bot "não acha" peça que existe. TTL curto: estoque
// pode mudar, 60s é fresco o bastante. ponytail: só cacheia sucesso; null re-tenta no próximo turno.
const _cachePeca = new Map();
const PECA_TTL_MS = Number(process.env.BOT_PECA_TTL_MS || 60_000);

// dado o id do PAI, monta {nome, url, grade:[{tamanho, estoque, preco}]} ao vivo. null se falhar.
export async function pecaViva(id) {
  const c = _cachePeca.get(String(id));
  if (c && c.expira > Date.now()) return c.valor;
  const valor = await _pecaVivaBusca(id);
  if (valor) _cachePeca.set(String(id), { valor, expira: Date.now() + PECA_TTL_MS });
  return valor;
}

async function _pecaVivaBusca(id) {
  const pai = await produtoLI(id);
  if (!pai) return null;
  const url = pai.apelido ? LOJA_URL + pai.apelido : null;
  const filhos = (pai.filhos || []).map(_idDeUri);
  const grade = [];
  if (filhos.length) {
    for (const cid of filhos) {                       // sequencial = espaçamento natural (rate-limit da LI)
      const c = await produtoLI(cid);
      if (!c) continue;
      grade.push({ tamanho: _tamanho(c), estoque: await estoqueDe(cid, CRED), preco: _preco(c) });
    }
  } else {                                            // produto sem variação (boné/sacola)
    grade.push({ tamanho: 'ÚNICO', estoque: await estoqueDe(id, CRED), preco: _preco(pai) });
  }
  return { nome: pai.nome, url, grade };
}
