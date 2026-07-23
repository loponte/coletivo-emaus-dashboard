// O bot reconhece o que está ATIVO no site lendo o SITEMAP DE PRODUTO — não um arquivo
// local que envelhece. Verificado ao vivo 2026-07-22: /sitemap/product-N.xml, `lastmod`
// do dia, 300 <loc> por página, cada <loc> é o slug/URL do produto. Uma peça some do
// sitemap no instante em que é desativada — é a verdade da vitrine. A página do produto
// traz o id numérico no HTML (/produto/<id>), então slug→id é 1 GET cacheável. (141)
import { logarAlto } from './log.js';

const SITEMAP_BASE = process.env.BOT_SITEMAP_URL || 'https://www.coletivoemaus.com/sitemap';
const LOJA_URL     = process.env.BOT_LOJA_URL     || 'https://www.coletivoemaus.com';
const UA = 'Mozilla/5.0';                                    // a LI devolve vazio pro UA do node
const TTL_MS = Number(process.env.BOT_SITEMAP_TTL_MS || 30 * 60_000);
const MAX_PAGINAS = 20;                                      // 300/página × 20 = 6000, folga sobre ~345 ativos

/** XML da listagem → array de URLs dos <loc>. Puro/testável. */
export function locsDoSitemap(xml) {
  return [...String(xml).matchAll(/<loc>\s*([^<]+?)\s*<\/loc>/gi)].map(m => m[1].trim());
}

/** URL absoluta do <loc> → slug (sem origin, sem '/' inicial). Entradas sem caminho
 *  (ex.: a home, `https://www.coletivoemaus.com`) devolvem '' e são descartadas. */
export function slugDeLoc(loc) {
  try { return new URL(loc).pathname.replace(/^\/+/, '').replace(/\/+$/, ''); }
  catch { return ''; }
}

async function _buscarXml(url) {
  const r = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(15_000) });
  if (!r.ok) return null;                                    // 403 (anti-bot) / 404 (fim) / 5xx
  return r.text();
}

let _cache = { valor: null, expira: 0 };

/** Slugs de TODOS os produtos ativos no site. `null` quando não deu pra saber
 *  (rede/formato) — o chamador cai no loja.json. Paginação SEQUENCIAL e espaçada de
 *  propósito: baternas páginas em rajada devolveu 403 anti-bot (medido 2026-07-22). */
export async function produtosDoSite() {
  if (Date.now() < _cache.expira && _cache.valor) return _cache.valor;
  try {
    const slugs = new Set();
    for (let pg = 1; pg <= MAX_PAGINAS; pg++) {
      const xml = await _buscarXml(`${SITEMAP_BASE}/product-${pg}.xml`);
      if (!xml) break;                                       // 403/404/erro = fim da paginação
      const achados = locsDoSitemap(xml).map(slugDeLoc).filter(Boolean);
      if (!achados.length) break;
      const antes = slugs.size;
      achados.forEach(s => slugs.add(s));
      if (slugs.size === antes) break;                       // página repetida → para
    }
    if (!slugs.size) throw new Error('sitemap sem produtos');
    const valor = [...slugs];
    _cache = { valor, expira: Date.now() + TTL_MS };
    return valor;
  } catch (e) {
    logarAlto({ evento: 'erro_sitemap', erro: String(e) });
    _cache = { valor: null, expira: Date.now() + 60_000 };   // não martela o site num erro
    return null;
  }
}

const _idPorSlug = new Map();

/** slug → id numérico do produto (lido do HTML da página, /produto/<id>). Cacheado
 *  pra sempre (id não muda). null se a página falhar. */
export async function resolverId(slug) {
  if (_idPorSlug.has(slug)) return _idPorSlug.get(slug);
  try {
    const r = await fetch(`${LOJA_URL}/${slug}`, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(15_000) });
    if (!r.ok) return null;
    const m = (await r.text()).match(/\/produto\/(\d{4,})/);
    const id = m ? m[1] : null;
    if (id) _idPorSlug.set(slug, id);
    return id;
  } catch (e) {
    logarAlto({ evento: 'erro_resolver_id', slug, erro: String(e) });
    return null;
  }
}

/** só para teste: zera os caches. */
export function _resetSitemap() { _cache = { valor: null, expira: 0 }; _idPorSlug.clear(); }
