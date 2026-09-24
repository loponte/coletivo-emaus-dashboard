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
  blue: '#5b4be0', violet: '#6d28d9', amber: '#92400e', pink: '#be185d',
  green: '#047857', red: '#b91c1c', cyan: '#0e7490', slate: '#5c6280',
  grid: 'rgba(20,18,43,0.08)', text: '#4a5170',
  tooltipBg: '#ffffff', tooltipText: '#14122b',
};
/* Plano 271: html.dark já está aplicado antes deste script rodar (script no <head>
   de tailwind-config.js), então basta checar a classe uma vez no load — os gráficos
   que nascerem depois já usam a paleta certa. */
if (document.documentElement.classList.contains('dark')) {
  Object.assign(C, {
    blue: '#8b7cff', violet: '#a78bfa', amber: '#fb923c', pink: '#f472b6',
    green: '#34d399', red: '#f87171', cyan: '#22d3ee', slate: '#a5a3c2',
    grid: 'rgba(255,255,255,.08)', text: '#b9b3d9',
    tooltipBg: '#1f1740', tooltipText: '#f4f1ff',
  });
}

const charts = {};

/* Plano 255: papéis podem ser VÁRIOS por usuário — window.__ROLE chega como CSV já
   normalizado pelo servidor ("vendedor,midia"; legado traduzido em guard.php). Todo check
   de papel no front usa temPapel(), nunca `__ROLE === '...'` (quebraria com CSV). */
const __ROLES = String(window.__ROLE || '').split(',').map((s) => s.trim()).filter(Boolean);
function temPapel(r) { return __ROLES.includes(r); }
window.temPapel = temPapel;

// Páginas do app (menu entre páginas), na forma de ÁRVORE (Plano 117).
// Nó de página: {href,label,ico,key}. Nó de grupo: {label,ico,children:[...]}.
// Fallback estático. Em produção, cada página injeta window.__NAV (já filtrado por papel via PHP).
const PAGES = [
  // Plano 252: fallback quando o servidor não injeta window.__NAV.
  { href: 'clientes.php', label: 'Clientes & Vendas', ico: 'users', key: 'clientes' },   // Plano 255
  { href: 'vendas.php', label: 'Vendas', ico: 'shopping-cart', key: 'vendas' },
  { label: 'Tráfego', ico: 'trending-up', children: [
    { href: 'index.php',    label: 'Orgânico', ico: 'gauge',     key: 'organico' },
    { href: 'anuncios.php', label: 'Anúncios', ico: 'megaphone', key: 'anuncios' },
  ] },
  { href: 'ficha.php', label: 'Ficha Técnica', ico: 'clipboard-list', key: 'ficha' },
];

// ---------- helpers ----------
const $ = (id) => document.getElementById(id);
// Confirmações de ações que escrevem em serviços externos.
function confirmarAcao({ titulo, texto, nota = '', continuar = 'Continuar', cancelar = 'Cancelar', perigo = false }) {
  return new Promise((resolve) => {
    const retorno = document.activeElement;
    const box = document.createElement('div');
    box.className = 'fixed inset-0 z-[60] grid place-items-center px-4 py-6';
    box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true');
    box.setAttribute('aria-labelledby', 'confirmar-acao-titulo');
    box.setAttribute('aria-describedby', 'confirmar-acao-texto');
    box.innerHTML = `<div data-confirmar-fundo class="absolute inset-0 bg-black/55 backdrop-blur-sm"></div>
      <div class="relative lg-strong rounded-2xl w-full max-w-md max-h-[calc(100dvh-3rem)] overflow-y-auto p-5 space-y-4">
        <h3 id="confirmar-acao-titulo" class="text-base font-semibold text-white">${esc(titulo)}</h3>
        <p id="confirmar-acao-texto" class="text-sm text-slate-300 leading-relaxed">${esc(texto)}</p>
        ${/* Plano 303 — `nota` opcional: uma linha discreta abaixo do texto (sem nota, nada muda) */ ''}${nota ? `<p data-confirmar-nota class="text-xs text-slate-400 leading-relaxed">${esc(nota)}</p>` : ''}
        <div class="flex flex-wrap justify-end gap-2">
          <button type="button" data-confirmar-cancelar class="glass rounded-xl min-h-11 px-4">${esc(cancelar)}</button>
          <button type="button" data-confirmar-continuar class="${perigo ? 'bg-brand-red' : 'bg-brand-blue'} text-white rounded-xl min-h-11 px-4">${esc(continuar)}</button>
        </div>
      </div>`;
    const terminar = (valor) => { box.remove(); document.removeEventListener('keydown', tecla, true);
      if (retorno && retorno.focus) retorno.focus(); resolve(valor); };
    const tecla = (e) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); terminar(false); return; }
      if (e.key !== 'Tab') return;
      const botoes = [...box.querySelectorAll('button:not(:disabled)')];
      const primeiro = botoes[0], ultimo = botoes.at(-1);
      if (e.shiftKey && document.activeElement === primeiro) { e.preventDefault(); ultimo.focus(); }
      else if (!e.shiftKey && document.activeElement === ultimo) { e.preventDefault(); primeiro.focus(); }
    };
    box.addEventListener('click', (e) => { e.stopPropagation();
      if (e.target.hasAttribute('data-confirmar-fundo')) terminar(false);
      else if (e.target.closest('[data-confirmar-cancelar]')) terminar(false);
      else if (e.target.closest('[data-confirmar-continuar]')) terminar(true);
    });
    document.body.appendChild(box); document.addEventListener('keydown', tecla, true);
    box.querySelector('[data-confirmar-cancelar]').focus();
  });
}
window.confirmarAcao = confirmarAcao;
const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
const nf = (n) => (n == null ? '—' : new Intl.NumberFormat('pt-BR').format(Math.round(n)));
const compact = (n) => (n == null ? '—' : new Intl.NumberFormat('pt-BR', { notation: 'compact', maximumFractionDigits: 1 }).format(n));
const brl = (n) => (n == null ? '—' : new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(n));
// Escapa dados antes de interpolar em innerHTML/atributos (XSS — ex.: nome/caption vindos da API).
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const li = (t) => `<li class="flex gap-2"><span class="text-slate-500 mt-1">•</span><span>${esc(t)}</span></li>`;
// Selinho da IA: reconhece o provedor (claude | gemini | fallback) e, quando o bloco traz
// `_at`, quando o texto foi escrito — o painel coleta todo dia, mas a IA não reescreve todo dia.
const aiLabel = (src, at) => {
  src = String(src || '');
  const nome = src.startsWith('claude') ? 'IA · Claude' : src.startsWith('gemini') ? 'IA · Gemini' : 'IA · fallback';
  const m = String(at || '').match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}:\d{2})/);
  return m ? `${nome} · ${m[3]}/${m[2]} ${m[4]}` : nome;
};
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

// decimal com vírgula (pt-BR) para número que chega cru do JSON (7.8 → "7,8")
const decBR = (v) => String(v).replace('.', ',');
function deltaBadge(v) {
  if (v == null) return '<span class="text-slate-500 text-xs">— sem base anterior</span>';
  const up = v >= 0;
  const col = up ? 'text-brand-green' : 'text-brand-red';
  const ico = up ? 'arrow-up-right' : 'arrow-down-right';
  return `<span class="inline-flex items-center gap-1 ${col} text-xs font-medium tnum">
    <i data-lucide="${ico}" class="w-3.5 h-3.5"></i>${up ? '+' : ''}${decBR(v)}%</span>`;
}

/* Espelho em JS do PEDIDO_PAGO_SQL de `inc/clientes_db.php` — a definição de venda
   paga do painel inteiro:
     cancelado = 0 AND situacao NOT LIKE '%ancelad%' AND situacao NOT LIKE '%agamento%'
   Existe porque `windowFromRange` (Loja, intervalo personalizado) somava TODO pedido
   da faixa — contava como venda tudo que o PEDIDO_PAGO_SQL exclui: 5,59% da receita
   medido em 04/08/2026 (R$ 15.041,15 de R$ 269.018,66) — 3,03% "Pagamento devolvido"
   (dinheiro que voltou pro cliente) e 2,56% pagamento ainda não confirmado ("em
   análise"/"aguardando") (plano 169).
   `sitColor` em app-gestao.js espelha o mesmo predicado, mas devolve 3 cores em vez
   de booleano — se o predicado mudar em clientes_db.php, mude nos DOIS. */
function pedidoPago(situacao, cancelado) {
  if (cancelado) return false;
  const s = String(situacao || '').toLowerCase();
  return !s.includes('ancelad') && !s.includes('agamento');
}

function showError(msg) {
  const b = $('error-banner');
  if (!b) return;
  b.textContent = msg;
  b.classList.remove('hidden');
}

// ---------- tema (claro por padrão, escuro opt-in — plano 271) ----------
// As duas funções continuam existindo com a MESMA assinatura porque as páginas
// chamam `applyTheme(currentTheme(), false)` no boot desde o plano 154. Manter a
// porta e esvaziar o quarto é um diff muito menor que caçar as chamadas — e evita
// que uma página esquecida quebre com ReferenceError, que é o modo de falha que
// `node --check` não pega. Os argumentos continuam ignorados de propósito.
function currentTheme() { return document.documentElement.classList.contains('dark') ? 'dark' : 'light'; }
function applyTheme() { if (window.lucide) lucide.createIcons(); }

// Botão lua/sol do header (shell.php, studio.php). A classe html.dark já foi
// decidida ANTES do paint por tailwind-config.js; aqui só ligamos o clique e
// mantemos o ícone coerente com o estado atual.
function bindTema() {
  const btns = document.querySelectorAll('[data-tema-btn]');
  if (!btns.length) return;
  const pintar = () => {
    // buildTopNav() já rodou lucide.createIcons() antes daqui: o <i> original virou
    // <svg data-lucide="moon">, então a busca é pelo ATRIBUTO, não pela tag.
    const escuro = document.documentElement.classList.contains('dark');
    btns.forEach((b) => { const ic = b.querySelector('[data-lucide]'); if (ic) ic.setAttribute('data-lucide', escuro ? 'sun' : 'moon'); });
    if (window.lucide) lucide.createIcons();
  };
  pintar();
  btns.forEach((b) => b.addEventListener('click', () => {
    const escuro = document.documentElement.classList.toggle('dark');
    try { localStorage.setItem('tema', escuro ? 'dark' : 'light'); } catch (e) {}
    // ponytail: reload quando há gráfico (nasceu com a paleta antiga); repintar
    // Chart.js in-place se alguém pedir depois.
    if (Object.keys(charts).length > 0) { location.reload(); return; }
    pintar();
  }));
}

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

// ---------- identidade da CONTA ANALISADA (não a do usuário) ----------
// Plano 156: quem está LOGADO é renderizado pelo PHP (user_chip, em inc/guard.php).
// Esta função pinta o perfil que a página ANALISA — hoje só o Orgânico tem os
// alvos #acc-*. Em página sem eles é um no-op, e isso é de propósito.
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
      const grupo = el('div', 'space-y-0.5');

      const head = el('button', base + off + ' w-full text-left');
      head.innerHTML = `<i data-lucide="${esc(no.ico)}" class="nav-ico w-4 h-4"></i><span class="flex-1">${esc(no.label)}</span>`;
      const wrap = el('span', 'ml-auto shrink-0');
      wrap.style.transition = 'transform .15s';
      wrap.style.transform = dentro ? 'rotate(90deg)' : '';
      wrap.innerHTML = '<i data-lucide="chevron-right" class="w-3.5 h-3.5 text-slate-500"></i>';
      head.appendChild(wrap);

      const box = el('div', 'space-y-0.5' + (dentro ? '' : ' hidden'));
      kids.forEach((k) => box.appendChild(link(k, true)));

      const toggle = (e) => {
        e.preventDefault(); e.stopPropagation();
        const fechado = box.classList.toggle('hidden');
        wrap.style.transform = fechado ? '' : 'rotate(90deg)';
      };
      /* Plano 260: grupo com ou sem `href` só expande/recolhe — o operador quer
         "clicar e não redirecionar". A seta gira no wrapper porque o lucide troca o
         `<i>` por `<svg>` e a referência antiga fica órfã. */
      head.addEventListener('click', toggle);

      grupo.appendChild(head); grupo.appendChild(box);
      nav.appendChild(grupo);
    });
  });
  if (window.lucide) lucide.createIcons();
}

// Liga os controles do shell presentes em todas as páginas (hambúrguer, drawer,
// botão de tema — plano 271). NÃO liga seletor de período nem nav de seções
// (esses são por página).
function bindShellControls() {
  $('hamburger') && $('hamburger').addEventListener('click', openDrawer);
  $('drawer-close') && $('drawer-close').addEventListener('click', closeDrawer);
  $('drawer-backdrop') && $('drawer-backdrop').addEventListener('click', closeDrawer);
  bindTema();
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
// th clicável: rótulo + ícone de ordenação; o clique chama toggleSort + re-render (via bindSort).
/* `extra` só existe para quem alinha a COLUNA à direita: sem ele o rótulo fica na
   borda esquerda e o número na direita, e aí o cabeçalho parece pertencer à coluna
   vizinha (era o caso da tabela do Tráfego). Quem alinha tudo à esquerda — as demais
   tabelas — não passa nada e nada muda. */
/* Plano 293: o <th> era clicável sem parecer — só a coluna ATIVA tinha seta. Agora toda
   coluna ordenável traz o ícone ⇅ (lucide arrow-up-down) que vira ↓/↑ na ativa, e o
   clique mora num <button> dentro do <th>: role="button" no próprio <th> apagava o papel
   de cabeçalho e, com ele, o aria-sort (só vale em columnheader). O alvo de 44px no
   celular e o hover/foco estão em theme.css (.th-sort-*). Coluna alinhada à direita leva
   o ícone à ESQUERDA do rótulo (data-lado), para o texto seguir rente aos números. */
function sortableTh(label, key, state, extra) {
  const active = state.key === key;
  const estado = active ? (state.dir === -1 ? 'desc' : 'asc') : 'neutro';
  const aria = active ? ` aria-sort="${state.dir === -1 ? 'descending' : 'ascending'}"` : '';
  const ico = svgOrdem(estado, 'th-sort-ico');
  const lado = /(^|\s)text-right(\s|$)/.test(extra || '') ? ' data-lado="esq"' : '';
  /* O ícone vai COLADO à palavra da ponta (trecho sem quebra): quando o rótulo quebra em 2
     linhas ("Última compra no balcão" a 768), ele acompanha o texto em vez de ficar na borda
     da caixa — onde parecia ser da coluna vizinha. A margem negativa (theme.css) o pendura
     no respiro do <th>, então a coluna não pede largura a mais. */
  const pal = String(label).split(' ');
  const txt = lado
    ? `<span class="th-sort-txt"><span class="whitespace-nowrap">${ico}${esc(pal[0])}</span>${pal.length > 1 ? ' ' + esc(pal.slice(1).join(' ')) : ''}</span>`
    : `<span class="th-sort-txt">${pal.length > 1 ? esc(pal.slice(0, -1).join(' ')) + ' ' : ''}<span class="whitespace-nowrap">${esc(pal.at(-1))}${ico}</span></span>`;
  return `<th class="th-sort${active ? ' is-sorted' : ''} pb-2 pr-4 font-medium ${extra || ''}" data-sort="${esc(key)}"${aria}><button type="button" class="th-sort-btn"${lado}>${txt}</button></th>`;
}
/* Declarada ENTRE sortableTh e bindSort de propósito: testes do repo extraem esse trecho
   por regex (test-historico-sort.mjs) e ele precisa sair inteiro, com o ícone junto. */
function svgOrdem(estado, classe) {
  const d = {
    neutro: '<path d="m21 16-4 4-4-4"/><path d="M17 20V4"/><path d="m3 8 4-4 4 4"/><path d="M7 4v16"/>',
    desc: '<path d="M12 5v14"/><path d="m19 12-7 7-7-7"/>',
    asc: '<path d="m5 12 7-7 7 7"/><path d="M12 19V5"/>',
  }[estado];
  return `<svg class="${classe}" data-ordem="${estado}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${d}</svg>`;
}
function bindSort(container, state, onChange) {
  if (!container) return;
  container.querySelectorAll('th[data-sort]').forEach((th) => {
    /* Tabela ANINHADA (histórico do cliente dentro da linha de Clientes/Sugestões) tem o
       próprio bindSort: se o contêiner de fora também ligasse o th dela, o mesmo clique
       ordenaria as duas — e a de fora refaz a busca e fecha o cliente aberto. */
    const tabela = th.closest('table');
    const deFora = tabela && tabela.parentElement && tabela.parentElement.closest('table');
    if (deFora && container.contains(deFora)) return;
    /* Enter/Espaço chegam aqui como click do <button> — não há keydown próprio (seria 2×).
       stopPropagation: o <th> mora dentro de áreas com clique delegado (linha do cliente
       que abre/fecha, drawers); ordenar não pode disparar o clique de fora. */
    th.addEventListener('click', (e) => {
      e.stopPropagation();
      const k = th.dataset.sort;
      if (state.key !== k) { state.key = k; state.dir = -1; }        // 1º clique: decrescente
      else if (state.dir === -1) state.dir = 1;                       // 2º: crescente
      else { state.key = null; state.dir = -1; }                      // 3º: limpa
      onChange();
    });
  });
}
/* Dica única acima de toda tabela ordenável (Plano 293). `soDesktop`: a tabela só existe
   do md para cima (no celular a lista vira cartão sem cabeçalho) — a dica some junto. */
function dicaOrdenarHtml(soDesktop = false) {
  return `<p class="dica-ordenar ${soDesktop ? 'hidden md:flex' : 'flex'} items-center gap-1.5 text-[11px] text-slate-500 mb-1.5">${svgOrdem('neutro', 'dica-ordenar-ico')}Toque ou clique no nome da coluna para ordenar</p>`;
}

/* Paginação numerada — ‹ 1 … 5 6 7 … 20 › (plano 228).
   Extraído de drawContPager()/renderPedidosPager(), que já eram a mesma coisa escrita
   duas vezes. O plano 228 precisava dela mais duas vezes (tabela de Tráfego × Vendas e
   catálogo de Produtos): seriam QUATRO cópias do mesmo cálculo de janela.

   Devolve só HTML — quem chama liga o listener nos `button[data-page]`, porque cada
   tela recarrega de um jeito (fetch novo x refatiar array em memória).
   Devolve '' quando há uma página só: um pager de um botão é ruído. */
function pagerHtml(page, pages, classe, compactoMobile = false) {
  if (pages <= 1) return '';
  const btn = (label, p, on, dis) =>
    `<button class="${classe} cursor-pointer ${compactoMobile ? 'min-h-11 sm:min-h-8 ' : ''}px-2.5 py-1 text-sm rounded-lg ${on ? 'bg-brand-blue text-white' : dis ? 'text-slate-600' : 'text-slate-400 hover:text-white'}" ${dis ? 'disabled' : `data-page="${p}"`}>${label}</button>`;
  const span = 9;
  let start = Math.max(1, page - Math.floor(span / 2));
  const end = Math.min(pages, start + span);
  start = Math.max(1, end - span);
  let html = btn('‹', page - 1, false, page === 1);
  for (let p = start; p <= end; p++) html += btn(String(p), p, p === page, false);
  if (end < pages) html += '<span class="text-slate-600 px-1">…</span>' + btn(String(pages), pages, page === pages, false);
  html += btn('›', page + 1, false, page === pages);
  if (!compactoMobile) return html;
  const vizinhos = [page - 1, page, page + 1].filter((p) => p >= 1 && p <= pages);
  const mobile = btn('‹', page - 1, false, page === 1)
    + vizinhos.map((p) => btn(String(p), p, p === page, false)).join('')
    + btn('›', page + 1, false, page === pages);
  return `<span class="flex sm:hidden flex-wrap items-center gap-1">${mobile}</span><span class="hidden sm:flex flex-wrap items-center gap-1">${html}</span>`;
}

/* Chip de estado. O preenchimento é MUITO leve de propósito (plano 154): a 13% de
   opacidade, texto e fundo da mesma cor davam 3,9:1 em 11px — medido no navegador.
   A 6% o texto volta a passar 4,5:1 e o chip continua lendo como chip, porque a
   borda é que o delimita. */
function gesTag(text, hex) {
  return `<span class="inline-flex items-center whitespace-nowrap px-2 py-0.5 rounded-full text-[11px] font-semibold" style="background:${hex}0f;color:${hex};border:1px solid ${hex}59">${esc(text)}</span>`;
}

/* ---------- seletor de período (plano 155) ----------
   UM controle para as 7 telas com data. Antes eram 7 implementações com 4
   vocabulários diferentes (7/14/30/60/90 · 7/30/90/Tudo · Hoje/7/30 · nenhum):
   quem aprendia numa não reconhecia na seguinte.

   Presets: 7 / 14 / 30 / Personalizado, e só (decisão do operador, 03/08/2026).
   `Personalizado` usa <input type="date"> — calendário NATIVO do navegador, com
   teclado e acessibilidade de graça, sem uma linha de widget.

   `modo` carrega a diferença que NÃO dá para esconder:
     'exato'      → o de/ate vai pro servidor e o recorte é o que se pediu
                    (Cupons, Clientes & Vendas, Processos).
     'aproximado' → os números vêm de janelas pré-computadas no JSON do collector.
                    Um intervalo arbitrário só pode ser honrado no que é somável
                    da série diária; o resto segue na janela. Quem avisa disso é
                    a PÁGINA, via `dicaCustom` — não o componente (plano 168). */
const PERIODO_PADRAO = [['7d', '7 dias'], ['14d', '14 dias'], ['30d', '30 dias']];

/* opts: { id, valor, de, ate, antes, extras, limpavel, modo, nota, dicaCustom, min, max } */
/* A ressalva do intervalo personalizado é de CADA PÁGINA, via `dicaCustom` — não do
   componente. Havia uma frase fixa aqui que mentia nas três telas onde aparecia:
   citava vocabulário de Anúncios (cliques e valor investido) que não existe no
   Orgânico nem na Loja, e citava um número de dias fixo (trinta) mesmo quando o
   preset ativo era outro — foi de onde saiu o "acho que está pegando só os 30
   dias" do operador (plano 168). Quem sabe o que segue o recorte é a página.
   `modo` ficou sem uso no componente; as páginas continuam passando-o sem efeito. */
function periodoControl(o) {
  const id = o.id;
  // `antes` entra na frente dos padrões (o `extras` entra depois). Existe porque a tela
  // Processos precisa de "Hoje" como PRIMEIRA opção, e concatenar no fim não resolveria.
  // Aditivo de propósito: quem não passa `antes` continua com a lista de sempre.
  const presets = [...(o.antes || []), ...PERIODO_PADRAO, ...(o.extras || []), ['custom', 'Personalizado']];
  const chips = presets.map(([k, label]) => {
    const on = k === o.valor;
    /* Plano 228 — `shrink-0` + `whitespace-nowrap`: dentro de um flex que agora rola,
       sem eles os botões se espremeriam até "Personalizado" virar duas linhas de letra
       picada em vez de simplesmente sair de vista e esperar a rolagem. */
    return `<button type="button" data-per="${esc(k)}" role="tab" aria-selected="${on}"
      class="per-btn min-h-11 px-3.5 text-sm rounded-lg cursor-pointer transition-colors shrink-0 whitespace-nowrap ${
        on ? 'bg-brand-blue text-white font-medium' : 'text-slate-400 hover:text-white'}">${esc(label)}</button>`;
  }).join('');

  /* ✕ de limpar: só onde o estado natural é "sem filtro" (Clientes & Vendas, cuja
     base é histórica). Não é um 5º preset — é a saída, e só aparece quando há de
     onde sair. Sem ele, escolher 30 dias viraria porta sem maçaneta. */
  const limpar = (o.limpavel && o.valor) ? `<button type="button" data-per=""
    class="per-btn min-h-11 px-3 text-sm rounded-lg cursor-pointer text-slate-400 hover:text-white"
    aria-label="Limpar o filtro de período" title="Limpar o filtro de período">✕</button>` : '';

  // Campos de data só no Personalizado: um par de <input type=date> sempre
  // visível é ruído em 90% dos usos.
  const campos = o.valor === 'custom' ? `
    <div class="flex flex-wrap items-center gap-2 mt-2.5">
      <input type="date" id="${id}-de"  value="${esc(o.de || '')}"
             ${o.min ? `min="${esc(o.min)}"` : ''} ${o.max ? `max="${esc(o.max)}"` : ''}
             class="min-h-11 bg-ink-700 border border-line rounded-lg px-2.5 text-sm" aria-label="Data inicial">
      <span class="text-slate-500 text-sm">até</span>
      <input type="date" id="${id}-ate" value="${esc(o.ate || '')}"
             ${o.min ? `min="${esc(o.min)}"` : ''} ${o.max ? `max="${esc(o.max)}"` : ''}
             class="min-h-11 bg-ink-700 border border-line rounded-lg px-2.5 text-sm" aria-label="Data final">
      <button type="button" id="${id}-go"
              class="min-h-11 px-4 text-sm rounded-lg bg-brand-blue text-white cursor-pointer font-medium">Aplicar</button>
      <span id="${id}-erro" class="text-sm text-brand-red"></span>
    </div>
    ${o.dicaCustom ? `<p class="text-[12px] text-slate-500 mt-1.5">${esc(o.dicaCustom)}</p>` : ''}` : '';

  /* Plano 228 — a régua de período era `inline-flex` sem wrap e sem rolagem. Em 380px
     de largura ela terminava em 392: "Personalizado" ficava cortado FORA da tela, sem
     jeito de alcançar — medido no navegador, na tela de Processos, que tem 5 opções
     porque ganha "Hoje" na frente.
     `max-w-full` + `overflow-x-auto` fazem a régua rolar dentro de si mesma, em vez de
     empurrar a página. Não vira `flex-wrap` de propósito: quebrada em duas linhas ela
     deixa de ler como um controle segmentado único, e é a mesma régua de 6 telas. */
  return `<div class="flex flex-wrap items-center gap-x-3 gap-y-2 min-w-0">
      <div class="glass inline-flex max-w-full overflow-x-auto p-1 rounded-xl gap-1" role="tablist" aria-label="Período">${chips}${limpar}</div>
      ${o.nota ? `<p class="text-[12px] text-slate-500">${esc(o.nota)}</p>` : ''}
    </div>${campos}`;
}

/* opts: { id, de, ate, min, max, onChange(valor, {de, ate}) } */
function periodoBind(root, o) {
  if (!root) return;
  const id = o.id;
  root.querySelectorAll('.per-btn').forEach((b) => b.addEventListener('click', () => {
    const v = b.dataset.per;
    // Ir PARA o personalizado só redesenha os campos — não dispara busca com
    // datas em branco. Quem dispara é o Aplicar.
    o.onChange(v, { de: o.de, ate: o.ate });
  }));
  const go = document.getElementById(id + '-go');
  if (!go) return;
  go.addEventListener('click', () => {
    const de = document.getElementById(id + '-de').value;
    const ate = document.getElementById(id + '-ate').value;
    const erro = document.getElementById(id + '-erro');
    // Erro na própria linha, nunca alert(): alert() bloqueia a página inteira e,
    // dentro de navegador automatizado, trava a sessão.
    const dizer = (m) => { if (erro) erro.textContent = m; };
    if (!de || !ate) return dizer('Escolha as duas datas.');
    if (de > ate)    return dizer('A data inicial não pode ser maior que a final.');
    // Fora do alcance dos dados: o filtro é um .filter() seco, então uma data
    // anterior ao piso devolve [] e a tela mostra "0 alcance / R$ 0,00 / 0 pedidos"
    // como se fossem medições. Zero com cara de medição é pior que recusar (168).
    if (o.min && de < o.min) return dizer(`Só temos dados a partir de ${dmy(o.min)}.`);
    if (o.max && ate > o.max) return dizer(`Não há dados depois de ${dmy(o.max)}.`);
    dizer('');
    o.onChange('custom', { de, ate });
  });
}

// N dias até HOJE, em 'YYYY-MM-DD'. Não use new Date(iso) para isto: 'YYYY-MM-DD'
// é lido como UTC e volta um dia no fuso BR (mesma pegadinha documentada em `dmy`).
function ultimosNDias(n) {
  const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const ate = new Date();
  const de = new Date(); de.setDate(de.getDate() - (n - 1));
  return [iso(de), iso(ate)];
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

// ---- Plano 199: etapas de uma ficha (espelho de inc/etapas.php). ----
// Mudou lá, muda aqui — os dois lados precisam bater. A CHAVE nunca muda com o
// DTF (é ela que está gravada em producao_apontamentos.etapa e no JSON de
// `processo`); o DTF troca o RÓTULO e, desde o plano 231, também a POSIÇÃO na
// esteira — fotolito depois do Corte, DTF depois do Arremate.
const ETAPA_ICONE = {
  corte: 'scissors', estamparia: 'stamp', costura: 'pen-tool',
  arremate: 'sparkles', estoque: 'package',
  // Plano 231: 'dtf' é COLUNA do kanban, não etapa — mas o mapa de ícones é consultado
  // por chave de coluna também, e sem esta linha a coluna nova nasceria sem ícone.
  // Mesmo ícone da estamparia: é a mesma família de trabalho, em outro momento.
  dtf: 'stamp',
  finalizado: 'package-check', envio: 'truck',
};

/** `f` é a ficha da listagem (api/ficha.php?action=list) ou o payload da ficha.
    Aceita as duas formas: {brand, dtf} (listagem) e {brand, checks:{dtf}} (payload).
    Devolve [[chave, rótulo, ícone], ...] na ordem da esteira.
    Plano 234: espelha etapas_da_ficha() de inc/etapas.php — fonte de verdade da ORDEM.
    DTF muda o LUGAR da estamparia (depois do arremate), fotolito fica onde sempre esteve
    (depois do corte). A CHAVE nunca muda: é ela que está gravada em
    producao_apontamentos.etapa e no JSON de `processo`. */
function etapasDaFicha(f) {
  f = f || {};
  const walk = (f.brand || 'emaus') === 'walk';
  const dtf  = f.dtf !== undefined ? !!f.dtf : !!(f.checks && f.checks.dtf);
  const base = dtf
    ? [
        ['corte', 'Corte'],
        ['costura', 'Costura'],
        ['arremate', 'Arremate'],
        ['estamparia', 'DTF'],
      ]
    : [
        ['corte', 'Corte'],
        ['estamparia', 'Estamparia'],
        ['costura', 'Costura'],
        ['arremate', 'Arremate'],
      ];
  const fim = walk
    ? [['finalizado', 'Pedido finalizado'], ['envio', 'Envio']]
    : [['estoque', 'Estoque']];
  return base.concat(fim).map(([k, label]) => [k, label, ETAPA_ICONE[k] || 'circle']);
}

/** A etapa que conclui a ficha. Espelho de etapa_final() no PHP. */
function etapaFinalDaFicha(f) { return ((f && f.brand) || 'emaus') === 'walk' ? 'envio' : 'estoque'; }

/** Espelho de status_da_ficha(): inclui o fallback de LEGADO para a ficha Walk
    concluída antes do plano 199 (tem estoque.done, nunca vai ter envio.done). */
function statusDaFicha(f, processo) {
  const p = processo || {};
  const fim = etapaFinalDaFicha(f);
  if (p[fim] && p[fim].done) return 'concluida';
  if (fim === 'envio' && p.estoque && p.estoque.done) return 'concluida';
  return 'aberta';
}
