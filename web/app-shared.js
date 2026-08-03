/* app-shared.js — base comum às 3 páginas (Orgânico · Anúncios · Loja Integrada).
   Sem build: vanilla JS + Chart.js + Lucide.
   Contém: paleta, helpers, tema, drawer, identidade, MENU entre páginas (buildTopNav),
   e todos os helpers de Chart.js. Cada página carrega este arquivo ANTES do seu app-<página>.js. */

/* Paleta do JS (plano 154). NÃO é só cor de gráfico: `gesTag(texto, C.amber)` monta
   `color:<hex>` sobre fundo claro, então estes tons precisam de contraste de TEXTO,
   não só de preenchimento. Por isso são os mesmos valores de `brand.*` no
   tailwind-config.js — uma paleta só, dois consumidores. Os tons antigos eram um
   passo mais claros para brilhar contra #080511 e dariam ~2:1 sobre branco. */
const C = {
  blue: '#5b4be0', violet: '#6d28d9', amber: '#b45309', pink: '#be185d',
  green: '#047857', red: '#b91c1c', cyan: '#0e7490', slate: '#5c6280',
  grid: 'rgba(20,18,43,0.08)', text: '#4a5170',
  tooltipBg: '#ffffff', tooltipText: '#14122b',
};

const charts = {};

// Páginas do app (menu entre páginas), na forma de ÁRVORE (Plano 117).
// Nó de página: {href,label,ico,key}. Nó de grupo: {label,ico,children:[...]}.
// Fallback estático. Em produção, cada página injeta window.__NAV (já filtrado por papel via PHP).
const PAGES = [
  { label: 'Tráfego', ico: 'trending-up', children: [
    { href: 'index.php',    label: 'Orgânico', ico: 'gauge',     key: 'organico' },
    { href: 'anuncios.php', label: 'Anúncios', ico: 'megaphone', key: 'anuncios' },
  ] },
  { href: 'ficha.php', label: 'Ficha Técnica', ico: 'clipboard-list', key: 'ficha' },
];

// ---------- helpers ----------
const $ = (id) => document.getElementById(id);
const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
const nf = (n) => (n == null ? '—' : new Intl.NumberFormat('pt-BR').format(Math.round(n)));
const compact = (n) => (n == null ? '—' : new Intl.NumberFormat('pt-BR', { notation: 'compact', maximumFractionDigits: 1 }).format(n));
const brl = (n) => (n == null ? '—' : new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(n));
// Escapa dados antes de interpolar em innerHTML/atributos (XSS — ex.: nome/caption vindos da API).
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const li = (t) => `<li class="flex gap-2"><span class="text-slate-500 mt-1">•</span><span>${esc(t)}</span></li>`;
// Selinho da IA: reconhece o provedor (claude | gemini | fallback).
const aiLabel = (src) => { src = String(src || ''); return src.startsWith('claude') ? 'IA · Claude' : src.startsWith('gemini') ? 'IA · Gemini' : 'IA · fallback'; };
// Datas: o back grava ISO (YYYY-MM-DD); o front exibe pt-BR. Parse manual (sem
// new Date('YYYY-MM-DD'), que interpreta como UTC e pode voltar 1 dia no fuso BR).
const dmy = (iso) => { if (!iso) return '—'; const m = String(iso).slice(0, 10).match(/^(\d{4})-(\d{2})-(\d{2})$/); return m ? `${m[3]}/${m[2]}/${m[1]}` : iso; };
const dmd = (iso) => { if (!iso) return ''; const m = String(iso).slice(0, 10).match(/^(\d{4})-(\d{2})-(\d{2})$/); return m ? `${m[3]}/${m[2]}` : iso; };

// Badge de frescor: ts em ms → "dados de Xmin/h/d atrás", âmbar >24h, vermelho >48h.
function frescorBadge(tsMs, rotulo = 'dados') {
  if (!tsMs) return '';
  const h = (Date.now() - tsMs) / 3_600_000;
  const idade = h < 1 ? `${Math.round(h * 60)}min` : h < 48 ? `${Math.round(h)}h` : `${Math.round(h / 24)}d`;
  const cor = h > 48 ? 'text-red-400' : h > 24 ? 'text-amber-400' : 'text-slate-500';
  return `<span class="text-[11px] ${cor}">${rotulo} de ${idade} atrás</span>`;
}

function deltaBadge(v) {
  if (v == null) return '<span class="text-slate-500 text-xs">— sem base anterior</span>';
  const up = v >= 0;
  const col = up ? 'text-brand-green' : 'text-brand-red';
  const ico = up ? 'arrow-up-right' : 'arrow-down-right';
  return `<span class="inline-flex items-center gap-1 ${col} text-xs font-medium tnum">
    <i data-lucide="${ico}" class="w-3.5 h-3.5"></i>${up ? '+' : ''}${v}%</span>`;
}

function showError(msg) {
  const b = $('error-banner');
  if (!b) return;
  b.textContent = msg;
  b.classList.remove('hidden');
}

// ---------- tema (claro, único — plano 154) ----------
// As duas funções continuam existindo com a MESMA assinatura porque 9 páginas
// chamam `applyTheme(currentTheme(), false)` no boot. Manter a porta e esvaziar o
// quarto é um diff muito menor que caçar as 9 chamadas — e evita que uma página
// esquecida quebre com ReferenceError, que é o modo de falha que `node --check`
// não pega. Os argumentos são ignorados de propósito.
function currentTheme() { return 'light'; }
function applyTheme() { if (window.lucide) lucide.createIcons(); }

// ---------- drawer (menu mobile) ----------
function openDrawer() { const d = $('drawer'); if (d) { d.classList.remove('hidden'); lucide.createIcons(); } }
function closeDrawer() { const d = $('drawer'); if (d) d.classList.add('hidden'); }

// Logout via sessão PHP (api/logout.php destrói a sessão e volta pro login).
function loadIdentity() {
  const btn = $('logout-btn');
  if (!btn) return;
  btn.setAttribute('href', 'api/logout.php');
  btn.title = 'Sair do painel';
}

// ---------- identidade do header (logo + nome + subtítulo) ----------
// Roda em TODAS as páginas, inclusive no estado "aguardando credencial".
// Logo default = ícone Emaús LOCAL (não depende de URL externa do Instagram, que expira).
function setIdentity(opts) {
  const o = opts || {};
  const pic = $('acc-pic');
  if (pic) {
    pic.classList.remove('object-cover');
    pic.classList.add('object-contain', 'p-1');
    pic.style.display = '';
    pic.onerror = () => { pic.style.display = 'none'; };
    pic.src = o.pic || 'assets/emaus-icon-white.png';
  }
  if (o.name != null && $('acc-name')) $('acc-name').textContent = o.name;
  if (o.sub != null && $('acc-followers')) $('acc-followers').textContent = o.sub;
}

// ---------- MENU entre páginas ----------
// Plano 117: sidebar agrupada. `active` = chave da página ('organico','gestao'…)
// ou 'gestao:<aba>' para marcar uma aba da Gestão. Grupo nasce aberto se contém o ativo.
function buildTopNav(active) {
  const tree = (window.__NAV && window.__NAV.length) ? window.__NAV : PAGES;
  const base = 'nav-link flex items-center gap-3 rounded-xl px-3 py-2.5 min-h-11 transition-colors cursor-pointer ';
  const off  = 'text-slate-400 hover:text-white hover:bg-ink-700/60';

  ['topnav', 'topnav-mobile'].forEach((cid) => {
    const nav = $(cid);
    if (!nav) return;
    nav.innerHTML = '';

    const link = (no, filho) => {
      const on = no.key === active;
      const a = el('a', (filho ? 'nav-link flex items-center gap-2.5 rounded-lg pl-9 pr-3 py-2 min-h-11 transition-colors cursor-pointer text-[13px] ' : base)
                       + (on ? 'active' : off));
      a.href = no.href;
      if (cid === 'topnav-mobile') a.addEventListener('click', closeDrawer);
      a.innerHTML = filho
        ? `<span>${esc(no.label)}</span>`
        : `<i data-lucide="${esc(no.ico)}" class="nav-ico w-4 h-4"></i><span>${esc(no.label)}</span>`;
      return a;
    };

    tree.forEach((no, i) => {
      const kids = no.children || [];
      if (!kids.length) { nav.appendChild(link(no, false)); return; }

      const dentro = no.key === active || kids.some((k) => k.key === active);
      const wrap = el('div', 'space-y-0.5');

      const head = no.href ? link(no, false) : el('button', base + off + ' w-full text-left');
      if (!no.href) head.innerHTML = `<i data-lucide="${esc(no.ico)}" class="nav-ico w-4 h-4"></i><span class="flex-1">${esc(no.label)}</span>`;
      const chev = el('i', 'w-3.5 h-3.5 shrink-0 text-slate-500');
      chev.setAttribute('data-lucide', dentro ? 'chevron-down' : 'chevron-right');
      head.appendChild(chev);

      const box = el('div', 'space-y-0.5' + (dentro ? '' : ' hidden'));
      kids.forEach((k) => box.appendChild(link(k, true)));

      const toggle = (e) => {
        e.preventDefault(); e.stopPropagation();
        const fechado = box.classList.toggle('hidden');
        chev.setAttribute('data-lucide', fechado ? 'chevron-right' : 'chevron-down');
        if (window.lucide) lucide.createIcons();
      };
      // grupo puro (sem página própria, ex.: Tráfego) → clicar em qualquer ponto da
      // linha expande; grupo COM href → só a setinha expande, o rótulo navega.
      (no.href ? chev : head).addEventListener('click', toggle);

      wrap.appendChild(head); wrap.appendChild(box);
      nav.appendChild(wrap);
    });
  });
  if (window.lucide) lucide.createIcons();
}

// Liga os controles do shell presentes em todas as páginas (hambúrguer, drawer).
// NÃO liga seletor de período nem nav de seções (esses são por página).
// O botão de tema saiu no plano 154 — só há um tema.
function bindShellControls() {
  $('hamburger') && $('hamburger').addEventListener('click', openDrawer);
  $('drawer-close') && $('drawer-close').addEventListener('click', closeDrawer);
  $('drawer-backdrop') && $('drawer-backdrop').addEventListener('click', closeDrawer);
}

// Estado "aguardando credencial" / vazio: card neutro de vidro (NÃO é erro vermelho).
// Usado pelas páginas Anúncios/Loja enquanto a credencial não existe.
function awaitingCard(opts) {
  const o = opts || {};
  return `
    <div class="card rounded-2xl p-8 text-center max-w-2xl mx-auto">
      <div class="grid place-items-center w-14 h-14 rounded-2xl mx-auto mb-4 bg-gradient-to-br from-brand-violet/25 to-brand-cyan/20">
        <i data-lucide="${o.icon || 'plug-zap'}" class="w-7 h-7 text-brand-violet"></i>
      </div>
      <h3 class="font-display text-lg font-bold text-white">${o.title || 'Aguardando credencial'}</h3>
      <p class="text-sm text-slate-400 mt-2 leading-relaxed">${o.message || ''}</p>
      ${o.hint ? `<p class="text-xs text-slate-500 mt-4">${o.hint}</p>` : ''}
    </div>`;
}

// ---------- ordenação de tabela reusável (Planos 029/030) ----------
// Cabeçalho clicável compartilhado entre Clientes e Vendas na Gestão.
// state: { key: string|null, dir: 1|-1 }  (dir 1 = crescente, -1 = decrescente)
function sortRows(rows, state, accessors) {
  if (!state.key) return rows;
  const get = accessors[state.key] || ((r) => r[state.key]);
  return [...rows].sort((a, b) => {
    const va = get(a), vb = get(b);
    const na = typeof va === 'number', nb = typeof vb === 'number';
    const cmp = (na && nb) ? (va - vb)
      : String(va ?? '').localeCompare(String(vb ?? ''), 'pt-BR', { numeric: true });
    return cmp * state.dir;
  });
}
// th clicável: label + seta conforme o estado. onclick chama toggleSort + re-render (via bindSort).
function sortableTh(label, key, state) {
  const active = state.key === key;
  const arrow = active ? (state.dir === -1 ? ' ↓' : ' ↑') : '';
  return `<th class="pb-2 pr-4 font-medium cursor-pointer select-none hover:text-white" data-sort="${key}">${esc(label)}${arrow}</th>`;
}
function bindSort(container, state, onChange) {
  if (!container) return;
  container.querySelectorAll('th[data-sort]').forEach((th) => th.addEventListener('click', () => {
    const k = th.dataset.sort;
    if (state.key !== k) { state.key = k; state.dir = -1; }        // 1º clique: decrescente
    else if (state.dir === -1) state.dir = 1;                       // 2º: crescente
    else { state.key = null; state.dir = -1; }                      // 3º: limpa
    onChange();
  }));
}

// ---------- Chart.js helpers ----------
// Barras: cor sólida. O ramo de gradiente neon existia para o tema escuro e ficou
// inalcançável no plano 154 — mantido porque `barFill` é chamado de 5 arquivos e
// tirar a bifurcação agora seria mexer nos 5 sem ganho.
function _isLight() { return true; }
function _toRGBA(c, a) {
  if (typeof c !== 'string') return c;
  if (c[0] === '#') {
    let h = c.slice(1); if (h.length === 3) h = h.split('').map((x) => x + x).join('');
    const r = parseInt(h.slice(0, 2), 16), g = parseInt(h.slice(2, 4), 16), b = parseInt(h.slice(4, 6), 16);
    return `rgba(${r},${g},${b},${a})`;
  }
  const m = c.match(/rgba?\(([^)]+)\)/);
  if (m) { const p = m[1].split(',').map((s) => s.trim()); return `rgba(${p[0]},${p[1]},${p[2]},${a})`; }
  return c;
}
function _gradFor(color, chart) {
  const area = chart.chartArea; if (!area) return _toRGBA(color, 0.9);
  const horiz = chart.options.indexAxis === 'y';
  const g = horiz
    ? chart.ctx.createLinearGradient(area.left, 0, area.right, 0)
    : chart.ctx.createLinearGradient(0, area.bottom, 0, area.top);
  g.addColorStop(0, _toRGBA(color, 0.16));
  g.addColorStop(1, _toRGBA(color, 0.98));
  return g;
}
function barFill(color) { return _isLight() ? color : (ctx) => _gradFor(color, ctx.chart); }
function barFillArr(colors) { return _isLight() ? colors : (ctx) => _gradFor(colors[ctx.dataIndex % colors.length], ctx.chart); }

function axisY() { return { grid: { color: C.grid }, border: { display: false }, ticks: { color: C.slate, callback: (v) => compact(v) } }; }
function axisX() { return { grid: { color: C.grid }, border: { display: false }, ticks: { color: C.slate, callback: (v) => compact(v) } }; }
function axisXcat() { return { grid: { display: false }, border: { display: false }, ticks: { color: C.slate, maxRotation: 0, autoSkip: true, maxTicksLimit: 8 } }; }
function axisYcat() { return { grid: { display: false }, border: { display: false }, ticks: { color: C.text } }; }
function legendLabels() { return { color: C.text, usePointStyle: true, pointStyle: 'circle', padding: 14, font: { size: 11 } }; }
// Tooltip de valor. Ciente da orientação: em barra horizontal (indexAxis:'y') o
// valor está em ctx.parsed.x; em barra vertical, em ctx.parsed.y. Ler sempre .y
// fazia a barra horizontal mostrar o ÍNDICE da categoria (0,1,2…) em vez do valor.
function pctTip(label, plain) {
  return { callbacks: { label: (ctx) => {
    const v = ctx.chart.options.indexAxis === 'y' ? ctx.parsed.x : ctx.parsed.y;
    return ` ${label}: ${plain ? nf(v) : v + '%'}`;
  } } };
}

function mkChart(id, type, data, opts = {}) {
  const cv = $(id);
  if (!cv) return;
  if (charts[id]) charts[id].destroy();
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  charts[id] = new Chart(cv, {
    type, data,
    options: {
      responsive: true, maintainAspectRatio: false,
      animation: reduce ? false : { duration: 500 },
      plugins: { legend: { display: false }, tooltip: { backgroundColor: C.tooltipBg, titleColor: C.tooltipText, bodyColor: C.tooltipText, borderColor: C.grid, borderWidth: 1, padding: 10 }, ...(opts.plugins || {}) },
      cutout: opts.cutout,
      indexAxis: opts.indexAxis,
      scales: opts.scales,
    },
  });
}
