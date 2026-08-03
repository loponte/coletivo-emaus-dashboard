/* app-gestao.js — página Gestão (abas: Clientes · Vendas · Tráfego×Vendas · Produtos).
   Modelo Loja Integrada: produto-PAI (tipo "atributo") tem filhos = variações (tipo
   "atributo_opcao"), cada uma com sku/estoque/ativo/preço próprios. A aba Produtos mostra o
   produto principal e expande as variações no mesmo lugar — tudo SOMENTE LEITURA (Plano 051:
   o painel é espelho da Loja Integrada, não altera produto/estoque; escrita fica bloqueada no
   backend em api/loja_write.php). Lê via api/loja_proxy.php.
   Limitações da API LI: só filtra por ?ativo= e ?sku= (exato) — nome é IGNORADO. */

const GES_RO = (window.__ROLE === 'analitico' || window.__ROLE === 'social' || window.__ROLE === 'vendedor'); // somente leitura (o backend também bloqueia: loja_write.php exige admin/loja — vendedor NUNCA entra nessa lista, ver Plano 064/Current state)
// Plano 117: as abas saíram do topo e viraram itens da sidebar (montados pelo
// servidor em nav_script → window.__NAV). O front só precisa saber QUAL aba abrir:
// vem de ?tab= na URL. A lista e o filtro por papel agora vivem em inc/roles.php (GESTAO_TABS).
// 'processos' saiu em 2026-07-21: virou a página "Processos" (painel.php). Fora desta
// lista, ?tab=processos cai na aba padrão — o renderProcessos continua no arquivo,
// só inalcançável. Reativar: devolver 'processos' aqui E em roles.php (GESTAO_SUB/GESTAO_TABS).
const GES_TABS_VALIDAS = ['clientes', 'metas', 'trafego', 'produtos'];
const GES_TAB_PADRAO = (window.__ROLE === 'social') ? 'trafego'
                     : (window.__ROLE === 'vendedor') ? 'clientes' : 'clientes';
let GES_TAB = (() => {
  const t = new URLSearchParams(location.search).get('tab');
  return GES_TABS_VALIDAS.includes(t) ? t : GES_TAB_PADRAO;
})();
let LOJA = null;
let LOJA_MTIME = 0;       // ms — idade do snapshot loja.json (header X-Snapshot-Mtime, Plano 096)
let GA4 = null;           // cache do cruzamento tráfego×vendas (Plano 040)
let GA4_WIN = '30d';      // preset ativo da aba Tráfego: '7d' | '14d' | '30d' | 'custom' (plano 155)
let GA4_DE = null, GA4_ATE = null;   // usados só quando GA4_WIN === 'custom'
let GA4_CAT = null;       // ID do nó de categoria filtrado na aba Tráfego (plano 157; era nome de balde)
let GA4_CAT_ABERTA = null;// ID da categoria-mãe expandida (só uma por vez)
const LOJA_URL = 'https://www.coletivoemaus.com';  // SEM www o site não carrega (operador, 2026-07-06)

// Links pro painel da Loja Integrada (portado de app-loja.js — Planos 029/030). Só linka id numérico.
const LI_BASE = 'https://app.lojaintegrada.com.br/painel';
const cliUrl = (id) => /^\d+$/.test(String(id || '')) ? `${LI_BASE}/cliente/${id}/detalhar` : null;
const liLink = (url, html) => url ? `<a href="${url}" target="_blank" rel="noopener" class="hover:text-brand-cyan underline-offset-2 hover:underline">${html}</a>` : html;

/* ---------- helpers ---------- */
/* Chip de estado. O preenchimento é MUITO leve de propósito (plano 154): a 13% de
   opacidade, texto e fundo da mesma cor davam 3,9:1 em 11px — medido no navegador.
   A 6% o texto volta a passar 4,5:1 e o chip continua lendo como chip, porque a
   borda é que o delimita. */
function gesTag(text, hex) {
  return `<span class="inline-flex items-center whitespace-nowrap px-2 py-0.5 rounded-full text-[11px] font-semibold" style="background:${hex}0f;color:${hex};border:1px solid ${hex}59">${esc(text)}</span>`;
}
// nome "CAMISETA X Tamanho:P" → "CAMISETA X" (nome do pai)
function baseName(nome) { return String(nome || '').replace(/\s*Tamanho:.*$/i, '').trim(); }
// nome utilizável (lista vem com nome vazio em variações)
function prodNome(o) {
  const n = baseName(o.nome);
  if (n) return n;
  const ap = (o.apelido || '').replace(/^\//, '').replace(/-/g, ' ').trim();
  return ap || o.sku || ('produto ' + o.id);
}
// SKU base: tira o sufixo de grade (-p, -m, -gg, -xg, -pp…)
function baseSku(sku) { return String(sku || '').replace(/-[a-z0-9]{1,3}$/i, ''); }
// rótulo de tamanho da variação (do nome "Tamanho:X" ou do sufixo do sku)
function sizeLabel(o) {
  const m = String(o.nome || '').match(/Tamanho:\s*(.+)$/i);
  if (m) return m[1].trim();
  const s = String(o.sku || ''); const i = s.lastIndexOf('-');
  return i >= 0 ? s.slice(i + 1).toUpperCase() : '—';
}
function qtdDe(o) { const q = o.quantidade_disponivel != null ? o.quantidade_disponivel : (o.estoque_quantidade != null ? o.estoque_quantidade : o.quantidade); return q != null ? q : null; }

function postWrite(body) {
  // funil único de escrita — todo write da página passa por aqui (guard num lugar só; Plano 032 refina a UI)
  if (GES_RO) {
    alert('Seu papel é somente leitura — alterações são feitas pelos papéis admin/loja.');
    return Promise.resolve({ ok: false, error: 'somente leitura', status: 403 });
  }
  return fetch('api/loja_write.php', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...body, csrf: window.__CSRF }) })
    .then((r) => r.json()).catch(() => null);
}
async function lojaProxy(path) {
  const r = await fetch('api/loja_proxy.php?path=' + encodeURIComponent(path), { cache: 'no-store' });
  return r.json();
}
function flash(node, ok) {
  node.style.transition = 'background .4s';
  node.style.background = ok ? 'rgba(16,185,129,.18)' : 'rgba(239,68,68,.18)';
  setTimeout(() => { node.style.background = ''; }, 1200);
}
// busca um produto pelo SKU exato (a LI não filtra por nome)
async function produtoPorSku(sku) {
  const j = await lojaProxy('produto/?sku=' + encodeURIComponent(sku) + '&limit=1');
  return (j && j.data && j.data.objects && j.data.objects[0]) || null;
}
// busca por NOME/sku no índice do snapshot (a API da LI não filtra por nome) — só principais
function buscarIndice(q, limit) {
  q = (q || '').trim().toLowerCase();
  const idx = (LOJA && LOJA.produtos_index) || [];
  if (!q) return [];
  const out = [];
  for (const e of idx) {
    if (((e.nome || '') + ' ' + (e.sku || '')).toLowerCase().includes(q)) { out.push(e); if (out.length >= (limit || 60)) break; }
  }
  return out;
}
function idxToEstoqueParent(e) {
  return { baseSku: baseSku(e.sku) || e.sku, nome: e.nome, sku: e.sku, filhosSnap: [{ produto_id: String(e.id), sku: e.sku, nome: e.nome, estoque: null }] };
}
/* Ícone de link do produto (pedido do operador, 27/07): ATIVO abre a página no SITE,
   INATIVO abre o cadastro na LI. Quem DECIDE é o servidor (`produto_link()` em inc/util.php)
   e manda pronto em `link`; sem ele cai no cadastro da LI, como era antes.
   Ícone SEPARADO em vez de linkar o nome de propósito: o nome é o botão que EXPANDE o estoque
   por tamanho, e transformá-lo em link mataria essa função. Mesmo idioma do link de cliente. */
function prodLinkIcone(p) {
  const href = (p && p.link) || (/^\d+$/.test(String(p && p.produto_id || ''))
    ? `${LI_BASE}/catalogo/produto/${p.produto_id}/editar` : null);
  if (!href) return '';
  const titulo = p.ativo ? 'Abrir no site' : 'Abrir cadastro na Loja Integrada';
  return `<a href="${href}" target="_blank" rel="noopener noreferrer" title="${titulo}"
    class="shrink-0 p-1 rounded hover:bg-ink-700/40" aria-label="${titulo}"
    ><i data-lucide="external-link" class="w-3.5 h-3.5 text-slate-500 hover:text-brand-cyan"></i></a>`;
}

function idxToProdutoRow(e) {
  // `link` vem do api/produtos.php (índice ao vivo); undefined quando a linha veio do snapshot.
  return { produto_id: String(e.id), nome: e.nome, sku: e.sku, ativo: !!e.ativo,
           link: e.link || null, comVariacao: true, filhos: [] };
}
// como idxToProdutoRow, mas confirma 'ativo' ao vivo — o índice (produtos_index) é
// snapshot do catálogo cacheado por até 7 dias no collector (CATALOG_TTL_DAYS), e o
// status pode ter mudado desde a última sincronização.
// Plano 152: quando o índice JÁ vem da tabela mantida pelo Webhook Produtos, o 'ativo' é de
// tempo real e a confirmação por SKU deixa de fazer sentido — é UMA chamada à API da LI POR
// PRODUTO, o que também custava rate-limit. Só o caminho do snapshot ainda paga isso.
async function idxToProdutoRowLive(e) {
  const row = idxToProdutoRow(e);
  if (INDICE_VIVO) return row;
  const o = await produtoPorSku(e.sku).catch(() => null);
  if (o) row.ativo = !!o.ativo;
  return row;
}

/* Índice de produtos: prefere a tabela do host (Webhook Produtos, tempo real) ao
   `produtos_index` do snapshot, que o próprio comentário acima descreve como velho.
   Formato é drop-in: as linhas trazem {id, nome, sku, ativo} com os mesmos nomes.
   `incluir_inativo=1` porque esta aba MOSTRA o status — filtrar inativo aqui esconderia
   produto da busca. Falha = fica com o snapshot, sem quebrar a aba. (Plano 152) */
let INDICE_VIVO = false;
async function sobreporIndiceVivo() {
  try {
    // ?indice=1 = modo enxuto (4 campos, só produto principal, mesma faxina do
    // produtos_index). Sem ele o endpoint devolvia 15.294 linhas × 14 campos = 4,36 MB
    // por carregamento de página; com ele são 260 KB.
    const r = await fetch('api/produtos.php?indice=1&incluir_inativo=1', { cache: 'no-store' });
    if (!r.ok) return;
    const j = await r.json();
    if (!j || !j.ok || !Array.isArray(j.produtos) || !j.produtos.length) return;
    if (!LOJA) LOJA = { status: 'ok' };
    LOJA.produtos_index = j.produtos;
    LOJA.produtos_index_fonte = { fonte: j.fonte, generated_at: j.generated_at };
    INDICE_VIVO = true;
    /* O selo de frescor tem que medir a fonte QUE ESTÁ EM USO. Deixar o LOJA_MTIME do
       snapshot aqui faria o painel anunciar "catálogo de 3d atrás" com índice de tempo
       real na tela — mentira na direção pior (o operador desconfia de dado bom). */
    const t = j.generated_at ? Date.parse(j.generated_at) : 0;
    if (t) LOJA_MTIME = t;
  } catch (_) { /* fica com o snapshot */ }
}
// variações (filhos) de um produto-pai: fetch de cada filho em paralelo
async function fetchVariacoes(parentObj) {
  const uris = (parentObj && parentObj.filhos) || [];
  const res = await Promise.all(uris.map((uri) => {
    const id = String(uri).split('/').filter(Boolean).pop();
    return lojaProxy('produto/' + id).then((j) => (j && j.data) || null).catch(() => null);
  }));
  // estoque ao vivo de cada filho (produto_estoque/<id>)
  const withStock = await Promise.all(res.filter(Boolean).map(async (o) => {
    const e = await lojaProxy('produto_estoque/' + o.id).then((j) => (j && j.data) || null).catch(() => null);
    return { ...o, _qtd: e ? qtdDe(e) : qtdDe(o) };
  }));
  return withStock;
}

async function boot() {
  buildTopNav('gestao:' + GES_TAB);
  bindShellControls();
  applyTheme(currentTheme(), false);
  loadIdentity();
  try {
    const r = await fetch('api/data.php?f=loja', { cache: 'no-store' });
    if (r.ok) { LOJA = await r.json(); LOJA_MTIME = Number(r.headers.get('X-Snapshot-Mtime') || 0) * 1000; }
  } catch (_) {}
  await sobreporIndiceVivo();
  scaffold();
  renderTab();
  lucide.createIcons();
}

// Plano 117: a aba ativa agora é marcada na SIDEBAR (buildTopNav), não em botões do topo.
function setGesTab(k) {
  GES_TAB = k;
  renderTab();
}

function scaffold() {
  $('content').innerHTML = `<div id="ges-body" class="mt-2"></div>`;
}
function renderTab() {
  if (GES_TAB === 'clientes') return renderClientes();
  if (GES_TAB === 'metas') return renderMetas();
  if (GES_TAB === 'trafego') return renderTrafego();
  if (GES_TAB === 'produtos') return renderProdutos();
  if (GES_TAB === 'processos') return renderProcessos();
}

/* ====================== METAS (Plano 069) — Sistema de Metas determinístico (api/metas.php).
   3 sub-abas: Metas (dia/semana/mês vs realizado) · Top clientes (10/15/20) · Perfil do cliente
   (ticket médio geral/estado/cidade). UM fetch em api/metas.php (cacheado em METAS_DATA); Top
   clientes reusa api/clientes.php?recorte=top&n=. O front NUNCA soma receita — só divide a meta e
   compara com o realizado do endpoint (que já exclui cancelado/pendente/estorno). ====================== */
let METAS_DATA = null;        // cache do fetch único de api/metas.php
let METAS_SUB = 'metas';      // metas | top | perfil | cupons
let METAS_TOP_N = 20;         // toggle Top clientes (default 20)
const METAS_KEY = 'emaus-meta-anual';   // override manual da meta anual (por operador, localStorage)
const METAS_SEM_MES = 4.345;  // semanas médias por mês
let CUP_JAN = '30d';           // preset da sub-aba Cupons: '7d' | '14d' | '30d' | 'custom' (plano 155)
let CUP_DATA = null;           // cache do fetch de api/cupons.php — PRÓPRIO, fora de METAS_DATA (trocar janela refaz o fetch)
let CUP_DE = null, CUP_ATE = null;   // Plano 119: usados só quando CUP_JAN === 'custom'

const metaAnualBase = () => (METAS_DATA ? (METAS_DATA.meta_anual_base || 0) : 0);
function metaAnualOverride() { const v = parseFloat(localStorage.getItem(METAS_KEY) || ''); return (isFinite(v) && v > 0) ? v : null; }
const metaAnual = () => (metaAnualOverride() ?? metaAnualBase());

async function renderMetas() {
  $('ges-body').innerHTML = `
    <div class="card rounded-2xl p-4">
      <div class="flex items-center gap-2 mb-3">
        <i data-lucide="target" class="w-4 h-4 text-brand-blue"></i>
        <h3 class="font-display font-semibold text-white text-sm">Metas</h3>
        <span class="text-[11px] text-slate-500">· números do banco, sem IA — só faturamento pago</span>
      </div>
      <div class="flex gap-1 flex-wrap">
        <button data-msub="metas"  class="msub-btn min-h-11 cursor-pointer px-3 py-1.5 text-sm rounded-lg text-slate-400">Metas</button>
        <button data-msub="top"    class="msub-btn min-h-11 cursor-pointer px-3 py-1.5 text-sm rounded-lg text-slate-400">Top clientes</button>
        <button data-msub="perfil" class="msub-btn min-h-11 cursor-pointer px-3 py-1.5 text-sm rounded-lg text-slate-400">Perfil do cliente</button>
        <button data-msub="cupons" class="msub-btn min-h-11 cursor-pointer px-3 py-1.5 text-sm rounded-lg text-slate-400">Cupons</button>
      </div>
    </div>
    <div id="metas-body" class="mt-3"></div>`;
  document.querySelectorAll('.msub-btn').forEach((b) => b.addEventListener('click', () => { METAS_SUB = b.dataset.msub; paintMetasSubBtns(); drawMetasSub(); }));
  paintMetasSubBtns();
  lucide.createIcons();

  if (METAS_DATA) { drawMetasSub(); return; }
  $('metas-body').innerHTML = '<p class="text-sm text-slate-500 py-3">Carregando…</p>';
  const j = await fetch('api/metas.php', { cache: 'no-store' }).then((r) => r.json()).catch(() => null);
  if (GES_TAB !== 'metas' || !$('metas-body')) return;   // trocou de aba enquanto carregava
  if (!j || j.ok === false) {
    const awaiting = j && j.status === 'awaiting';
    $('metas-body').innerHTML = `<div class="card rounded-2xl p-4"><p class="text-sm ${awaiting ? 'text-slate-500' : 'text-brand-red'} py-2">${awaiting ? 'Banco de clientes ainda não publicado no servidor.' : 'Não consegui carregar as metas agora.'}</p></div>`;
    return;
  }
  METAS_DATA = j;
  drawMetasSub();
}

function paintMetasSubBtns() {
  document.querySelectorAll('.msub-btn').forEach((x) => {
    const on = x.dataset.msub === METAS_SUB;
    x.classList.toggle('bg-brand-blue', on); x.classList.toggle('text-white', on); x.classList.toggle('text-slate-400', !on);
  });
}

function drawMetasSub() {
  if (METAS_SUB === 'top') return metasSubTop();
  if (METAS_SUB === 'perfil') return metasSubPerfil();
  if (METAS_SUB === 'cupons') return metasSubCupons();
  return metasSubMetas();
}

// selo adiantado/atrasado: compara realizado com a fatia da meta esperada até agora (pró-rata).
function metaSelo(realizado, esperado) {
  const diff = realizado - esperado;
  const pct = esperado > 0 ? (diff / esperado * 100) : 0;
  const ok = diff >= 0;
  const cor = ok ? C.green : (realizado >= esperado * 0.9 ? C.amber : C.red);
  const sinal = diff >= 0 ? '+' : '−';
  return gesTag(`${ok ? 'adiantado' : 'atrasado'} ${sinal}${brl(Math.abs(diff))} · ${sinal}${Math.abs(pct).toFixed(0)}%`, cor);
}

function metaCard(titulo, meta, realizado, esperado, contexto) {
  return `<div class="card rounded-2xl p-4">
    <div class="text-[11px] uppercase tracking-wide text-slate-500 mb-1">${esc(titulo)}</div>
    <div class="text-2xl font-display font-semibold text-white tnum">${brl(realizado)}</div>
    <div class="text-[12px] text-slate-400 mt-0.5">meta ${brl(meta)}${contexto ? ' · ' + esc(contexto) : ''}</div>
    <div class="mt-2">${metaSelo(realizado, esperado)}</div>
  </div>`;
}

function metasSubMetas() {
  const d = METAS_DATA, rz = d.realizado;
  const diasMes = rz.dias_no_mes || 30, diaMes = rz.dia_do_mes || 1;
  const anual = metaAnual();
  const mMes = anual / 12, mSem = mMes / METAS_SEM_MES, mDia = mMes / diasMes;
  // pró-rata até agora: mês = dia_do_mes/dias_no_mes; semana = dia da semana (seg→dom) /7; dia = meta cheia.
  const diaSemana = ((new Date().getDay() + 6) % 7) + 1;   // seg=1 … dom=7
  const espMes = mMes * (diaMes / diasMes);
  const espSem = mSem * (diaSemana / 7);
  const espDia = mDia;

  // série anual em barras CSS (gestao.php não carrega Chart.js — mkChart quebraria).
  const anos = d.serie_anual || [];
  const maxRec = Math.max(1, ...anos.map((a) => a.receita));
  const barras = anos.map((a) => `<div class="flex items-center gap-2 text-[12px]">
      <span class="w-10 shrink-0 text-slate-400 tnum">${esc(a.ano)}</span>
      <div class="flex-1 min-w-0 bg-ink-700/60 rounded"><div class="h-4 rounded bg-brand-blue" style="width:${Math.max(2, a.receita / maxRec * 100)}%"></div></div>
      <span class="w-24 shrink-0 text-right text-slate-300 tnum">${brl(a.receita)}</span>
    </div>`).join('');

  const ovr = metaAnualOverride();
  $('metas-body').innerHTML = `
    <div class="card rounded-2xl p-4 mb-3 border border-brand-blue/25">
      <div class="flex flex-wrap items-center gap-2">
        <label class="text-sm text-slate-300">Meta anual (R$)</label>
        <input id="meta-anual-in" type="number" min="0" step="1000" value="${ovr != null ? ovr : ''}" placeholder="${nf(metaAnualBase())}" class="w-40 bg-ink-700/60 border border-line rounded-lg px-2.5 py-1.5 text-sm text-white outline-none focus:border-brand-blue">
        <button id="meta-anual-reset" class="cursor-pointer px-3 py-1.5 rounded-lg text-slate-400 hover:text-white text-sm">usar base (últimos 12 meses)</button>
        <span class="text-[11px] text-slate-500">base derivada: ${brl(metaAnualBase())}/ano · usando ${brl(anual)}</span>
      </div>
    </div>
    <div class="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-3">
      ${metaCard('Hoje', mDia, rz.dia.receita, espDia, `${nf(rz.dia.pedidos)} pedidos`)}
      ${metaCard('Esta semana', mSem, rz.semana.receita, espSem, `${nf(rz.semana.pedidos)} pedidos`)}
      ${metaCard('Este mês', mMes, rz.mes.receita, espMes, `dia ${diaMes}/${diasMes} · ${nf(rz.mes.pedidos)} pedidos`)}
    </div>
    <div class="card rounded-2xl p-4 mb-3">
      <div class="text-[11px] uppercase tracking-wide text-slate-500 mb-1">Como a meta se divide</div>
      <p class="text-sm text-slate-300">Meta anual ${brl(anual)} ÷ 12 = <strong class="text-white">${brl(mMes)}/mês</strong> · ÷ ${METAS_SEM_MES} = <strong class="text-white">${brl(mSem)}/semana</strong> · ÷ ${diasMes} dias = <strong class="text-white">${brl(mDia)}/dia</strong>.</p>
      <p class="text-[12px] text-slate-500 mt-1">O selo compara o realizado com a fatia da meta esperada até agora (mês: dia ${diaMes} de ${diasMes}; a meta do dia é o alvo cheio do dia corrente).</p>
    </div>
    <div class="card rounded-2xl p-4 mb-3">
      <div class="flex items-center gap-2 mb-2"><i data-lucide="bar-chart-3" class="w-4 h-4 text-brand-blue"></i><h4 class="font-display font-semibold text-white text-sm">Faturamento por ano (média do ano)</h4></div>
      <div class="space-y-1.5">${barras || '<p class="text-sm text-slate-500">Sem dados.</p>'}</div>
    </div>
    <div class="card rounded-2xl p-4">
      <div class="text-[11px] uppercase tracking-wide text-slate-500 mb-1">Contexto de sazonalidade</div>
      <p class="text-sm text-slate-300">Out/Nov/Dez são os meses fortes; Jan/Fev os mais fracos. Dentro do mês, a 1ª dezena (dias 1–10) costuma vender mais que a 2ª (11–20), e essa mais que a 3ª (21–30). Considere isso ao ler o "atrasado" no começo do mês.</p>
    </div>`;
  const inp = $('meta-anual-in');
  inp.addEventListener('change', () => {
    const v = parseFloat(inp.value);
    if (isFinite(v) && v > 0) localStorage.setItem(METAS_KEY, String(Math.round(v)));
    else localStorage.removeItem(METAS_KEY);
    metasSubMetas();
  });
  $('meta-anual-reset').addEventListener('click', () => { localStorage.removeItem(METAS_KEY); metasSubMetas(); });
  lucide.createIcons();
}

function metasSubTop() {
  $('metas-body').innerHTML = `
    <div class="card rounded-2xl p-4">
      <div class="flex items-center gap-2 mb-3">
        <i data-lucide="trophy" class="w-4 h-4 text-brand-amber"></i>
        <h4 class="font-display font-semibold text-white text-sm">Top clientes — quem mais gastou</h4>
        <span class="ml-auto flex gap-1">
          ${[10, 15, 20].map((n) => `<button data-topn="${n}" class="topn-btn cursor-pointer px-3 py-1 text-sm rounded-lg text-slate-400">${n}</button>`).join('')}
        </span>
      </div>
      <div id="metas-top-table"><p class="text-sm text-slate-500 py-2">Carregando…</p></div>
    </div>`;
  document.querySelectorAll('.topn-btn').forEach((b) => b.addEventListener('click', () => { METAS_TOP_N = +b.dataset.topn; paintTopNBtns(); fetchMetasTop(); }));
  paintTopNBtns();
  lucide.createIcons();
  fetchMetasTop();
}

function paintTopNBtns() {
  document.querySelectorAll('.topn-btn').forEach((x) => {
    const on = +x.dataset.topn === METAS_TOP_N;
    x.classList.toggle('bg-brand-blue', on); x.classList.toggle('text-white', on); x.classList.toggle('text-slate-400', !on);
  });
}

async function fetchMetasTop() {
  const box = $('metas-top-table'); if (!box) return;
  const j = await fetch(`api/clientes.php?recorte=top&n=${METAS_TOP_N}&sort=total_gasto&dir=desc`, { cache: 'no-store' }).then((r) => r.json()).catch(() => null);
  if (!box.isConnected) return;
  if (!j || j.ok === false) { box.innerHTML = '<p class="text-sm text-slate-500 py-2">Não consegui carregar agora.</p>'; return; }
  const rows = j.rows || [];
  if (!rows.length) { box.innerHTML = '<p class="text-sm text-slate-500 py-2">Sem dados suficientes.</p>'; return; }
  const body = rows.map((c, i) => `<tr class="border-t border-line">
    <td class="py-2 pr-3 text-slate-500 tnum text-right">${i + 1}</td>
    <td class="py-2 pr-4 text-white min-w-0"><div class="min-w-0">${esc(c.nome || '—')}${c.email ? `<br><span class="text-[11px] text-slate-500">${esc(c.email)}</span>` : ''}</div></td>
    <td class="py-2 pr-4 text-slate-400">${esc([c.cidade, c.estado].filter(Boolean).join(' / ') || '—')}</td>
    <td class="py-2 pr-4 text-slate-300 tnum">${nf(c.total_pedidos)}</td>
    <td class="py-2 text-slate-300 tnum whitespace-nowrap">${brl(c.total_gasto)}</td></tr>`).join('');
  box.innerHTML = `<div class="overflow-x-auto"><table class="w-full text-sm">
    <thead><tr class="text-left text-[11px] uppercase tracking-wide text-slate-500">
      <th class="pb-2 pr-3 font-medium text-right">#</th><th class="pb-2 pr-4 font-medium">Cliente</th>
      <th class="pb-2 pr-4 font-medium">Local</th><th class="pb-2 pr-4 font-medium">Pedidos</th>
      <th class="pb-2 font-medium">Total gasto</th></tr></thead><tbody>${body}</tbody></table></div>`;
}

function metasSubPerfil() {
  const t = METAS_DATA.ticket_medio, g = t.geral;
  const estRows = (t.por_estado || []).map((e) => `<tr class="border-t border-line">
    <td class="py-2 pr-4 text-white">${esc(e.estado)}</td>
    <td class="py-2 pr-4 text-slate-300 tnum whitespace-nowrap">${brl(e.ticket)}</td>
    <td class="py-2 pr-4 text-slate-300 tnum">${nf(e.pedidos)}</td>
    <td class="py-2 text-slate-400 tnum whitespace-nowrap">${brl(e.receita)}</td></tr>`).join('');
  const cidRows = (t.por_cidade || []).map((c) => `<tr class="border-t border-line">
    <td class="py-2 pr-4 text-white">${esc(c.cidade)}${c.estado ? ` <span class="text-slate-500">/ ${esc(c.estado)}</span>` : ''}</td>
    <td class="py-2 pr-4 text-slate-300 tnum whitespace-nowrap">${brl(c.ticket)}</td>
    <td class="py-2 text-slate-300 tnum">${nf(c.pedidos)}</td></tr>`).join('');

  $('metas-body').innerHTML = `
    <div class="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-3">
      <div class="card rounded-2xl p-4"><div class="text-[11px] uppercase tracking-wide text-slate-500 mb-1">Ticket médio geral</div><div class="text-2xl font-display font-semibold text-white tnum">${brl(g.ticket)}</div></div>
      <div class="card rounded-2xl p-4"><div class="text-[11px] uppercase tracking-wide text-slate-500 mb-1">Pedidos pagos</div><div class="text-2xl font-display font-semibold text-white tnum">${nf(g.pedidos)}</div></div>
      <div class="card rounded-2xl p-4"><div class="text-[11px] uppercase tracking-wide text-slate-500 mb-1">Faturamento total</div><div class="text-2xl font-display font-semibold text-white tnum">${brl(g.receita)}</div></div>
    </div>
    <p class="text-[12px] text-slate-500 mb-3">ticket médio = faturamento pago ÷ nº de pedidos pagos (exclui cancelado e pendente).</p>
    <div class="grid grid-cols-1 lg:grid-cols-2 gap-3">
      <div class="card rounded-2xl p-4">
        <h4 class="font-display font-semibold text-white text-sm mb-2">Por estado</h4>
        <div class="overflow-x-auto"><table class="w-full text-sm">
          <thead><tr class="text-left text-[11px] uppercase tracking-wide text-slate-500"><th class="pb-2 pr-4 font-medium">UF</th><th class="pb-2 pr-4 font-medium">Ticket médio</th><th class="pb-2 pr-4 font-medium">Pedidos</th><th class="pb-2 font-medium">Faturamento</th></tr></thead>
          <tbody>${estRows || '<tr><td class="py-2 text-slate-500" colspan="4">Sem dados.</td></tr>'}</tbody></table></div>
      </div>
      <div class="card rounded-2xl p-4">
        <h4 class="font-display font-semibold text-white text-sm mb-2">Por cidade (top 30)</h4>
        <div class="overflow-x-auto"><table class="w-full text-sm">
          <thead><tr class="text-left text-[11px] uppercase tracking-wide text-slate-500"><th class="pb-2 pr-4 font-medium">Cidade / UF</th><th class="pb-2 pr-4 font-medium">Ticket médio</th><th class="pb-2 font-medium">Pedidos</th></tr></thead>
          <tbody>${cidRows || '<tr><td class="py-2 text-slate-500" colspan="3">Sem dados.</td></tr>'}</tbody></table></div>
      </div>
    </div>`;
  lucide.createIcons();
}

/* ---- Cupons (Plano 070): cupons mais usados + rank de influenciadores (api/cupons.php).
   Estado PRÓPRIO (CUP_JAN/CUP_DATA), fora de METAS_DATA — trocar a janela refaz o fetch.
   FRONTEIRA DE DADOS: cupom só existe nos pedidos onde origem <> 'seed' — o ranking cobre
   2013-2020 (backfill) e 05/04/2026 em diante; os pedidos importados de planilha (2021 a
   04/2026) NÃO têm cupom registrado (ver api/cupons.php e Plano 070 §0.1). */
function metasSubCupons() {
  fetchCupons();
}

async function fetchCupons() {
  const box = $('metas-body'); if (!box) return;
  const jan = CUP_JAN, cde = CUP_DE, cate = CUP_ATE;
  box.innerHTML = '<p class="text-sm text-slate-500 py-3">Carregando…</p>';
  /* O componente fala '7d'/'14d'/'30d'; api/cupons.php fala '7'/'14'/'30'.
     A tradução é AQUI, na borda — cupons.php é lido por mais de um caminho e
     mudar o vocabulário dele seria mudar contrato por conveniência de tela. */
  const janelaApi = String(jan).replace(/d$/, '');
  const qs = (jan === 'custom' && cde && cate)
    ? `de=${encodeURIComponent(cde)}&ate=${encodeURIComponent(cate)}`
    : `janela=${encodeURIComponent(janelaApi)}`;
  const j = await fetch(`api/cupons.php?${qs}`, { cache: 'no-store' }).then((r) => r.json()).catch(() => null);
  // guarda de corrida: o await volta depois de trocar de aba/janela (idioma de :204 e :333)
  // Plano 119: as datas entram na guarda — trocar só o intervalo também invalida a resposta.
  if (GES_TAB !== 'metas' || METAS_SUB !== 'cupons' || jan !== CUP_JAN
      || cde !== CUP_DE || cate !== CUP_ATE || !box.isConnected) return;
  if (!j || j.ok === false) {
    const awaiting = j && j.status === 'awaiting';
    box.innerHTML = `<div class="card rounded-2xl p-4"><p class="text-sm ${awaiting ? 'text-slate-500' : 'text-brand-red'} py-2">${awaiting ? 'Banco de clientes ainda não publicado no servidor.' : 'Não consegui carregar os cupons agora.'}</p></div>`;
    return;
  }
  CUP_DATA = j;
  drawCupons();
}

// ponytail: sem paintCwinBtns() separada — fetchCupons() (código do Plano 070) reescreve
// #metas-body inteiro a cada troca de janela (mesmo idioma de metasSubMetas()), então o
// estado ativo do botão já sai certo no template de drawCupons() abaixo.

// Chip de um cupom dentro da linha do influenciador — carrega o estado (usos + alerta).
function cupChip(c) {
  return gesTag(`${esc(c.codigo)} · ${nf(c.usos)} uso${c.usos === 1 ? '' : 's'}`, c.alerta ? C.red : C.slate);
}

function rankBarra(receita, maxRec) {
  // O piso de 2% só vale QUEM FATUROU: ele existe p/ a barra não sumir numa receita
  // pequena, mas aplicado a receita 0 pintaria um segmento azul para as ~24 pessoas
  // com R$ 0,00 (a maior parte da tabela em 30d). Faturou 0 = barra 0; o trilho
  // (bg-brand-blue/15) continua lá, mostrando "tem barra aqui, está vazia".
  const pct = receita > 0 ? Math.max(2, receita / maxRec * 100) : 0;
  return `<div class="h-2 rounded bg-brand-blue/15"><div class="h-2 rounded bg-brand-blue" style="width:${pct}%"></div></div>`;
}

function drawCupons() {
  const box = $('metas-body'); if (!box) return;
  const d = CUP_DATA;
  const alertas = d.alertas || [];
  const rank = d.rank_influenciadores || [];
  const cupons = d.cupons || [];
  // separa quem vendeu (payload já vem ordenado por receita desc — só cortamos nos 10
  // primeiros) de quem ainda não vendeu (sem corte, vira o bloco "Ainda sem venda" abaixo).
  const venderam = rank.filter((r) => r.receita > 0).slice(0, 10);
  const semVenda = rank.filter((r) => r.receita === 0);
  const maxRec = Math.max(1, ...venderam.map((r) => r.receita || 0));   // o mesmo Math.max(1,…) de :259 — guarda contra maxRec=0 (NaN%)

  /* Plano 155: um componente só. O 'Tudo' saiu do seletor (decisão do operador),
     então o campo "de" nasce no PRIMEIRO USO de cupom que o banco conhece — sem
     isso, "ver desde o começo" viraria adivinhar em que ano a série começa. */
  const cupPeriodo = periodoControl({
    id: 'cup', valor: CUP_JAN, modo: 'exato',
    de: CUP_DE || d.primeiro_uso || d.de, ate: CUP_ATE || d.ate,
    dicaCustom: d.primeiro_uso
      ? `O primeiro cupom registrado é de ${dmy(d.primeiro_uso)} — deixe a data inicial como veio para ver desde o começo.`
      : '',
  });

  // faixa de alerta — só renderiza se houver alerta. Copy derivada do dado (§0.5): nunca fixa.
  // Os TRÊS blocos são independentes e cada título conta SÓ a sua categoria: contar
  // categorias juntas no mesmo título faz o card mentir (o número contradiz os
  // chips logo abaixo, e "3 vão travar" com zero travando é simplesmente falso).
  // 'invertido' (cadastro trocado na LI) vem primeiro — é o mais grave e o mais acionável.
  const invAlerts = alertas.filter((a) => a.tipo === 'invertido');
  const tetoAlerts = alertas.filter((a) => a.tipo === 'teto');
  const vencAlerts = alertas.filter((a) => a.tipo === 'vencido');
  const inv = invAlerts.length, t = tetoAlerts.length, v = vencAlerts.length;
  // sem nenhum travando/invertido, o card é só de vencidos → âmbar, não o vermelho de urgência.
  // Classe INTEIRA nos dois ramos (nunca `border-brand-${cor}/40`): o Tailwind Play CDN gera
  // CSS a partir das classes que vê, e um nome montado por interpolação é frágil de propósito.
  const cardCor = (inv || t)
    ? 'border-brand-red/40 bg-gradient-to-r from-brand-red/10 to-transparent'
    : 'border-brand-amber/40 bg-gradient-to-r from-brand-amber/10 to-transparent';
  const alertaHtml = alertas.length ? `
    <div class="card rounded-2xl p-4 mb-3 border ${cardCor}">
      ${inv ? `
      <div class="flex items-center gap-2 mb-1">
        <i data-lucide="arrow-left-right" class="w-4 h-4 text-brand-red"></i>
        <h4 class="font-display font-medium text-brand-red text-sm">${inv} ${inv === 1 ? 'cupom está' : 'cupons estão'} com os campos invertidos na Loja Integrada.</h4>
      </div>
      <div class="flex flex-wrap gap-1 mt-2">${invAlerts.map((a) => gesTag(`${esc(a.codigo)} — total ${a.quantidade}, por cliente ${a.por_cliente}`, C.red)).join('')}</div>
      <p class="text-[12px] text-slate-400 mt-2">Está trocado: o total de usos do cupom é menor que o limite por cliente. Deve ser o contrário — total alto, 1 por cliente, como no RAPHA10. Do jeito que está, o primeiro seguidor que comprar zera o cupom para todos.</p>` : ''}
      ${t ? `
      <div class="flex items-center gap-2 mb-1 ${inv ? 'mt-3' : ''}">
        <i data-lucide="alert-triangle" class="w-4 h-4 text-brand-red"></i>
        <h4 class="font-display font-medium text-brand-red text-sm">${t} ${t === 1 ? 'cupom' : 'cupons'} de influenciador ${t === 1 ? 'vai' : 'vão'} travar em breve.</h4>
      </div>
      <div class="flex flex-wrap gap-1 mt-2">${tetoAlerts.map((a) => gesTag(`${esc(a.codigo)} — ${a.restante === 1 ? 'resta 1 uso' : `restam ${a.restante} usos`}`, C.red)).join('')}</div>` : ''}
      ${v ? `
      <div class="flex items-center gap-2 mb-1 ${(inv || t) ? 'mt-3' : ''}">
        <i data-lucide="calendar-x" class="w-4 h-4 text-brand-amber"></i>
        <h4 class="font-display font-medium text-brand-amber text-sm">${v} ${v === 1 ? 'cupom' : 'cupons'} de influenciador ${v === 1 ? 'está vencido' : 'estão vencidos'}.</h4>
      </div>
      <div class="flex flex-wrap gap-1 mt-2">${vencAlerts.map((a) => gesTag(`${esc(a.codigo)} — vencido em ${dmy(a.validade)}`, C.amber)).join('')}</div>` : ''}
      <p class="text-[12px] text-slate-400 mt-2">Ajuste o limite de uso / a validade no painel da Loja Integrada antes de divulgar.</p>
    </div>` : '';

  // rank de influenciadores — desktop (tabela larga: precisa de wrapper + min-w, senão
  // overflow-x:clip do theme.css corta em silêncio) e mobile (cards).
  const rankRowsDesktop = venderam.map((r, i) => {
    const semUso = r.usos === 0;
    const chips = (r.cupons || []).map(cupChip).join(' ');
    return `<tr class="border-t border-line">
      <td class="py-2 pr-3 text-slate-500 tnum text-right">${i + 1}</td>
      <td class="py-2 pr-4 min-w-0">
        <div class="${semUso ? 'text-slate-500' : 'text-white'}">${esc(r.nome)}${r.instagram ? ` <span class="text-slate-500">@${esc(r.instagram)}</span>` : ''}${r.confirmar ? ' ' + gesTag('a confirmar', C.slate) : ''}${semUso ? ' ' + gesTag('sem uso ainda', C.slate) : ''}</div>
        <div class="flex flex-wrap gap-1 mt-1">${chips}</div>
      </td>
      <td class="py-2 pr-4 text-slate-300 tnum text-right">${nf(r.usos)}</td>
      <td class="py-2 pr-4 w-[140px]">
        <div class="text-[12px] text-slate-300 tnum mb-0.5 whitespace-nowrap">${brl(r.receita)}</div>
        ${rankBarra(r.receita, maxRec)}
      </td>
      <td class="py-2 pr-4 text-slate-300 tnum text-right whitespace-nowrap">${brl(r.ticket)}</td>
      <td class="py-2 text-slate-300 tnum text-right">${nf(r.cancelados)}</td>
    </tr>`;
  }).join('');

  const rankCardsMobile = venderam.map((r, i) => {
    const semUso = r.usos === 0;
    const chips = (r.cupons || []).map(cupChip).join(' ');
    return `<div class="rounded-xl border border-line p-3 mb-2">
      <div class="flex items-start gap-2">
        <span class="text-[11px] text-slate-500 tnum shrink-0">#${i + 1}</span>
        <div class="min-w-0 flex-1">
          <div class="${semUso ? 'text-slate-500' : 'text-white'} break-words">${esc(r.nome)}${r.instagram ? ` <span class="text-slate-500">@${esc(r.instagram)}</span>` : ''}</div>
          <div class="flex flex-wrap gap-1 mt-1">${chips}${r.confirmar ? ' ' + gesTag('a confirmar', C.slate) : ''}${semUso ? ' ' + gesTag('sem uso ainda', C.slate) : ''}</div>
        </div>
      </div>
      <div class="grid grid-cols-2 gap-x-3 gap-y-2 mt-3">
        <div><div class="text-[10px] uppercase tracking-wide text-slate-500">Usos</div><div class="text-slate-300 tnum">${nf(r.usos)}</div></div>
        <div><div class="text-[10px] uppercase tracking-wide text-slate-500">Ticket</div><div class="text-slate-300 tnum">${brl(r.ticket)}</div></div>
        <div><div class="text-[10px] uppercase tracking-wide text-slate-500">Cancelados</div><div class="text-slate-300 tnum">${nf(r.cancelados)}</div></div>
        <div><div class="text-[10px] uppercase tracking-wide text-slate-500">Desconto dado</div><div class="text-slate-300 tnum">${brl(r.desconto)}</div></div>
      </div>
      <div class="mt-2">
        <div class="text-right text-[12px] text-slate-300 tnum mb-0.5">${brl(r.receita)}</div>
        ${rankBarra(r.receita, maxRec)}
      </div>
    </div>`;
  }).join('');

  // ranking geral — colunas próprias (não são as do rank de pessoa). "Cancelados" precisa
  // estar aqui: o endpoint traz cupom com 0 usos que teve cancelamento (HAVING usos > 0 OR
  // cancelados > 0 — proposital, o cancelado é informação de negócio). Sem a coluna, um
  // ALAN15 com 0 usos e R$ 0,00 lê como bug em vez de "atraiu comprador que cancelou".
  const cupomRows = cupons.map((c, i) => `<tr class="border-t border-line">
    <td class="py-2 pr-3 text-slate-500 tnum text-right">${i + 1}</td>
    <td class="py-2 pr-4 text-white">${esc(c.codigo)}</td>
    <td class="py-2 pr-4">${c.is_influencer ? gesTag('influenciador', C.violet) : gesTag('campanha', C.slate)}</td>
    <td class="py-2 pr-4 text-slate-300 tnum text-right">${nf(c.usos)}</td>
    <td class="py-2 pr-4 text-slate-300 tnum whitespace-nowrap">${brl(c.receita)}</td>
    <td class="py-2 pr-4 text-slate-300 tnum whitespace-nowrap">${brl(c.ticket)}</td>
    <td class="py-2 pr-4 text-slate-300 tnum text-right">${nf(c.cancelados)}</td>
    <td class="py-2 text-slate-400 whitespace-nowrap">${dmy(c.ultimo_uso)}</td>
  </tr>`).join('');

  // "Ainda sem venda" — destaque em sequência: primeiro quem tem cupom prestes a travar
  // (alerta:true), depois os demais na ordem em que vieram do payload (filter preserva ordem).
  const semVendaOrdenado = [
    ...semVenda.filter((p) => (p.cupons || []).some((c) => c.alerta)),
    ...semVenda.filter((p) => !(p.cupons || []).some((c) => c.alerta)),
  ];
  const semVendaRows = semVendaOrdenado.map((p) => {
    const temAlerta = (p.cupons || []).some((c) => c.alerta);
    const chips = (p.cupons || []).map(cupChip).join(' ');
    return `<div class="flex flex-wrap items-center gap-2 py-2 border-t border-line ${temAlerta ? 'border-l-2 border-l-brand-red pl-2' : ''}">
      <span class="text-slate-300">${esc(p.nome)}${p.confirmar ? ' ' + gesTag('a confirmar', C.slate) : ''}</span>
      ${chips}
    </div>`;
  }).join('');

  box.innerHTML = `
    ${alertaHtml}
    <div class="card rounded-2xl p-4 mb-3">
      <div class="flex flex-wrap items-center gap-2">
        ${cupPeriodo}
      </div>
      <p class="text-[12px] text-slate-400 mt-2">Cupom não existe nos pedidos importados de planilha (2021 a 04/2026). O ranking cobre 2013–2020 e de 05/04/2026 em diante.</p>
    </div>
    <div class="card rounded-2xl p-4 mb-3">
      <div class="flex items-center gap-2 mb-3 flex-wrap">
        <i data-lucide="star" class="w-4 h-4 text-brand-violet"></i>
        <h4 class="font-display font-semibold text-white text-sm">Rank de influenciadores</h4>
        ${d.catalogo_em ? `<span class="text-[11px] text-slate-500">· catálogo de ${dmy(d.catalogo_em)}</span>` : ''}
      </div>
      ${venderam.length ? `
        <div class="md:hidden">${rankCardsMobile}</div>
        <div class="overflow-x-auto"><table class="hidden md:table w-full text-sm min-w-[900px]">
          <thead><tr class="text-left text-[11px] uppercase tracking-wide text-slate-500">
            <th class="pb-2 pr-3 font-medium text-right">#</th><th class="pb-2 pr-4 font-medium">Influenciador</th>
            <th class="pb-2 pr-4 font-medium text-right">Usos</th><th class="pb-2 pr-4 font-medium">Receita</th>
            <th class="pb-2 pr-4 font-medium text-right">Ticket</th><th class="pb-2 font-medium text-right">Cancelados</th>
          </tr></thead><tbody>${rankRowsDesktop}</tbody></table></div>`
        : '<p class="text-sm text-slate-500 py-2">Nenhum influenciador vendeu nessa janela ainda.</p>'}
    </div>
    ${semVenda.length ? `
    <div class="card rounded-2xl p-4 mb-3">
      <div class="flex items-center gap-2 mb-2 flex-wrap">
        <i data-lucide="user-plus" class="w-4 h-4 text-slate-400"></i>
        <h4 class="font-display font-semibold text-white text-sm">Ainda sem venda</h4>
        <span class="text-[11px] text-slate-500">· ${semVenda.length} influenciador${semVenda.length === 1 ? '' : 'es'}</span>
      </div>
      ${semVendaRows}
    </div>` : ''}
    <div class="card rounded-2xl p-4">
      <div class="flex items-center gap-2 mb-3">
        <i data-lucide="tag" class="w-4 h-4 text-brand-blue"></i>
        <h4 class="font-display font-semibold text-white text-sm">Cupons mais usados</h4>
      </div>
      ${cupons.length ? `<div class="overflow-x-auto"><table class="w-full text-sm min-w-[720px]">
          <thead><tr class="text-left text-[11px] uppercase tracking-wide text-slate-500">
            <th class="pb-2 pr-3 font-medium text-right">#</th><th class="pb-2 pr-4 font-medium">Cupom</th>
            <th class="pb-2 pr-4 font-medium">Tipo</th><th class="pb-2 pr-4 font-medium text-right">Usos</th>
            <th class="pb-2 pr-4 font-medium">Receita</th><th class="pb-2 pr-4 font-medium">Ticket</th>
            <th class="pb-2 pr-4 font-medium text-right">Cancelados</th><th class="pb-2 font-medium">Último uso</th>
          </tr></thead><tbody>${cupomRows}</tbody></table></div>`
        : '<p class="text-sm text-slate-500 py-2">Nenhum cupom usado nessa janela.</p>'}
    </div>`;

  // Trocar de preset refaz o fetch. Ir para 'custom' só mostra os campos —
  // quem dispara é o Aplicar (o componente já garante as duas datas).
  periodoBind(box, { id: 'cup', de: CUP_DE, ate: CUP_ATE, onChange: (v, r) => {
    CUP_JAN = v;
    if (v === 'custom') {
      CUP_DE = r.de || CUP_DE || CUP_DATA?.primeiro_uso || CUP_DATA?.de || null;
      CUP_ATE = r.ate || CUP_ATE || CUP_DATA?.ate || null;
      if (!r.de || !r.ate) { drawCupons(); return; }
      CUP_DE = r.de; CUP_ATE = r.ate;
    }
    fetchCupons();
  } });
  lucide.createIcons();
}

/* ====================== CLIENTES & VENDAS (Plano 062) — banco local (api/clientes.php), ao vivo, com drilldown ======================
   Fusão de Clientes+Vendas (reunião 2026-07-08): clique no cliente expande os pedidos dele
   (número+data); clique num pedido expande os itens. Nada filtra localmente — cada mudança de
   filtro/página/ordenação chama fetchClientes() no servidor (banco local SQLite, Plano 060/061). */
let CLI_RECORTE = 'lista';        // 'lista' | 'atacado' — Top 20 virou seção própria (Plano 066), não é mais recorte
let CLI_INATIVO = false;          // filtro independente — compõe com qualquer recorte
let CLI_BUSCA = '';               // nome, e-mail OU número de pedido (reunião 2026-07-08)
let CLI_JAN = '';                 // preset ativo (plano 155). '' = nenhum = período COMPLETO,
                                  // que é o estado inicial certo: a lista de clientes é histórica.
let CLI_DE = null;                // 'YYYY-MM-DD' ou null (null = usa o mínimo disponível)
let CLI_ATE = null;               // idem, teto
let CLI_SORT = { key: 'ultima_compra', dir: -1 };   // default: mais recente primeiro (Plano 066); reusa a FORMA do helper de app-shared.js
let CLI_PER = 25;
let CLI_PAGE = 1;
let CLI_RANGE = { min: null, max: null };   // preenchido pelo 1º fetch (limites reais do banco)
let CLI_ROWS = [];
let CLI_TOTAL = 0;
let CLI_LOADING = false;
let CLI_FETCH_SEQ = 0;            // descarta resposta desatualizada (2 fetches em voo, o mais novo vence)
let CLI_EXPANDED = null;          // cliente_id com os pedidos abertos (só 1 por vez)
let CLI_PED_EXPANDED = null;      // número do pedido aberto DENTRO do cliente expandido (só 1 por vez)
const CLI_PEDIDOS_CACHE = new Map();   // cliente_id -> pedidos[] já buscados (evita refetch ao reabrir)
let CLI_WEBHOOK = null;           // { ultimo, total } do webhook — frescor ao vivo (Plano 096)
let _cliBuscaTimer = null;

async function fetchClientes() {
  const seq = ++CLI_FETCH_SEQ;
  CLI_LOADING = true;
  CLI_EXPANDED = null; CLI_PED_EXPANDED = null;   // toda busca/filtro novo fecha qualquer drilldown aberto
  drawClientesTable();
  const qs = new URLSearchParams({
    recorte: CLI_RECORTE,
    sort: CLI_SORT.key || 'ultima_compra',
    dir: CLI_SORT.dir === 1 ? 'asc' : 'desc',
    per: String(CLI_PER),
    page: String(CLI_PAGE),
  });
  if (CLI_INATIVO) qs.set('inativo', '1');
  if (CLI_BUSCA) qs.set('busca', CLI_BUSCA);
  if (CLI_DE) qs.set('de', CLI_DE);
  if (CLI_ATE) qs.set('ate', CLI_ATE);
  let j = null;
  try {
    const r = await fetch('api/clientes.php?' + qs.toString(), { cache: 'no-store' });
    j = await r.json();
  } catch (_) { j = null; }
  if (seq !== CLI_FETCH_SEQ) return;   // uma busca mais nova já foi disparada — descarta esta resposta
  CLI_LOADING = false;
  if (!j || j.ok === false) {
    CLI_ROWS = []; CLI_TOTAL = 0;
    drawClientesTable(j && j.status === 'awaiting' ? 'awaiting' : 'erro');
    return;
  }
  CLI_ROWS = j.rows || [];
  CLI_TOTAL = j.total || 0;
  CLI_WEBHOOK = j.webhook || null;
  const whBadge = $('cli-webhook-badge');
  if (whBadge) {
    whBadge.innerHTML = (CLI_WEBHOOK && CLI_WEBHOOK.total === 0)
      ? '<span class="text-amber-400">pedidos ao vivo via webhook · webhook ainda sem pedidos gravados</span>'
      : `pedidos ao vivo via webhook · último ${frescorBadge(CLI_WEBHOOK ? Date.parse(CLI_WEBHOOK.ultimo + 'Z') : 0, 'pedido')}`;
  }
  // Os limites reais do banco chegam no 1º fetch e viram o valor inicial do
  // Personalizado — sem eles o calendário abriria em branco.
  if (CLI_RANGE.min == null && j.range) { CLI_RANGE = j.range; desenhaCliPeriodo(); }
  // Busca por número de pedido (reunião 2026-07-08): se o termo é só dígitos e
  // achou exatamente 1 cliente, abre ele direto e mira no pedido que bateu —
  // "buscar o número do pedido, o nome da pessoa, porque aí vai juntar".
  if (/^\d+$/.test(CLI_BUSCA) && CLI_ROWS.length === 1) {
    const cid = CLI_ROWS[0].cliente_id;
    const numeroAlvo = Number(CLI_BUSCA);
    CLI_EXPANDED = cid;
    fetchPedidosDeCliente(cid).then((pedidos) => {
      if (pedidos.some((p) => p.numero === numeroAlvo)) CLI_PED_EXPANDED = numeroAlvo;
      drawClientesTable();
    });
  }
  drawClientesTable();
}

// Busca (e cacheia) os pedidos+itens de UM cliente — só quando o vendedor abre a linha.
async function fetchPedidosDeCliente(cid) {
  if (CLI_PEDIDOS_CACHE.has(cid)) return CLI_PEDIDOS_CACHE.get(cid);
  const j = await fetch('api/clientes.php?pedidos_de=' + encodeURIComponent(cid), { cache: 'no-store' })
    .then((r) => r.json()).catch(() => null);
  const pedidos = (j && j.ok) ? j.pedidos : [];
  CLI_PEDIDOS_CACHE.set(cid, pedidos);
  return pedidos;
}

// Shell da aba: calendário EM DESTAQUE + recortes (Top 20/Atacado, sem "Todos")
// + Inativos (filtro independente) + busca única (nome/e-mail/nº pedido) +
// export. Monta uma vez; toda interação chama fetchClientes() (nunca filtra
// localmente).
function renderClientes() {
  $('ges-body').innerHTML = `
    <div class="card rounded-2xl p-4 mb-3">
      <div class="flex items-center gap-2 mb-2.5">
        <i data-lucide="calendar" class="w-4 h-4 text-brand-blue"></i>
        <h3 class="font-display font-semibold text-white text-sm">Período</h3>
        <span id="cli-range-hint" class="text-[12px] text-slate-500"></span>
      </div>
      <div id="cli-periodo"></div>
    </div>
    <div class="card rounded-2xl p-4">
      <div class="flex items-center gap-2 mb-3">
        <i data-lucide="users" class="w-4 h-4 text-brand-blue"></i>
        <h3 class="font-display font-semibold text-white text-sm">Clientes & Vendas</h3>
        <span id="cli-count" class="text-[11px] text-slate-500"></span>
      </div>
      <div class="flex flex-wrap gap-2 items-center mb-3">
        <div class="flex gap-1">
          <button id="cli-rec-atacado" data-cli="atacado" class="cli-btn cursor-pointer px-3 py-1.5 text-sm rounded-lg text-slate-400">Atacado</button>
        </div>
        <label class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm text-slate-400 cursor-pointer select-none">
          <input id="cli-inativo" type="checkbox" class="accent-brand-blue cursor-pointer">
          Só inativos
        </label>
        <input id="cli-busca" placeholder="buscar por nome, e-mail ou nº do pedido" class="flex-1 min-w-[220px] bg-ink-700/60 border border-line rounded-lg px-3 py-2 text-sm text-white outline-none focus:border-brand-blue">
        <button id="cli-export" class="cursor-pointer px-3 py-2 rounded-lg bg-brand-blue/15 text-brand-blue hover:bg-brand-blue/25 text-sm">Exportar (CSV)</button>
      </div>
      <p class="text-[11px] text-slate-500 mb-2">clique no cliente para <strong class="text-slate-400 font-medium">abrir a lista de pedidos</strong> (nº + data); clique num pedido para ver os <strong class="text-slate-400 font-medium">produtos</strong></p>
      <p id="cli-webhook-badge" class="text-[11px] text-slate-500 mb-2"></p>
      <div class="overflow-x-auto"><div id="cli-table"></div></div>
      <div id="cli-pager" class="flex flex-wrap items-center gap-1 mt-3"></div>
    </div>
    <div class="card rounded-2xl p-4 mt-3">
      <div class="flex items-center gap-2 mb-3">
        <i data-lucide="trophy" class="w-4 h-4 text-brand-amber"></i>
        <h3 class="font-display font-semibold text-white text-sm">Top 20 — quem mais gastou</h3>
      </div>
      <div id="cli-top20"></div>
    </div>`;

  document.querySelectorAll('.cli-btn').forEach((b) => b.addEventListener('click', () => {
    CLI_RECORTE = (CLI_RECORTE === b.dataset.cli) ? 'lista' : b.dataset.cli;   // clicar de novo desliga
    document.querySelectorAll('.cli-btn').forEach((x) => {
      const on = x.dataset.cli === CLI_RECORTE;
      x.classList.toggle('bg-brand-blue', on); x.classList.toggle('text-white', on); x.classList.toggle('text-slate-400', !on);
    });
    CLI_PAGE = 1; fetchClientes();
  }));
  const inat = $('cli-inativo');
  inat.addEventListener('change', () => { CLI_INATIVO = inat.checked; CLI_PAGE = 1; fetchClientes(); });

  const busca = $('cli-busca');
  busca.addEventListener('input', () => {
    clearTimeout(_cliBuscaTimer);
    _cliBuscaTimer = setTimeout(() => { CLI_BUSCA = busca.value.trim(); CLI_PAGE = 1; fetchClientes(); }, 300);
  });

  desenhaCliPeriodo();

  $('cli-export').addEventListener('click', exportClientesCSV);

  lucide.createIcons();
  fetchClientes();   // 1ª busca: período completo (CLI_DE/CLI_ATE ainda null)
  fetchTop20();      // seção fixa "quem mais gastou" — imune ao filtro/página da lista acima
}

/* Seletor de período (plano 155). Esta tela é a única com `limpavel`: as outras
   têm um preset natural (30 dias), esta não — a base de clientes é histórica e o
   estado inicial correto é "tudo". O ✕ é a saída depois de escolher um preset. */
function desenhaCliPeriodo() {
  const box = $('cli-periodo'); if (!box) return;
  /* A nota diz o que o período REALMENTE faz aqui, e isso não é detalhe: em
     api/clientes.php a lista sai de `FROM clientes c LEFT JOIN agg`, então o
     de/ate recorta os NÚMEROS de cada cliente (gasto, pedidos, última compra) e
     não a lista. Um cliente sem compra na janela continua aparecendo, zerado.
     Enquanto o controle eram dois campos de data sem rótulo ninguém percebia;
     com chips, um filtro que não filtra lê como defeito. Fazer a lista seguir o
     período muda o número de "clientes no filtro" na tela — decisão do operador,
     encaminhada no plano 160. Até lá, a tela DIZ o que faz. */
  box.innerHTML = periodoControl({ id: 'cli', valor: CLI_JAN, limpavel: true, modo: 'exato',
    de: CLI_DE || CLI_RANGE.min, ate: CLI_ATE || CLI_RANGE.max,
    nota: CLI_JAN
      ? 'recorta o gasto, os pedidos e a última compra de cada cliente — a lista continua mostrando todos'
      : 'mostrando o período completo' });
  periodoBind(box, { id: 'cli', de: CLI_DE, ate: CLI_ATE, onChange: (v, r) => {
    CLI_JAN = v;
    if (!v)                  { CLI_DE = null; CLI_ATE = null; }              // ✕ -> período completo
    else if (v === 'custom') { if (!r.de || !r.ate) { desenhaCliPeriodo(); return; } CLI_DE = r.de; CLI_ATE = r.ate; }
    else                     { const [d1, d2] = ultimosNDias(parseInt(v, 10)); CLI_DE = d1; CLI_ATE = d2; }
    CLI_PAGE = 1; desenhaCliPeriodo(); fetchClientes();
  } });
  if (window.lucide) lucide.createIcons();
}

// Seção Top 20 (Plano 066): read-only, sem drilldown, imune ao filtro corrente da lista.
// Busca própria em recorte=top&n=20 por total_gasto desc — não reusa CLI_ROWS.
async function fetchTop20() {
  const el = $('cli-top20'); if (!el) return;
  const j = await fetch('api/clientes.php?recorte=top&n=20&sort=total_gasto&dir=desc', { cache: 'no-store' })
    .then((r) => r.json()).catch(() => null);
  if (!el.isConnected) return;
  if (!j || j.ok === false) { el.innerHTML = '<p class="text-sm text-slate-500 py-2">Não consegui carregar o Top 20 agora.</p>'; return; }
  const rows = j.rows || [];
  if (!rows.length) { el.innerHTML = '<p class="text-sm text-slate-500 py-2">Sem dados suficientes.</p>'; return; }
  const body = rows.map((c, i) => `<tr class="border-t border-line">
    <td class="py-2 pr-3 text-slate-500 tnum text-right">${i + 1}</td>
    <td class="py-2 pr-4 text-white min-w-0"><div class="min-w-0">${esc(c.nome || '—')}${c.email ? `<br><span class="text-[11px] text-slate-500">${esc(c.email)}</span>` : ''}</div></td>
    <td class="py-2 pr-4 text-slate-400">${esc([c.cidade, c.estado].filter(Boolean).join(' / ') || '—')}</td>
    <td class="py-2 pr-4 text-slate-300 tnum">${nf(c.total_pedidos)}</td>
    <td class="py-2 text-slate-300 tnum whitespace-nowrap">${brl(c.total_gasto)}</td></tr>`).join('');
  el.innerHTML = `<div class="overflow-x-auto"><table class="w-full text-sm">
    <thead><tr class="text-left text-[11px] uppercase tracking-wide text-slate-500">
      <th class="pb-2 pr-3 font-medium text-right">#</th><th class="pb-2 pr-4 font-medium">Cliente</th>
      <th class="pb-2 pr-4 font-medium">Local</th><th class="pb-2 pr-4 font-medium">Pedidos</th>
      <th class="pb-2 font-medium">Total gasto</th></tr></thead><tbody>${body}</tbody></table></div>`;
}

// Redesenha SÓ tabela+pager+contagem (o shell/calendário/botões já estão montados).
// `estado`: undefined (normal) | 'awaiting' | 'erro'.
function drawClientesTable(estado) {
  const hint = $('cli-range-hint');
  if (hint && CLI_RANGE.min) hint.textContent = `· dados de ${dmy(CLI_RANGE.min)} até ${dmy(CLI_RANGE.max)}`;
  if ($('cli-count')) $('cli-count').textContent = CLI_LOADING ? '· carregando…' : `· ${nf(CLI_TOTAL)} no filtro`;

  const tbl = $('cli-table');
  if (estado === 'awaiting') { tbl.innerHTML = '<p class="text-sm text-slate-500 py-3">Banco de clientes ainda não publicado no servidor.</p>'; if ($('cli-pager')) $('cli-pager').innerHTML = ''; return; }
  if (estado === 'erro')     { tbl.innerHTML = '<p class="text-sm text-brand-red py-3">Não consegui carregar os clientes agora.</p>'; if ($('cli-pager')) $('cli-pager').innerHTML = ''; return; }
  if (CLI_LOADING && !CLI_ROWS.length) { tbl.innerHTML = '<p class="text-sm text-slate-500 py-3">Carregando…</p>'; return; }
  if (!CLI_ROWS.length) { tbl.innerHTML = '<p class="text-sm text-slate-500 py-3">Nenhum cliente no filtro.</p>'; if ($('cli-pager')) $('cli-pager').innerHTML = ''; return; }

  const podeLinkLI = (window.__ROLE === 'admin' || window.__ROLE === 'loja');   // só quem já acessa a LI de verdade
  const diasTxt = (c) => c.dias_sem_comprar == null ? 'nunca comprou' : `${nf(c.dias_sem_comprar)} dias`;
  const tipoTag = (c) => {
    const atacado = !!(c.atacado_pj * 1 || c.atacado_volume * 1);
    const motivo = c.atacado_pj ? 'Pessoa jurídica' : (c.atacado_volume ? 'Volume ≥ 6 peças no período' : '');
    return atacado ? `<span title="${esc(motivo)}">${gesTag('Atacado', C.amber)}</span>` : gesTag('Varejo', C.slate);
  };
  // chevron de disclosure (Plano 066): gira 90° quando a linha está aberta.
  const chevron = (aberto) => `<i data-lucide="chevron-right" class="w-3.5 h-3.5 inline text-slate-500 transition-transform ${aberto ? 'rotate-90 text-brand-blue' : ''}"></i>`;
  const liDe = (c) => {
    const cu = cliUrl(c.cliente_id);
    return (podeLinkLI && cu) ? ' ' + liLink(cu, '<i data-lucide="external-link" class="w-3 h-3 inline text-slate-600 hover:text-brand-cyan"></i>') : '';
  };
  // desktop: tabela (hidden md:table) — 1 linha por cliente, drilldown em <tr> extra
  const body = CLI_ROWS.map((c) => {
    const aberto = CLI_EXPANDED === c.cliente_id;
    const li = liDe(c);
    const main = `<tr class="cli-row border-t border-line cursor-pointer hover:bg-ink-700/30" data-cid="${c.cliente_id}">
      <td class="py-2 pr-4 text-white"><div class="min-w-0">${chevron(aberto)} ${esc(c.nome || '—')}${li}<br><span class="text-[11px] text-slate-500">${esc(c.email || '')}</span></div></td>
      <td class="py-2 pr-4">${tipoTag(c)}</td>
      <td class="py-2 pr-4 text-slate-400">${esc([c.cidade, c.estado].filter(Boolean).join(' / ') || '—')}</td>
      <td class="py-2 pr-4 text-slate-300 tnum">${diasTxt(c)}</td>
      <td class="py-2 pr-4 text-slate-400 whitespace-nowrap">${dmy(c.ultima_compra)}</td>
      <td class="py-2 pr-4 text-slate-300 tnum">${nf(c.total_pedidos)}</td>
      <td class="py-2 text-slate-300 tnum">${brl(c.total_gasto)}</td></tr>`;
    if (!aberto) return main;
    return main + `<tr class="bg-ink-700/20"><td colspan="7" class="px-3 pb-3 pt-1">${pedidosDoClienteHtml(c.cliente_id)}</td></tr>`;
  }).join('');
  // mobile: cards (md:hidden) — mesma fonte (CLI_ROWS), pares rótulo→valor em grid 2 col.
  const par = (rot, val) => `<div class="min-w-0"><div class="text-[10px] uppercase tracking-wide text-slate-500">${rot}</div><div class="text-slate-300 break-words">${val}</div></div>`;
  const cards = CLI_ROWS.map((c) => {
    const aberto = CLI_EXPANDED === c.cliente_id;
    const li = liDe(c);
    const card = `<div class="cli-row cursor-pointer rounded-xl border p-3 ${aberto ? 'border-brand-blue/40 bg-ink-700/20 rounded-b-none' : 'border-line'}" data-cid="${c.cliente_id}">
      <div class="flex items-start gap-2">
        <i data-lucide="chevron-right" class="w-3.5 h-3.5 mt-0.5 shrink-0 text-slate-500 transition-transform ${aberto ? 'rotate-90 text-brand-blue' : ''}"></i>
        <div class="min-w-0 flex-1">
          <div class="text-white break-words">${esc(c.nome || '—')}${li}</div>
          ${c.email ? `<div class="text-[11px] text-slate-500 break-words">${esc(c.email)}</div>` : ''}
          <div class="mt-1">${tipoTag(c)}</div>
        </div>
      </div>
      <div class="grid grid-cols-2 gap-x-3 gap-y-2 mt-3">
        ${par('Local', esc([c.cidade, c.estado].filter(Boolean).join(' / ') || '—'))}
        ${par('Sem comprar', diasTxt(c))}
        ${par('Última compra', dmy(c.ultima_compra))}
        ${par('Pedidos', nf(c.total_pedidos))}
        ${par('Total gasto', brl(c.total_gasto))}
      </div>
    </div>`;
    const drill = aberto ? `<div class="rounded-b-xl border border-t-0 border-brand-blue/40 bg-ink-700/20 px-3 pb-3 pt-1">${pedidosDoClienteHtml(c.cliente_id)}</div>` : '';
    return `<div class="mb-2">${card}${drill}</div>`;
  }).join('');
  tbl.innerHTML = `<div class="md:hidden">${cards}</div>
    <table class="hidden md:table w-full text-sm min-w-[720px]">
    <thead><tr class="text-left text-[11px] uppercase tracking-wide text-slate-500">
      <th class="pb-2 pr-4 font-medium">Cliente</th><th class="pb-2 pr-4 font-medium">Tipo</th>
      <th class="pb-2 pr-4 font-medium">Local</th>${sortableTh('Sem comprar', 'dias_sem_comprar', CLI_SORT)}
      ${sortableTh('Última compra', 'ultima_compra', CLI_SORT)}${sortableTh('Pedidos', 'total_pedidos', CLI_SORT)}
      ${sortableTh('Total gasto', 'total_gasto', CLI_SORT)}</tr></thead><tbody>${body}</tbody></table>`;

  // Clique na linha do cliente expande/recolhe os pedidos dele (Plano 062 —
  // reunião 2026-07-08: clicar no NOME abre o espelho local, nunca a Loja
  // Integrada). Mesmo idioma de `e.target.closest('a')` que o Plano 030 já
  // usava pra não interceptar o link quando existe.
  tbl.querySelectorAll('.cli-row').forEach((tr) => tr.addEventListener('click', (e) => {
    if (e.target.closest('a')) return;
    const cid = Number(tr.dataset.cid);
    const abrindo = CLI_EXPANDED !== cid;
    CLI_EXPANDED = abrindo ? cid : null;
    CLI_PED_EXPANDED = null;   // fecha qualquer pedido aberto do cliente anterior
    drawClientesTable();
    if (abrindo) fetchPedidosDeCliente(cid).then(() => drawClientesTable());
  }));
  tbl.querySelectorAll('.ped-row').forEach((tr) => tr.addEventListener('click', (e) => {
    e.stopPropagation();   // não fecha o cliente pai (a linha do pedido está DENTRO da linha do cliente)
    const num = Number(tr.dataset.num);
    CLI_PED_EXPANDED = (CLI_PED_EXPANDED === num) ? null : num;
    drawClientesTable();
  }));
  // bindSort chama onChange a cada clique — redireciona pra buscar no SERVIDOR
  // (não reordena localmente).
  bindSort(tbl, CLI_SORT, () => { CLI_PAGE = 1; fetchClientes(); });
  drawCliPager();
  lucide.createIcons();
}

// Cor por situação (reunião 2026-07-08: a tag de pedido em Vendas era sempre
// cinza — não diferenciava pago/cancelado/pendente). Heurística por nome —
// mesma lista de valores já observada em `loja_analyze.py`/export.
function sitColor(situacao, cancelado) {
  if (cancelado) return C.red;
  const s = String(situacao || '').toLowerCase();
  if (/cancelad/.test(s)) return C.red;
  if (/pago|aprovad|conclu/.test(s)) return C.green;
  return C.amber;   // aguardando pagamento, em separação, etc.
}

// Nível 2: pedidos (número + data) de UM cliente — lê do cache (síncrono);
// `fetchPedidosDeCliente` já populou (ou está populando) o cache no clique.
function pedidosDoClienteHtml(cid) {
  if (!CLI_PEDIDOS_CACHE.has(cid)) return '<p class="text-xs text-slate-500 py-2">Carregando pedidos…</p>';
  const pedidos = CLI_PEDIDOS_CACHE.get(cid);
  if (!pedidos.length) return '<p class="text-xs text-slate-500 py-2">Sem pedidos no período total.</p>';
  const rows = pedidos.map((p) => {
    const aberto = CLI_PED_EXPANDED === p.numero;
    const main = `<tr class="ped-row border-t border-line/60 cursor-pointer hover:bg-ink-700/40" data-num="${p.numero}">
      <td class="py-1.5 pr-4 text-white tnum"><i data-lucide="chevron-right" class="w-3.5 h-3.5 inline text-slate-500 transition-transform ${aberto ? 'rotate-90 text-brand-blue' : ''}"></i> ${esc(p.numero)}</td>
      <td class="py-1.5 pr-4 text-slate-400 whitespace-nowrap">${dmy(p.data_criacao)}</td>
      <td class="py-1.5 pr-4">${gesTag(p.situacao || '—', sitColor(p.situacao, p.cancelado))}</td>
      <td class="py-1.5 text-slate-300 tnum whitespace-nowrap">${brl(p.valor_total)}</td></tr>`;
    if (!aberto) return main;
    return main + `<tr class="bg-ink-800/40"><td colspan="4" class="px-3 pb-2 pt-1">${itensDoPedidoHtml(p)}</td></tr>`;
  }).join('');
  return `<table class="w-full text-sm">
    <thead><tr class="text-left text-[11px] uppercase tracking-wide text-slate-500">
      <th class="pb-1.5 pr-4 font-medium">Pedido</th><th class="pb-1.5 pr-4 font-medium">Data</th>
      <th class="pb-1.5 pr-4 font-medium">Situação</th><th class="pb-1.5 font-medium">Total</th></tr></thead>
    <tbody>${rows}</tbody></table>`;
  // Bind do clique em .ped-row acontece em drawClientesTable via delegação —
  // ver nota logo abaixo desta função sobre por que isso não pode ser feito
  // aqui dentro (o HTML ainda não está no DOM neste ponto).
}

// Nível 3: itens de UM pedido (qtd × produto + metadados). Modelo portado de
// `detalhePedido()` do Plano 030 — mesma ideia, sem preço por item (o banco
// novo/Plano 060 não guarda isso; ver Current state).
function itensDoPedidoHtml(p) {
  const itens = p.itens || [];
  const linhas = itens.length
    ? itens.map((i) => `<div class="flex items-center gap-2 py-1 border-b border-line/40 last:border-0">
        <span class="text-slate-400 tnum w-10 shrink-0">${nf(i.quantidade)}×</span>
        <span class="text-slate-200 flex-1 min-w-0 break-words">${esc(i.nome_produto || i.sku || '—')}</span>
        <span class="text-[11px] text-slate-500 shrink-0">${esc(i.sku || '')}</span>
      </div>`).join('')
    : '<p class="text-xs text-slate-500">Sem itens registrados.</p>';
  const meta = [];
  const local = [p.cidade, p.estado].filter(Boolean).join(' / ');
  if (local) meta.push(['Destino', local]);
  if (p.forma_pagamento) meta.push(['Pagamento', p.forma_pagamento]);
  if (p.forma_envio) meta.push(['Envio', p.forma_envio]);
  if (p.rastreamento) meta.push(['Rastreamento', p.rastreamento]);
  if (p.cupom) meta.push(['Cupom', p.cupom]);
  const metaHtml = meta.map(([k, v]) => `<span class="text-[11px] text-slate-500 mr-3"><span class="text-slate-600">${k}:</span> ${esc(v)}</span>`).join('');
  return `<div class="rounded-xl bg-ink-700/40 p-3">
    <div class="mb-2">${linhas}</div>
    ${metaHtml ? `<div class="flex flex-wrap">${metaHtml}</div>` : ''}
  </div>`;
}

function drawCliPager() {
  const wrap = $('cli-pager'); if (!wrap) return;
  const pages = (CLI_RECORTE === 'top20') ? 1 : Math.max(1, Math.ceil(CLI_TOTAL / CLI_PER));
  if (pages <= 1) { wrap.innerHTML = ''; return; }
  const btn = (label, page, on, dis) =>
    `<button class="cli-page cursor-pointer px-2.5 py-1 text-sm rounded-lg ${on ? 'bg-brand-blue text-white' : dis ? 'text-slate-600' : 'text-slate-400 hover:text-white'}" ${dis ? 'disabled' : `data-page="${page}"`}>${label}</button>`;
  const span = 9;
  let start = Math.max(1, CLI_PAGE - Math.floor(span / 2));
  let end = Math.min(pages, start + span);
  start = Math.max(1, end - span);
  let html = btn('‹', CLI_PAGE - 1, false, CLI_PAGE === 1);
  if (start > 1) html += btn('1', 1, CLI_PAGE === 1, false) + '<span class="text-slate-600 px-1">…</span>';
  for (let p = start; p <= end; p++) html += btn(String(p), p, p === CLI_PAGE, false);
  if (end < pages) html += '<span class="text-slate-600 px-1">…</span>' + btn(String(pages), pages, CLI_PAGE === pages, false);
  html += btn('›', CLI_PAGE + 1, false, CLI_PAGE === pages);
  wrap.innerHTML = html;
  wrap.querySelectorAll('.cli-page[data-page]').forEach((b) =>
    b.addEventListener('click', () => { CLI_PAGE = parseInt(b.dataset.page, 10); fetchClientes(); }));
}

// Exporta TODOS os clientes do filtro atual (não só a página visível) —
// pagina por trás das cortinas em lotes de 200 (teto do endpoint, Plano 061).
// Pedidos/itens abertos NÃO entram no CSV (fora de escopo — ver Maintenance notes).
async function exportClientesCSV() {
  const btn = $('cli-export');
  const label = btn.textContent; btn.textContent = 'Exportando…'; btn.disabled = true;
  const rows = [];
  const per = 200;
  for (let page = 1; page <= 200; page++) {           // teto de segurança: 200×200 = 40.000 linhas
    const qs = new URLSearchParams({
      recorte: CLI_RECORTE, sort: CLI_SORT.key || 'ultima_compra',
      dir: CLI_SORT.dir === 1 ? 'asc' : 'desc', per: String(per), page: String(page),
    });
    if (CLI_INATIVO) qs.set('inativo', '1');
    if (CLI_BUSCA) qs.set('busca', CLI_BUSCA);
    if (CLI_DE) qs.set('de', CLI_DE);
    if (CLI_ATE) qs.set('ate', CLI_ATE);
    const j = await fetch('api/clientes.php?' + qs.toString(), { cache: 'no-store' }).then((r) => r.json()).catch(() => null);
    if (!j || !j.ok || !j.rows.length) break;
    rows.push(...j.rows);
    if (rows.length >= j.total || j.rows.length < per || CLI_RECORTE === 'top20') break;
  }
  const cols = [
    ['Cliente', (c) => c.nome || ''],
    ['E-mail', (c) => c.email || ''],
    ['Tipo', (c) => (c.atacado_pj ? 'PJ' : 'PF')],
    ['Atacado', (c) => ((c.atacado_pj || c.atacado_volume) ? 'Sim' : 'Não')],
    ['Cidade', (c) => c.cidade || ''],
    ['Estado', (c) => c.estado || ''],
    ['Dias sem comprar', (c) => (c.dias_sem_comprar ?? '')],
    ['Última compra', (c) => dmy(c.ultima_compra)],
    ['Pedidos', (c) => (c.total_pedidos ?? '')],
    ['Total gasto (R$)', (c) => (c.total_gasto ?? 0).toFixed(2).replace('.', ',')],
  ];
  const csvEsc = (v) => `"${String(v).replace(/"/g, '""')}"`;
  const head = cols.map((c) => csvEsc(c[0])).join(';');
  const bodyCsv = rows.map((c) => cols.map(([, f]) => csvEsc(f(c))).join(';')).join('\r\n');
  const csv = '﻿' + head + '\r\n' + bodyCsv;
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = `clientes-${CLI_RECORTE}${CLI_INATIVO ? '-inativos' : ''}.csv`;
  document.body.appendChild(a); a.click(); a.remove();
  URL.revokeObjectURL(url);
  btn.textContent = label; btn.disabled = false;
}

/* ============ TRÁFEGO × VENDAS (GA4 × Loja — Plano 040) ============
   "Muito visto, pouco vendido" (revisar preço) e "converte bem, pouco visto"
   (jogar como anúncio). Conv% é PROXY: vendas por 100 visitas — o GA4 da loja
   não mede a compra; a venda vem da Loja Integrada. */
function nBR(n) { return Number(n || 0).toLocaleString('pt-BR'); }

// estoque como texto curto: esgotado (vermelho) fecha a decisão — sem venda por falta de
// estoque (não é preço); >0 = disponível (aí sim é preço/foto, ou vale anunciar).
function estTxt(r) {
  if (r.estoque == null) return '';
  return r.estoque <= 0
    ? ' · <span class="text-brand-red font-medium">esgotado</span>'
    : ' · ' + nBR(r.estoque) + ' em estoque';
}
function trafItem(r, i, accent, metricRight) {
  const url = LOJA_URL + (r.page || '');
  return `<div class="py-2 border-b border-line/40 last:border-0">
    <div class="flex items-center flex-wrap gap-2 gap-y-1">
      <button class="gtraf-exp shrink-0 p-1 -ml-1 rounded hover:bg-ink-700/40 cursor-pointer" data-sku="${esc(r.sku)}" data-pid="${esc(r.produto_id)}" aria-label="Ver estoque por tamanho" aria-expanded="false"><i data-lucide="chevron-right" class="w-4 h-4 text-slate-500 transition-transform"></i></button>
      <span class="text-[11px] text-slate-500 w-5 text-right tnum">${i + 1}</span>
      <div class="min-w-0 flex-1">
        <a href="${esc(url)}" target="_blank" rel="noopener noreferrer" title="${esc(r.nome)}" class="text-sm text-slate-200 hover:text-brand-blue transition-colors break-words">${esc(r.nome)}</a>
        <p class="text-[11px] text-slate-500 tnum">${nBR(r.views)} visitas · ${nBR(r.sold)} ${r.sold === 1 ? 'venda' : 'vendas'}${estTxt(r)}</p>
      </div>
      ${gesTag(metricRight, accent)}
    </div>
    <div class="gtraf-detail hidden mt-2 pl-6"></div>
  </div>`;
}

// canais (channels) seguem no ga4.json — insumo do Plano 045; a faixa saiu da UI (2026-07-06)

async function renderTrafego() {
  if (!GA4) {
    $('ges-body').innerHTML = '<p class="text-sm text-slate-500 p-3">Carregando tráfego…</p>';
    try {
      const r = await fetch('api/data.php?f=ga4', { cache: 'no-store' });
      GA4 = r.ok ? await r.json() : { status: 'error', reason: 'HTTP ' + r.status };
    } catch (_) { GA4 = { status: 'error', reason: 'rede' }; }
  }
  drawTrafego();
}

// Sugestões automáticas do Tráfego×Vendas (regras, sem IA). Calibrável.
const SUGEST = { estoque_alto: 10, top: 12 };  // "estoque alto" = parado com >= 10 un

function sugestoesTrafego(rows) {
  const est = (r) => (r.estoque == null ? 0 : r.estoque);
  const mv = rows.filter((r) => r.quadrante === 'muito_visto_pouco_vendido');
  // 1) Repor (gap): esgotado + muita visita → a venda trava por falta de estoque
  const repor = rows.filter((r) => est(r) <= 0)
    .sort((a, b) => b.views - a.views).slice(0, SUGEST.top);
  // 2) Promoção: muito visto/pouco vendido COM estoque alto parado → girar
  const promocao = mv.filter((r) => est(r) >= SUGEST.estoque_alto)
    .sort((a, b) => est(b) - est(a)).slice(0, SUGEST.top);
  // 3) Preço/página: muito visto/pouco vendido com estoque normal (baixo/médio)
  const preco = mv.filter((r) => est(r) > 0 && est(r) < SUGEST.estoque_alto)
    .sort((a, b) => (b.score_revisar || 0) - (a.score_revisar || 0)).slice(0, SUGEST.top);
  return { repor, promocao, preco };
}

function sugRow(r, i) {
  const url = LOJA_URL + (r.page || '');
  const est = (r.estoque == null) ? ''
    : (r.estoque <= 0 ? '<span class="text-brand-red font-medium">esgotado</span>'
                      : nBR(r.estoque) + ' em estoque');
  return `<div class="py-1.5 border-b border-line/40 last:border-0">
    <div class="flex items-center gap-2">
      <button class="gtraf-exp shrink-0 p-1 -ml-1 rounded hover:bg-ink-700/40 cursor-pointer" data-sku="${esc(r.sku)}" data-pid="${esc(r.produto_id)}" aria-label="Ver estoque por tamanho" aria-expanded="false"><i data-lucide="chevron-right" class="w-4 h-4 text-slate-500 transition-transform"></i></button>
      <span class="text-[11px] text-slate-500 w-5 text-right tnum shrink-0">${i + 1}</span>
      <a href="${esc(url)}" target="_blank" rel="noopener noreferrer" class="flex-1 min-w-0 text-sm text-slate-200 hover:text-brand-blue break-words">${esc(r.nome)}</a>
      <span class="text-[11px] text-slate-500 tnum shrink-0 text-right">${nBR(r.views)} visitas · ${nBR(r.sold)} ${r.sold === 1 ? 'venda' : 'vendas'}${est ? ' · ' + est : ''}</span>
    </div>
    <div class="gtraf-detail hidden mt-2 pl-7"></div>
  </div>`;
}

function sugBloco(titulo, hint, icone, cor, rows) {
  return `<div class="mb-4 last:mb-0">
    <div class="flex items-center gap-2 mb-0.5"><i data-lucide="${icone}" class="w-4 h-4" style="color:${cor}"></i>
      <h4 class="font-display font-semibold text-white text-sm">${titulo} <span class="text-slate-500 font-normal">(${rows.length})</span></h4></div>
    <p class="text-[11px] text-slate-500 mb-1.5">${hint}</p>
    <div>${rows.length ? rows.map(sugRow).join('') : '<p class="text-sm text-slate-500 py-2">Nada nesta janela.</p>'}</div>
  </div>`;
}

function drawTrafego() {
  const d = GA4 || {};
  if (d.status !== 'ok') {
    const msg = d.status === 'awaiting_credentials'
      ? 'Aguardando credencial do GA4 no servidor — o cruzamento roda localmente por ora.'
      : 'Tráfego indisponível' + (d.reason ? ' — ' + esc(d.reason) : '') + '.';
    $('ges-body').innerHTML = `<div class="card rounded-2xl p-5"><p class="text-sm text-slate-400">${msg}</p></div>`;
    return;
  }
  const wins = d.windows || {};
  /* 'custom' não tem janela própria no ga4.json — os quadrantes vêm prontos do
     collector, por janela fixa. Ele lê a de 30d, e a ressalva do modo
     'aproximado' é o que impede a tela de mentir sobre isso. */
  if (GA4_WIN !== 'custom' && !wins[GA4_WIN]) GA4_WIN = wins['30d'] ? '30d' : (Object.keys(wins)[0] || '30d');
  const w = wins[GA4_WIN === 'custom' ? '30d' : GA4_WIN] || {};
  const arv = w.categorias_arvore || [];
  /* `cat_ids` (plano 157) traz o nó E os ancestrais, então filtrar por uma MÃE já
     inclui as filhas sem caminhar a árvore aqui. O fallback para `cats` existe
     porque o ga4.json e o front sobem por canais de deploy DIFERENTES: um front
     novo pode encontrar um JSON antigo. */
  const inCat = (r) => !GA4_CAT || (r.cat_ids || []).includes(GA4_CAT) || (r.cats || []).includes(GA4_CAT);
  const mv = (w.muito_visto_pouco_vendido || []).filter(inCat);
  const bc = (w.boa_conversao_pouca_visibilidade || []).filter(inCat);
  const cross = (w.cross || []).filter(inCat);
  const raizes = arv.filter((n) => !n.pai).slice(0, 8);
  const filhasDe = (id) => arv.filter((n) => n.pai === id).sort((a, b) => b.conv_rate - a.conv_rate);
  const nomeDe = (id) => (arv.find((n) => n.id === id) || {}).nome || id;

  const campeao = (n) => n.top_conversao ? `<p class="pl-3 pb-2 text-[12px] text-slate-500">
      melhor conversão aqui: <a href="${esc(LOJA_URL + n.top_conversao.page)}" target="_blank" rel="noopener noreferrer"
      class="text-slate-300 hover:text-brand-blue underline-offset-2 hover:underline">${esc(n.top_conversao.nome)}</a>
      · ${n.top_conversao.conv_rate}% (${nBR(n.top_conversao.sold)} ${n.top_conversao.sold === 1 ? 'venda' : 'vendas'} em ${nBR(n.top_conversao.views)} visitas)</p>` : '';

  const linhaFilha = (n) => `
    <button type="button" data-cat="${esc(n.id)}"
      class="gcat-btn w-full text-left min-h-11 flex items-center gap-3 px-3 py-2 rounded-lg hover:bg-ink-700/40 ${GA4_CAT === n.id ? 'bg-brand-blue/10 ring-1 ring-brand-blue' : ''}">
      <span class="flex-1 min-w-0 text-sm text-slate-200 truncate">${esc(n.nome)}</span>
      <span class="text-[12px] text-slate-500 tnum shrink-0">${nBR(n.produtos)} prod · ${nBR(n.views)} visitas · ${nBR(n.sold)} vendas</span>
      <span class="text-sm font-semibold tnum shrink-0 w-16 text-right ${n.conv_rate >= 1 ? 'text-brand-green' : 'text-slate-400'}">${n.conv_rate}%</span>
    </button>${campeao(n)}`;

  const blocoRaiz = (n) => {
    const kids = filhasDe(n.id);
    const aberta = GA4_CAT_ABERTA === n.id;
    return `<div class="card rounded-2xl overflow-hidden">
      <button type="button" data-abre="${esc(n.id)}"
        class="gcat-head w-full text-left min-h-11 flex items-center gap-3 px-4 py-3 hover:bg-ink-700/30 cursor-pointer">
        <i data-lucide="${aberta ? 'chevron-down' : 'chevron-right'}" class="w-4 h-4 text-slate-500 shrink-0"></i>
        <span class="flex-1 min-w-0 font-medium text-white truncate">${esc(n.nome)}</span>
        <span class="text-[12px] text-slate-500 tnum shrink-0">${nBR(n.produtos)} produtos · ${nBR(n.views)} visitas · ${nBR(n.sold)} vendas</span>
      </button>
      ${aberta ? `<div class="border-t border-line px-1 pb-1">
        ${kids.length ? kids.map(linhaFilha).join('')
                      : '<p class="px-3 py-2 text-sm text-slate-500">Sem subcategoria com tráfego nesta janela.</p>'}
        ${n.direto ? `<button type="button" data-cat="${esc(n.id)}"
           class="gcat-btn w-full text-left min-h-11 flex items-center gap-3 px-3 py-2 rounded-lg hover:bg-ink-700/40 border-t border-line/60 ${GA4_CAT === n.id ? 'bg-brand-blue/10 ring-1 ring-brand-blue' : ''}">
           <span class="flex-1 text-sm text-slate-400 italic">só em ${esc(n.nome)}, sem subcategoria</span>
           <span class="text-[12px] text-slate-500 tnum">${nBR(n.direto)} produto${n.direto === 1 ? '' : 's'}</span>
         </button>` : ''}
      </div>` : ''}
    </div>`;
  };
  const sug = sugestoesTrafego(cross);

  $('ges-body').innerHTML = `
    <div class="mb-3">${periodoControl({
      id: 'ga4', valor: GA4_WIN, de: GA4_DE, ate: GA4_ATE, modo: 'aproximado',
      nota: 'visitas do site (GA4) × vendas da Loja, na janela',
    })}</div>
    ${raizes.length ? `
    <div class="flex items-center gap-2 mb-2">
      <i data-lucide="folder-tree" class="w-4 h-4 text-brand-blue"></i>
      <h3 class="font-display font-semibold text-white text-sm">Categorias</h3>
      <span class="text-[12px] text-slate-500">clique para abrir as subcategorias</span>
      ${GA4_CAT ? `<button id="gtraf-cat-clear" class="ml-auto min-h-11 px-3 text-sm rounded-lg text-slate-400 hover:text-white cursor-pointer">Limpar filtro: ${esc(nomeDe(GA4_CAT))}</button>` : ''}
    </div>
    <div class="space-y-2 mb-2" id="gtraf-cats">${raizes.map(blocoRaiz).join('')}</div>
    <p class="text-[12px] text-slate-500 mb-4">
      Um produto pode estar em várias categorias ao mesmo tempo — uma camiseta oversized masculina em promoção
      conta em Masculino, Camisetas e Outlet. Por isso a soma das categorias supera o total de
      <b>${nBR((w.soma_supera_total || {}).produtos_no_cross || cross.length)}</b> produtos com tráfego.
      A conversão aparece nas subcategorias, onde é comparável: a da categoria-mãe é a média de tudo que está dentro dela.
      Só entram produtos com pelo menos 30 visitas na janela.
    </p>` : ''}
    <h3 class="font-display font-semibold text-white text-sm mb-2 flex items-center gap-2"><i data-lucide="repeat" class="w-4 h-4 text-brand-blue"></i>Conversões</h3>
    <div class="grid md:grid-cols-2 gap-3">
      <div class="card rounded-2xl p-4 min-w-0">
        <div class="flex items-center gap-2 mb-1"><i data-lucide="alert-triangle" class="w-4 h-4 text-brand-amber"></i><h3 class="font-display font-semibold text-white text-sm">Muito visto, pouco vendido</h3></div>
        <p class="text-[11px] text-slate-500 mb-2">Tráfego alto e quase nenhuma venda → revisar preço, foto ou página. Talvez não valha anúncio.</p>
        <div>${mv.length ? mv.map((r, i) => trafItem(r, i, C.amber, r.sold ? ('conv ' + r.conv_rate + '%') : 'sem venda')).join('') : '<p class="text-sm text-slate-500 py-3">Nada nesta janela.</p>'}</div>
      </div>
      <div class="card rounded-2xl p-4 min-w-0">
        <div class="flex items-center gap-2 mb-1"><i data-lucide="rocket" class="w-4 h-4 text-brand-green"></i><h3 class="font-display font-semibold text-white text-sm">Converte bem, pouco visto</h3></div>
        <p class="text-[11px] text-slate-500 mb-2">Vende bem com pouca visita → dar palco / jogar como anúncio.</p>
        <div>${bc.length ? bc.map((r, i) => trafItem(r, i, C.green, 'conv ' + r.conv_rate + '%')).join('') : '<p class="text-sm text-slate-500 py-3">Nada nesta janela.</p>'}</div>
      </div>
    </div>
    <details open class="card rounded-2xl p-4 mt-3">
      <summary class="cursor-pointer flex items-center gap-2 text-sm font-display font-semibold text-white select-none">
        <i data-lucide="lightbulb" class="w-4 h-4 text-brand-amber"></i>O que fazer
        <span class="text-[11px] text-slate-500 font-normal ml-1">sugestões automáticas · tráfego × vendas × estoque, na janela</span>
      </summary>
      <div class="mt-3">
        ${sugBloco('Repor estoque', 'Muita procura e esgotado — a venda trava por falta de estoque, não por preço.', 'package', C.red, sug.repor)}
        ${sugBloco('Sugerir promoção', 'Estoque alto parado com muita visita e pouca saída — girar com promoção.', 'tag', C.amber, sug.promocao)}
        ${sugBloco('Revisar preço / página', 'Muito visto, pouco vendido, com estoque — provável preço, foto ou página.', 'pencil', C.blue, sug.preco)}
        <!-- espaço p/ crescer: novos blocos de sugestão entram aqui -->
      </div>
    </details>
    <details class="card rounded-2xl p-4 mt-3">
      <summary class="cursor-pointer text-sm text-slate-300">Todos os produtos com tráfego (${cross.length}) · por visitas</summary>
      <div class="mt-3 overflow-x-auto"><table class="w-full text-sm min-w-[640px]">
        <thead><tr class="text-left text-[11px] uppercase tracking-wider text-slate-500"><th class="py-1 pr-3"></th><th class="py-1 pr-3">Produto</th><th class="py-1 pr-3 text-right">Visitas</th><th class="py-1 pr-3 text-right">Vendas</th><th class="py-1 pr-3 text-right">Conv%</th><th class="py-1 pr-3 text-right">Estoque</th></tr></thead>
        <tbody>${cross.map((r) => `<tr class="border-t border-line/40"><td class="py-1.5 pr-1"><button class="gtraf-exp p-1 rounded hover:bg-ink-700/40 cursor-pointer" data-sku="${esc(r.sku)}" data-pid="${esc(r.produto_id)}" aria-label="Ver estoque por tamanho" aria-expanded="false"><i data-lucide="chevron-right" class="w-4 h-4 text-slate-500 transition-transform"></i></button></td><td class="py-1.5 pr-3"><a href="${LOJA_URL}${esc(r.page)}" target="_blank" rel="noopener noreferrer" class="text-slate-200 hover:text-brand-blue">${esc(r.nome)}</a></td><td class="py-1.5 pr-3 text-right tnum text-slate-300">${nBR(r.views)}</td><td class="py-1.5 pr-3 text-right tnum text-slate-300">${nBR(r.sold)}</td><td class="py-1.5 pr-3 text-right tnum text-slate-400">${r.conv_rate}</td><td class="py-1.5 pr-3 text-right tnum ${r.estoque <= 0 ? 'text-brand-red' : 'text-slate-400'}">${r.estoque <= 0 ? 'esgotado' : nBR(r.estoque)}</td></tr><tr><td colspan="6" class="gtraf-detail hidden px-3 pb-2"></td></tr>`).join('')}</tbody>
      </table></div>
    </details>
    <p class="text-[11px] text-slate-600 mt-3">Conversão = vendas por 100 visitas (proxy — o GA4 da loja não mede a compra; a venda vem da Loja Integrada). Listas ranqueadas e limitadas; cortes calibráveis.</p>`;

  periodoBind($('ges-body'), { id: 'ga4', de: GA4_DE, ate: GA4_ATE,
    onChange: (v, r) => { GA4_WIN = v; GA4_DE = r.de; GA4_ATE = r.ate; drawTrafego(); } });
  document.querySelectorAll('.gcat-head').forEach((b) => b.addEventListener('click', () => {
    GA4_CAT_ABERTA = (GA4_CAT_ABERTA === b.dataset.abre) ? null : b.dataset.abre;
    drawTrafego();
  }));
  document.querySelectorAll('.gcat-btn').forEach((b) => b.addEventListener('click', (e) => {
    if (e.target.closest('a')) return;   // o link do produto campeão abre o site, não filtra
    GA4_CAT = (GA4_CAT === b.dataset.cat) ? null : b.dataset.cat;
    drawTrafego();
  }));
  const catClear = $('gtraf-cat-clear');
  if (catClear) catClear.addEventListener('click', () => { GA4_CAT = null; drawTrafego(); });
  document.querySelectorAll('.gtraf-exp').forEach((b) => b.addEventListener('click', () => toggleTrafVariacoes(b)));
  lucide.createIcons();
}

// Estoque por variação AO VIVO no Tráfego (Plano 050) — leitura pura; cache por produto na sessão da aba.
const TRAF_VARS = {};   // produto_id -> vars carregadas
async function toggleTrafVariacoes(btn) {
  const det = btn.closest('div, td').parentElement.querySelector('.gtraf-detail')
    || btn.closest('tr').nextElementSibling?.querySelector('.gtraf-detail');
  if (!det) return;
  const chev = btn.querySelector('svg, i');   // lucide.createIcons() troca <i data-lucide> por <svg>
  const open = det.classList.contains('hidden');
  det.classList.toggle('hidden', !open);
  chev.style.transform = open ? 'rotate(90deg)' : '';
  btn.setAttribute('aria-expanded', String(open));
  if (!open || det.dataset.loaded) return;
  det.innerHTML = '<p class="text-xs text-slate-500 py-2">Carregando estoque por tamanho…</p>';
  let vars = TRAF_VARS[btn.dataset.pid];
  if (!vars) {
    const pai = await produtoPorSku(btn.dataset.sku);
    if (pai && pai.filhos && pai.filhos.length) vars = await fetchVariacoes(pai);
    else if (pai) { const e = await lojaProxy('produto_estoque/' + pai.id).then((j) => (j && j.data) || null).catch(() => null); vars = [{ ...pai, _qtd: e ? qtdDe(e) : null }]; }
    TRAF_VARS[btn.dataset.pid] = vars || [];
  }
  det.innerHTML = (vars && vars.length)
    ? `<div class="overflow-x-auto">${varTableRO(vars)}</div><p class="text-[11px] text-slate-600 mt-1">estoque ao vivo da Loja Integrada · somente leitura</p>`
    : '<p class="text-xs text-slate-500 py-2">Não achei as variações desse produto ao vivo.</p>';
  det.dataset.loaded = '1';
  lucide.createIcons();
}

function filtrarLocal(rows, q, draw) {
  q = (q || '').trim().toLowerCase();
  draw(q ? rows.filter((r) => ((r.nome || '') + ' ' + (r.sku || '')).toLowerCase().includes(q)) : rows);
}

/* ====================== PRODUTOS — espelho ao vivo, somente leitura (Plano 051) ======================
   Decisão do operador 2026-07-06: o painel NÃO altera produto/estoque — só mostra o que está
   na Loja Integrada. Sem criar/editar/excluir/ativar; o backend também recusa (loja_write.php). */
let PROD_FILTRO = 'todos';
let PROD_ROWS = [];
let PROD_OFFSET = 0;    // offset bruto na LI (conta objetos crus, antes do filtro local)
let PROD_TOTAL = null;  // meta.total_count da LI; null = a API não devolveu meta nesta consulta

function renderProdutos() {
  $('ges-body').innerHTML = `
    <div class="card rounded-2xl p-4 space-y-3">
      <div class="flex flex-wrap gap-2 items-center">
        <div class="flex gap-1" id="prod-filtros">
          <button data-f="todos"    class="pf-btn cursor-pointer px-3 py-1.5 text-sm rounded-lg bg-brand-blue text-white">Todos</button>
          <button data-f="ativos"   class="pf-btn cursor-pointer px-3 py-1.5 text-sm rounded-lg text-slate-400">Ativos</button>
          <button data-f="inativos" class="pf-btn cursor-pointer px-3 py-1.5 text-sm rounded-lg text-slate-400">Inativos</button>
        </div>
        <input id="prod-busca" placeholder="buscar por nome ou SKU · Enter busca no catálogo" class="flex-1 min-w-[200px] bg-ink-700/60 border border-line rounded-lg px-3 py-2 text-sm text-white outline-none focus:border-brand-blue">
        <button id="prod-recarregar" class="cursor-pointer px-3 py-2 rounded-lg bg-brand-blue/15 text-brand-blue hover:bg-brand-blue/25 text-sm">Recarregar</button>
        ${gesTag('espelho ao vivo · somente leitura', C.cyan)}
        ${frescorBadge(LOJA_MTIME, INDICE_VIVO ? 'catálogo ao vivo' : 'catálogo')}
      </div>
      <p class="text-[11px] text-slate-500">Espelho da Loja Integrada. Para alterar estoque/produto, use o painel da própria LI. Sem busca: principais ao vivo (use <b>Ativos</b> p/ evitar rascunhos). Digitando: busca por <b>nome</b> no catálogo. Clique no produto para ver o estoque por tamanho.</p>
    </div>
    <div class="card rounded-2xl p-2 sm:p-4 mt-3 overflow-x-auto"><div id="prod-list"><p class="text-sm text-slate-500 p-3">Carregando…</p></div></div>
    <div class="text-center mt-3"><button id="prod-mais" class="hidden cursor-pointer px-4 py-2 rounded-lg bg-ink-700/60 text-slate-300 hover:text-white text-sm">Carregar mais</button></div>`;
  document.querySelectorAll('.pf-btn').forEach((b) => b.addEventListener('click', () => {
    PROD_FILTRO = b.dataset.f;
    document.querySelectorAll('.pf-btn').forEach((x) => { const on = x.dataset.f === PROD_FILTRO; x.classList.toggle('bg-brand-blue', on); x.classList.toggle('text-white', on); x.classList.toggle('text-slate-400', !on); });
    carregarProdutos(true);
  }));
  $('prod-recarregar').addEventListener('click', () => carregarProdutos(true));
  $('prod-mais').addEventListener('click', () => carregarProdutos(false));
  $('prod-busca').addEventListener('input', () => {
    const q = $('prod-busca').value.trim();
    drawProdutos(q ? buscarIndice(q).map(idxToProdutoRow) : PROD_ROWS);
  });
  $('prod-busca').addEventListener('keydown', (e) => { if (e.key === 'Enter') buscaProdutoSku($('prod-busca').value.trim()); });
  carregarProdutos(true);
}

// carrega principais ao vivo, paginando por offset. reset=true zera e busca a 1ª página.
async function carregarProdutos(reset) {
  if (reset) { PROD_ROWS = []; PROD_OFFSET = 0; PROD_TOTAL = null; }
  if (reset) $('prod-list').innerHTML = '<p class="text-sm text-slate-500 p-3">Carregando…</p>';
  const limit = 80;
  let path = `produto/?limit=${limit}&offset=${PROD_OFFSET}`;
  if (PROD_FILTRO === 'ativos') path += '&ativo=true';
  if (PROD_FILTRO === 'inativos') path += '&ativo=false';
  const j = await lojaProxy(path);
  const objs = (j && j.data && j.data.objects) || [];
  const meta = j && j.data && j.data.meta;
  if (meta && typeof meta.total_count === 'number') PROD_TOTAL = meta.total_count;
  PROD_OFFSET += objs.length;
  // só produtos principais: normal + pai (atributo). Esconde filhos (atributo_opcao) e removidos (lixeira).
  const novos = objs.filter((o) => o.tipo !== 'atributo_opcao' && !o.removido)
    .map((o) => ({ produto_id: String(o.id), nome: prodNome(o), sku: o.sku || '', ativo: !!o.ativo, comVariacao: o.tipo === 'atributo', filhos: o.filhos || [] }));
  PROD_ROWS = reset ? novos : PROD_ROWS.concat(novos);
  drawProdutos(PROD_ROWS);
  // sem meta.total_count: heurística — página cheia sugere que ainda há mais (Plano 051)
  const podeMais = PROD_TOTAL != null ? PROD_OFFSET < PROD_TOTAL : objs.length === limit;
  $('prod-mais').classList.toggle('hidden', !podeMais);
}

async function buscaProdutoSku(q) {
  if (!q) { drawProdutos(PROD_ROWS); return; }
  const m = buscarIndice(q);                              // Enter por NOME (índice) primeiro
  if (m.length) {
    $('prod-list').innerHTML = '<p class="text-sm text-slate-500 p-3">Carregando…</p>';
    drawProdutos(await Promise.all(m.map(idxToProdutoRowLive)));
    return;
  }
  const o = await produtoPorSku(q);                       // senão, SKU exato ao vivo
  if (!o) { $('prod-list').innerHTML = `<p class="text-sm text-slate-500 p-3">Nenhum produto com SKU exato “${esc(q)}”.</p>`; return; }
  drawProdutos([{ produto_id: String(o.id), nome: prodNome(o), sku: o.sku || '', ativo: !!o.ativo, comVariacao: o.tipo === 'atributo', filhos: o.filhos || [] }]);
}

function drawProdutos(rows) {
  const list = $('prod-list');
  if (!rows.length) { list.innerHTML = '<p class="text-sm text-slate-500 p-3">Nenhum produto no filtro.</p>'; return; }
  list.innerHTML = rows.map((p, i) => `
    <div class="prod-parent border-b border-line" data-sku="${esc(p.sku)}" data-i="${i}">
      <div class="flex items-center gap-3 py-3 px-2">
        <button class="prod-exp flex items-center gap-2 flex-1 min-w-0 text-left cursor-pointer hover:opacity-80">
          <i data-lucide="chevron-right" class="prod-chev w-4 h-4 text-slate-400 transition-transform shrink-0"></i>
          <span class="flex-1 min-w-0"><span class="text-white">${esc(p.nome)}</span>
            <span class="block text-[11px] text-slate-500">${esc(p.sku)}${p.comVariacao ? ' · com variações' : ''}</span></span>
        </button>
        <span class="prod-status">${p.ativo ? gesTag('ativo', C.green) : gesTag('inativo', C.red)}</span>
        ${prodLinkIcone(p)}
        <span class="es-tot text-[11px] text-slate-500 tnum w-20 text-right shrink-0">…</span>
      </div>
      <div class="prod-detail hidden pb-3 px-2"></div>
    </div>`).join('');
  list.querySelectorAll('.prod-parent').forEach((node) => {
    const row = rows[+node.dataset.i];
    node.querySelector('.prod-exp').addEventListener('click', () => toggleProdutoParent(node, row));
  });
  lucide.createIcons();
}

// expand = variações (ou o próprio produto, se não tiver) somente leitura, com estoque ao vivo.
async function toggleProdutoParent(node, row) {
  const det = node.querySelector('.prod-detail');
  const chev = node.querySelector('.prod-chev');
  if (!det.classList.contains('hidden')) { det.classList.add('hidden'); chev.style.transform = ''; return; }
  chev.style.transform = 'rotate(90deg)'; det.classList.remove('hidden');
  det.innerHTML = '<p class="text-xs text-slate-500 py-2">Carregando variações ao vivo…</p>';
  const pai = await produtoPorSku(row.sku);
  let vars = pai && pai.filhos && pai.filhos.length ? await fetchVariacoes(pai) : [];
  if (!vars.length && pai) {
    const e = await lojaProxy('produto_estoque/' + pai.id).then((j) => (j && j.data) || null).catch(() => null);
    vars = [{ ...pai, _qtd: e ? qtdDe(e) : null }];
  }
  if (!vars.length) { det.innerHTML = '<p class="text-xs text-slate-500 py-2">Produto não encontrado ao vivo.</p>'; return; }
  det.innerHTML = varTableRO(vars);
  const tot = vars.reduce((s, o) => s + (o._qtd || 0), 0);
  const totEl = node.querySelector('.es-tot');
  totEl.textContent = tot <= 0 ? 'esgotado' : nf(tot) + ' un';
  totEl.className = 'es-tot text-[11px] tnum w-20 text-right shrink-0 ' + (tot <= 0 ? 'text-brand-red' : 'text-slate-400');
}

// Tabela de variações SOMENTE LEITURA (Planos 051/050): tamanho · SKU · estoque · status.
function varTableRO(vars) {
  const tot = vars.reduce((s, o) => s + (o._qtd || 0), 0);
  return `<table class="w-full text-sm min-w-[420px]"><tbody>
    ${vars.map((o) => `<tr class="border-t border-line/60">
      <td class="py-2 pr-3 w-16">${gesTag(sizeLabel(o), C.slate)}</td>
      <td class="py-2 pr-3 text-slate-400 text-[11px]">${esc(o.sku || '')}</td>
      <td class="py-2 pr-3 text-right tnum ${(o._qtd || 0) <= 0 ? 'text-brand-red' : 'text-slate-200'}">${(o._qtd || 0) <= 0 ? 'esgotado' : nf(o._qtd) + ' un'}</td>
      <td class="py-2 pl-3">${o.ativo ? gesTag('ativo', C.green) : gesTag('inativo', C.red)}</td>
    </tr>`).join('')}
    <tr class="border-t border-line"><td class="py-2 pr-3 text-[11px] text-slate-500" colspan="2">total</td>
      <td class="py-2 pr-3 text-right tnum font-semibold ${tot <= 0 ? 'text-brand-red' : 'text-white'}">${nf(tot)} un</td><td></td></tr>
  </tbody></table>`;
}

/* ====================== PROCESSOS (Plano 111) — relatórios de produção.
   Fonte: api/producao.php, que agrega producao_apontamentos (Plano 108).
   Um fetch por janela; cache próprio. A lista de OPs é compacta e expande ao
   clicar (a fábrica gera muita ordem — tabela cheia vira rolagem infinita). ====================== */
let PROC_DATA = null;
let PROC_WIN  = '30';                 // 'hoje' | '7' | '30' | 'custom'
let PROC_DE = null, PROC_ATE = null;  // usados só quando PROC_WIN === 'custom'
const PROC_ABERTAS = new Set();       // ids de OP expandidas

const PROC_LABEL = { corte: 'Corte', estamparia: 'Estamparia', costura: 'Costura', arremate: 'Arremate', estoque: 'Estoque' };
const PROC_COR   = { corte: C.violet, estamparia: C.blue, costura: C.green, arremate: C.amber, estoque: C.pink };

/** janela ativa → {de, ate} em YYYY-MM-DD (America/Sao_Paulo, igual ao backend) */
function procRange() {
  if (PROC_WIN === 'custom' && PROC_DE && PROC_ATE) return { de: PROC_DE, ate: PROC_ATE };
  const hoje = new Date();
  const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const dias = PROC_WIN === 'hoje' ? 0 : (PROC_WIN === '7' ? 6 : 29);
  const de = new Date(hoje); de.setDate(de.getDate() - dias);
  return { de: iso(de), ate: iso(hoje) };
}

/** segundos → "22 min" / "1h45" / "—" */
function procDur(s) {
  if (s == null) return '—';
  if (s < 60) return `${s}s`;
  const min = Math.round(s / 60);
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60), m = min % 60;
  return m ? `${h}h${String(m).padStart(2, '0')}` : `${h}h`;
}

async function renderProcessos() {
  const box = $('ges-body');
  box.innerHTML = awaitingCard({ icon: 'factory', title: 'Carregando produção…', message: 'Buscando os apontamentos do período.' });
  const win = PROC_WIN, { de, ate } = procRange();
  const j = await fetch(`api/producao.php?de=${de}&ate=${ate}`, { cache: 'no-store' })
    .then((r) => r.json()).catch(() => null);
  // guarda de corrida — descarta resposta velha (padrão de fetchCupons)
  if (GES_TAB !== 'processos' || win !== PROC_WIN) return;
  if (!j || j.ok === false) { box.innerHTML = ''; showError('Não consegui carregar a produção.'); return; }
  PROC_DATA = j;
  drawProcessos();
}

function drawProcessos() {
  const d = PROC_DATA; if (!d) return;
  const box = $('ges-body');
  const winBtns = [['hoje', 'Hoje'], ['7', '7 dias'], ['30', '30 dias'], ['custom', 'Personalizado']].map(([k, label]) =>
    `<button data-pwin="${k}" class="pwin-btn min-h-11 cursor-pointer px-3 text-sm rounded-lg ${k === PROC_WIN ? 'bg-brand-blue text-white' : 'text-slate-400 hover:text-white'}">${label}</button>`).join('');

  const custom = PROC_WIN === 'custom'
    ? `<div class="flex flex-wrap items-center gap-2 mt-2">
         <input type="date" id="proc-de"  value="${esc(d.de)}"  class="bg-ink-700 border border-line rounded-lg px-2 py-1.5 text-sm text-slate-200" />
         <span class="text-slate-500 text-sm">até</span>
         <input type="date" id="proc-ate" value="${esc(d.ate)}" class="bg-ink-700 border border-line rounded-lg px-2 py-1.5 text-sm text-slate-200" />
         <button id="proc-go" class="min-h-11 px-3 text-sm rounded-lg bg-brand-blue text-white cursor-pointer">Aplicar</button>
       </div>` : '';

  const cards = d.etapas.map((e) => `
    <div class="card rounded-2xl p-4">
      <p class="text-[11px] uppercase tracking-wider text-slate-500">${esc(PROC_LABEL[e] || e)}</p>
      <p class="font-display text-2xl font-bold text-white tabular-nums mt-1">${nf(d.por_setor[e] || 0)}</p>
      <p class="text-[11px] text-slate-500 mt-0.5">peças · média ${esc(procDur(d.gargalos[e]))}</p>
    </div>`).join('');

  box.innerHTML = `
    <div class="card rounded-2xl p-4 mb-4">
      <div class="flex items-center gap-2 mb-3">
        <i data-lucide="factory" class="w-4 h-4 text-brand-blue"></i>
        <h3 class="font-display font-semibold text-white text-sm">Processos</h3>
        <span class="text-[11px] text-slate-500">· ${nf(d.total)} peças no período</span>
      </div>
      <div class="flex gap-1 flex-wrap">${winBtns}</div>
      ${custom}
    </div>

    <div class="grid grid-cols-2 lg:grid-cols-5 gap-3 mb-4">${cards}</div>

    <div class="grid lg:grid-cols-2 gap-4 mb-4">
      <div class="card rounded-2xl p-4">
        <h4 class="text-sm font-semibold text-white mb-3">Produção por setor</h4>
        <div class="h-64"><canvas id="chart-proc-setor"></canvas></div>
      </div>
      <div class="card rounded-2xl p-4">
        <h4 class="text-sm font-semibold text-white mb-3">Evolução da produção</h4>
        <div class="h-64"><canvas id="chart-proc-serie"></canvas></div>
      </div>
    </div>

    <div class="card rounded-2xl p-4 mb-4">
      <h4 class="text-sm font-semibold text-white mb-3">Planejado por tamanho <span class="text-[11px] font-normal text-slate-500">· o que foi pedido nas fichas em aberto</span></h4>
      <div class="h-72"><canvas id="chart-proc-tam"></canvas></div>
    </div>

    <div class="card rounded-2xl p-4">
      <h4 class="text-sm font-semibold text-white mb-3">Ordens de produção <span class="text-[11px] text-slate-500 font-normal">· clique para abrir</span></h4>
      <div id="proc-ops" class="space-y-1.5"></div>
    </div>`;

  drawProcCharts();
  drawProcOps();

  document.querySelectorAll('.pwin-btn').forEach((b) => b.addEventListener('click', () => {
    PROC_WIN = b.dataset.pwin;
    if (PROC_WIN === 'custom') { PROC_DE = PROC_DE || d.de; PROC_ATE = PROC_ATE || d.ate; }
    renderProcessos();
  }));
  const go = $('proc-go');
  if (go) go.addEventListener('click', () => {
    PROC_DE = $('proc-de').value; PROC_ATE = $('proc-ate').value;
    if (PROC_DE && PROC_ATE) renderProcessos();
  });
  lucide.createIcons();
}

function drawProcCharts() {
  const d = PROC_DATA;

  mkChart('chart-proc-setor', 'bar', {
    labels: d.etapas.map((e) => PROC_LABEL[e] || e),
    datasets: [{ data: d.etapas.map((e) => d.por_setor[e] || 0),
                 backgroundColor: barFillArr(d.etapas.map((e) => PROC_COR[e])), borderRadius: 6 }],
  }, { indexAxis: 'y', plugins: { legend: { display: false } }, scales: { x: axisX(), y: axisYcat() } });

  mkChart('chart-proc-serie', 'line', {
    labels: d.serie.map((p) => p.dia.slice(8) + '/' + p.dia.slice(5, 7)),
    datasets: [{ data: d.serie.map((p) => p.qtd), borderColor: C.blue, backgroundColor: 'rgba(59,130,246,.12)',
                 fill: true, tension: .35, pointRadius: 3 }],
  }, { plugins: { legend: { display: false } }, scales: { x: axisXcat(), y: axisY() } });

  // PLANEJADO por tamanho (2026-07-21): o QR marca só o total, então o mix por tamanho
  // vem da grade das fichas em aberto — é o que foi PEDIDO, não o realizado. Série única.
  const plan = d.planejado_tamanho || {};
  const rotulos = Object.keys(plan);
  mkChart('chart-proc-tam', 'bar', {
    labels: rotulos,
    datasets: [{
      label: 'Planejado',
      data: rotulos.map((r) => plan[r] || 0),
      backgroundColor: barFill(C.violet), borderRadius: 4,
    }],
  }, { plugins: { legend: { display: false } }, scales: { x: axisXcat(), y: axisY() } });
}

function drawProcOps() {
  const d = PROC_DATA, wrap = $('proc-ops');
  if (!d.ops.length) { wrap.innerHTML = '<p class="text-sm text-slate-500">Nenhum apontamento no período.</p>'; return; }

  wrap.innerHTML = d.ops.map((o) => {
    const aberta = PROC_ABERTAS.has(o.id);
    const titulo = [o.cliente, o.nome].filter(Boolean).join(' · ') || o.ref || o.id;
    const fase = o.status === 'concluida' ? 'Concluída' : (PROC_LABEL[o.etapa_atual] || 'Aberta');
    const cor  = o.status === 'concluida' ? 'text-emerald-400' : 'text-brand-amber';
    const det = aberta ? `<div class="px-3 pb-3 pt-1 grid grid-cols-2 sm:grid-cols-5 gap-2">` +
      d.etapas.map((e) => `<div class="rounded-lg px-2 py-1.5" style="background:rgba(255,255,255,.03)">
          <p class="text-[10px] uppercase tracking-wider text-slate-500">${esc(PROC_LABEL[e] || e)}</p>
          <p class="text-sm text-white tabular-nums">${nf(o.produzido[e] || 0)}</p>
        </div>`).join('') + `</div>` : '';
    return `<div class="rounded-xl border border-line overflow-hidden">
      <button type="button" data-op="${esc(o.id)}"
              class="proc-op-btn w-full min-h-11 flex items-center gap-3 px-3 py-2.5 text-left cursor-pointer hover:bg-white/5">
        <i data-lucide="${aberta ? 'chevron-down' : 'chevron-right'}" class="w-4 h-4 text-slate-500 shrink-0"></i>
        <span class="flex-1 min-w-0 text-sm text-slate-200 truncate">${esc(titulo)}</span>
        <span class="text-[11px] ${cor} shrink-0">${esc(fase)}</span>
        <span class="text-sm text-white tabular-nums shrink-0 w-16 text-right">${nf(o.total)}</span>
      </button>${det}</div>`;
  }).join('');

  document.querySelectorAll('.proc-op-btn').forEach((b) => b.addEventListener('click', () => {
    const id = b.dataset.op;
    if (PROC_ABERTAS.has(id)) PROC_ABERTAS.delete(id); else PROC_ABERTAS.add(id);
    drawProcOps();
  }));
  lucide.createIcons();
}

boot();
