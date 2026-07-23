// O OUTLET é a única promoção real e permanente da loja — e até aqui o bot negava que
// existisse ("não tenho promoção rolando agora", 2026-07-21), o que é falso e perde venda.
//
// POR QUE RASPAR A PÁGINA, e não a API: a Loja Integrada NÃO expõe quem é do outlet.
// Testado ao vivo em 21/07/2026: `produto?categoria=453723`, `?categorias=` e `?categoria__id=`
// devolvem os 15292 do catálogo inteiro (o filtro é ignorado), e NENHUM dos produtos que a
// página lista traz a categoria 453723 no campo `categorias` do próprio produto. A página
// pública é a única fonte que concorda com o que o cliente vê — então ela é a fonte.
//
// O RANKING vem do histórico de pedidos do painel (clientes.sqlite, alimentado pelo webhook),
// casando por SKU e não por nome: o nome do produto muda com o tempo e o histórico guarda o
// nome da época (a raglan heaven fire soma 62 por sku contra 41 por nome).
import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import fs from 'node:fs';
import { logarAlto } from './log.js';
import { ofertavel } from './catalogo_vivo.js';
import { produtosDoSite } from './sitemap.js';

const URL_OUTLET = process.env.BOT_OUTLET_URL || 'https://www.coletivoemaus.com/outlet';
const LOJA_JSON = process.env.BOT_LOJA_JSON ||
  path.join(import.meta.dirname, '..', '..', 'web', 'data', 'loja_catalogo.json');   // env p/ repo separado; fallback = monorepo, enxuto sem PII (142/145)
const CLIENTES_DB = process.env.BOT_CLIENTES_DB ||
  path.join(import.meta.dirname, '..', '..', 'collector', 'data', 'clientes.sqlite');

export const JANELA_DIAS = Number(process.env.BOT_OUTLET_JANELA_DIAS || 30);   // decisão do operador
const TTL_MS = Number(process.env.BOT_OUTLET_TTL_MS || 30 * 60_000);           // o outlet muda ~1×/semana
const MAX_PAGINAS = 12;                                                        // 82 peças ≈ 3 páginas

const _norm = s => (s || '').toUpperCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();

/** O cliente está perguntando o que tem em promoção?
 *  "desconto" de propósito NÃO entra: essa palavra é a pista do CUPOM (few-shot 7, "faz um
 *  precinho?") e desviar aquele fluxo pro outlet quebraria o caminho do lop10, que já é testado. */
const RE_PROMO = /\b(promo|promoc[aã]o|promoc[oõ]es|outlet|liquidac[aã]o|queima|sale|ofertas?)\b/i;
export const pedePromocao = texto => RE_PROMO.test(String(texto || ''));

/** HTML da listagem → nomes dos produtos. O tema da LI marca cada item com `nome-produto`;
 *  `--PRODUTO_NOME--` é o placeholder do template e nunca é peça. */
export function nomesDaPagina(html) {
  return [...String(html).matchAll(/class="nome-produto[^"]*"[^>]*>\s*([^<]+)/gi)]
    .map(m => m[1].replace(/&amp;/g, '&').replace(/&#39;/g, "'").trim())
    .filter(n => n && !n.includes('--PRODUTO_NOME--'));
}

async function rasparOutlet() {
  const nomes = [];
  for (let pg = 1; pg <= MAX_PAGINAS; pg++) {
    const r = await fetch(`${URL_OUTLET}?pagina=${pg}`, {
      headers: { 'User-Agent': 'Mozilla/5.0' },   // a LI devolve página vazia pro UA do node
      signal: AbortSignal.timeout(15_000),
    });
    if (!r.ok) break;
    const achados = nomesDaPagina(await r.text());
    if (!achados.length) break;                   // acabou a paginação
    const antes = nomes.length;
    nomes.push(...achados);
    if (new Set(nomes).size === antes) break;     // a LI ignorou `pagina` e repetiu — para aqui
  }
  return [...new Set(nomes)];
}

/** nomes do outlet → [{nome, sku}] só dos ATIVOS e COM ESTOQUE, usando o índice do painel
 *  (mesmo loja.json que o resto do bot já lê). Peça sem match ou inativa não é ofertável.
 *
 *  O filtro de esgotadas importa mais aqui do que parece: ranquear por venda faz subir ao topo
 *  justamente as que venderam bem E ACABARAM. Medido em 21/07/2026: 2 das 10 primeiras estavam
 *  zeradas, incluindo a #1 (good news caramelo). Oferecer peça esgotada como carro-chefe da
 *  promoção queima o turno.
 *  ponytail: o bucket `zerado` do painel é o top-20 POR VOLUME DE VENDA (loja_analyze.py:334),
 *  não a lista completa de esgotados — encaixe bom aqui porque este ranking também é por venda,
 *  mas uma esgotada de cauda longa ainda passa. Quando passa, o fluxo ao vivo resolve com
 *  honestidade ("tá esgotada" + link, few-shot 12). Se um dia incomodar, o upgrade é checar
 *  estoque ao vivo dos candidatos — custa ~6 GETs por peça, por isso não é o default. */
export function comSku(nomes, loja = JSON.parse(fs.readFileSync(LOJA_JSON, 'utf8'))) {
  const zerado = new Set((loja.estoque?.zerado || []).map(x => _norm(x.nome)));
  const por = new Map();
  for (const p of (loja.produtos_index || [])) {
    const k = _norm(p.nome);
    // ativo ganha do inativo quando o mesmo nome aparece duas vezes no índice
    if (!por.has(k) || (p.ativo && !por.get(k).ativo)) por.set(k, p);
  }
  return nomes.map(n => por.get(_norm(n)))
              // ofertavel(): peça de coleção situacional não entra na oferta (22/07, ver catalogo_vivo)
              .filter(p => p && p.ativo && p.sku && !zerado.has(_norm(p.nome)) && ofertavel(p.nome))
              .map(p => ({ nome: p.nome, sku: String(p.sku).toUpperCase() }));
}

/** sku do PAI → unidades vendidas na janela. O item guarda o sku da variação
 *  (`<sku_do_pai>-<tamanho>`), então soma por prefixo. Pedido cancelado não conta. */
export function vendasPorSku(dbPath = CLIENTES_DB) {
  const db = new DatabaseSync(dbPath, { readOnly: true });
  try {
    const linhas = db.prepare(`
      SELECT i.sku AS sku, SUM(i.quantidade) AS q
        FROM pedido_itens i JOIN pedidos p ON p.numero = i.pedido_numero
       WHERE p.cancelado = 0 AND p.data_criacao >= date('now', ?)
       GROUP BY i.sku`).all(`-${JANELA_DIAS} day`);
    const agg = new Map();
    for (const { sku, q } of linhas) {
      if (!sku) continue;
      const pai = String(sku).toUpperCase().replace(/-[^-]*$/, '');
      agg.set(pai, (agg.get(pai) || 0) + Number(q || 0));
    }
    return agg;
  } finally { db.close(); }
}

let _cache = { valor: [], expira: 0 };

/** As `max` peças do outlet que mais saíram na janela, em ordem. [] quando não dá pra saber —
 *  nesse caso o prompt não recebe o bloco e o bot segue como antes (nunca inventa outlet). */
export async function outletMaisVendidos(max = 10) {
  if (Date.now() < _cache.expira) return _cache.valor;
  try {
    const pecas = comSku(await rasparOutlet());
    if (!pecas.length) throw new Error('outlet sem peças ativas reconhecidas');
    // só o que segue vivo no site (o scrape do outlet tem cache de 30min). null = site
    // indisponível → não filtra (mantém o comportamento de hoje). (141)
    const assin = s => _norm(String(s).replace(/-/g, ' ')).split(/[^A-Z0-9]+/).filter(t => t.length >= 3).sort().join(' ');
    const vivos = await produtosDoSite();
    const setVivos = vivos && new Set(vivos.map(assin));
    const vendas = vendasPorSku();
    const valor = pecas
      .filter(p => !setVivos || setVivos.has(assin(p.nome)))
      .map(p => ({ nome: p.nome, q: vendas.get(p.sku) || 0 }))
      .sort((a, b) => b.q - a.q || a.nome.localeCompare(b.nome))   // desempate estável
      .slice(0, max)
      .map(p => p.nome);
    _cache = { valor, expira: Date.now() + TTL_MS };
    return valor;
  } catch (e) {
    logarAlto({ evento: 'erro_outlet', erro: String(e) });
    _cache = { valor: [], expira: Date.now() + 60_000 };   // não martela a loja num erro
    return [];
  }
}
