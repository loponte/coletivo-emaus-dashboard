/* Correção Todos+OFF (22/09/2026) — teste de DOM interativo (sem navegador, sem
   dependência externa) da aba Clientes & Vendas: carrega web/app-gestao.js de verdade
   num contexto node:vm, com um mini-DOM PRÓPRIO (parser de HTML + querySelector +
   addEventListener/dispatchEvent) — os outros testes *-dom.mjs do repo (ex.:
   test-financeiro-ficha-dom.mjs) stubam querySelectorAll pra devolver sempre [], o que
   basta pra eles mas aqui NÃO bastaria: o defeito é justamente o clique real num botão
   reconfigurando estado (CLI_CANAL) errado, então o teste precisa simular o clique de
   verdade, não só inspecionar HTML estático. Continua "sem framework, sem npm install"
   (mesmo espírito do resto do deploy/): zero dependência além de node:fs/node:vm.

   O que este teste prova (o defeito real, achado em produção em 22/09/2026 — pedido
   B65226 de Raissa Micaela da Silva sumia de "Todos" com Vendas OFF desligado, e o
   pedido B65265 de Sabrina Gomes Penha sumia do histórico dela quando OFF era
   desligado, mesmo ela tendo comprado nos dois canais):
     1. Carga inicial da aba manda canal=todos pro backend (não mais canal=site).
     2. Ligar "Vendas OFF" manda canal=off; escolher um vendedor manda vendedor= junto.
     3. O botão PRINCIPAL "Todos" (filtro de público) TAMBÉM tira do OFF: canal volta a
        'todos', vendedor/tipo somem do próximo fetch, a linha de vendedores esconde, o
        chip "Vendas OFF" apaga e a legenda volta a falar em "Todos os canais".
     4. O cache de pedidos por cliente (CLI_PEDIDOS_CACHE) NÃO sobrevive a uma troca de
        canal: abrir a linha de um cliente misto em OFF cacheia só o pedido OFF; trocar
        pra "todos" e reabrir a MESMA linha busca de novo (não reaproveita o cache velho)
        e mostra os pedidos dos dois canais juntos — o Caso B da investigação real
        (Sabrina: 1 pedido OFF R$158,94 + 3 pedidos do site = os 4 pedidos que deveriam
        aparecer em Todos). */
import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const VOID_TAGS = new Set(['input', 'br', 'hr', 'img', 'meta', 'link']);

class Ev {
  constructor(type, opts = {}) {
    this.type = type;
    this.target = opts.target || null;
    this.key = opts.key;
    this._defaultPrevented = false;
    this._stopped = false;
  }
  preventDefault() { this._defaultPrevented = true; }
  stopPropagation() { this._stopped = true; }
}

// Mini-DOM: só o suficiente pro que web/app-gestao.js usa na aba Clientes (sem
// combinadores de seletor — o próprio arquivo só usa seletores compostos simples,
// conferido com grep antes de escrever isto).
class El {
  constructor(tag) {
    this.tagName = tag ? tag.toUpperCase() : '#text';
    this.attrs = new Map();
    this.children = [];
    this.parent = null;
    this._text = tag ? null : '';
    this._listeners = {};
    this._value = '';
    this.style = {};
  }
  getAttribute(k) { return this.attrs.has(k) ? this.attrs.get(k) : null; }
  setAttribute(k, v) { this.attrs.set(k, String(v)); }
  removeAttribute(k) { this.attrs.delete(k); }
  hasAttribute(k) { return this.attrs.has(k); }
  get className() { return this.attrs.get('class') || ''; }
  set className(v) { this.attrs.set('class', v); }
  get classList() {
    const self = this;
    return {
      add: (...cs) => { const s = new Set(self.className.split(/\s+/).filter(Boolean)); cs.forEach((c) => s.add(c)); self.attrs.set('class', [...s].join(' ')); },
      remove: (...cs) => { const s = new Set(self.className.split(/\s+/).filter(Boolean)); cs.forEach((c) => s.delete(c)); self.attrs.set('class', [...s].join(' ')); },
      toggle(c, force) { const has = this.contains(c); const want = force === undefined ? !has : !!force; if (want) this.add(c); else this.remove(c); return want; },
      contains: (c) => self.className.split(/\s+/).filter(Boolean).includes(c),
    };
  }
  get dataset() {
    const d = {};
    for (const [k, v] of this.attrs) if (k.startsWith('data-')) {
      const camel = k.slice(5).replace(/-([a-z0-9])/g, (_, c) => c.toUpperCase());
      d[camel] = v;
    }
    return d;
  }
  get value() { return this._value; }
  set value(v) { this._value = v; }
  addEventListener(type, fn) { (this._listeners[type] ||= []).push(fn); }
  dispatchEvent(ev) {
    ev.target = ev.target || this;
    (this._listeners[ev.type] || []).slice().forEach((fn) => fn(ev));
    if (!ev._stopped && this.parent) this.parent.dispatchEvent(ev);
    return !ev._defaultPrevented;
  }
  closest(sel) {
    let node = this;
    while (node) { if (node.tagName !== '#text' && matches(node, sel)) return node; node = node.parent; }
    return null;
  }
  querySelectorAll(sel) {
    const out = [];
    const walk = (n) => { for (const c of n.children) { if (c.tagName !== '#text') { if (matches(c, sel)) out.push(c); walk(c); } } };
    walk(this);
    return out;
  }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
  get textContent() {
    if (this.tagName === '#text') return this._text;
    return this.children.map((c) => c.textContent).join('');
  }
  set textContent(v) { this.children = [textNode(v)]; }
  set innerHTML(html) { this.children = parseChildren(html); this.children.forEach((c) => { c.parent = this; }); }
  appendChild(c) { c.parent = this; this.children.push(c); return c; }
  contains(c) { for (let n = c; n; n = n.parent) if (n === this) return true; return false; }
  remove() { if (this.parent) this.parent.children.splice(this.parent.children.indexOf(this), 1); this.parent = null; }
}

function textNode(s) { const t = new El(null); t._text = s; return t; }

// seletor simples: tag?, #id?, .classe*, [attr] ou [attr="valor"]* — sem combinadores
function parseSelector(sel) {
  const parts = sel.match(/(^[a-zA-Z][a-zA-Z0-9]*)|(#[\w-]+)|(\.[\w-]+)|(\[[^\]]+\])/g) || [];
  const out = { tag: null, id: null, classes: [], attrs: [] };
  for (const p of parts) {
    if (p.startsWith('#')) out.id = p.slice(1);
    else if (p.startsWith('.')) out.classes.push(p.slice(1));
    else if (p.startsWith('[')) {
      const inner = p.slice(1, -1);
      const m = inner.match(/^([\w-]+)(?:=["']?([^"'\]]*)["']?)?$/);
      if (m) out.attrs.push([m[1], m[2] === undefined ? null : m[2]]);
    } else out.tag = p;
  }
  return out;
}
function matchesOne(el, parsed) {
  if (parsed.tag && el.tagName !== parsed.tag.toUpperCase()) return false;
  if (parsed.id && el.getAttribute('id') !== parsed.id) return false;
  for (const c of parsed.classes) if (!el.classList.contains(c)) return false;
  for (const [k, v] of parsed.attrs) {
    if (!el.hasAttribute(k)) return false;
    if (v !== null && el.getAttribute(k) !== v) return false;
  }
  return true;
}
function matches(el, sel) {
  return sel.split(',').map((s) => s.trim()).some((s) => matchesOne(el, parseSelector(s)));
}

// parser de HTML tolerante — tags bem-formadas, atributos entre aspas (o suficiente
// pro HTML que os templates deste arquivo geram; não é um parser HTML5 completo).
function parseChildren(html) {
  let i = 0;
  const n = html.length;
  function parseNodes(stopTag) {
    const nodes = [];
    while (i < n) {
      if (html.startsWith('<!--', i)) { const end = html.indexOf('-->', i); i = end < 0 ? n : end + 3; continue; }
      if (html[i] === '<') {
        if (html[i + 1] === '/') {
          const end = html.indexOf('>', i);
          const closeTag = html.slice(i + 2, end).trim().toLowerCase();
          i = end + 1;
          if (closeTag === stopTag) return nodes;
          continue; // fecha desalinhado: ignora (tolerante)
        }
        const end = html.indexOf('>', i);
        let tagSrc = html.slice(i + 1, end);
        const selfClose = /\/\s*$/.test(tagSrc);
        if (selfClose) tagSrc = tagSrc.replace(/\/\s*$/, '');
        const tagName = tagSrc.match(/^[a-zA-Z][a-zA-Z0-9-]*/)[0];
        const el = new El(tagName);
        const attrRe = /([a-zA-Z_:][\w:.-]*)\s*(?:=\s*("([^"]*)"|'([^']*)'|[^\s>]+))?/g;
        let m; attrRe.lastIndex = tagName.length;
        while ((m = attrRe.exec(tagSrc))) {
          const key = m[1];
          const val = m[3] !== undefined ? m[3] : m[4] !== undefined ? m[4] : (m[2] || '');
          el.setAttribute(key, val);
        }
        i = end + 1;
        if (!selfClose && !VOID_TAGS.has(tagName.toLowerCase())) {
          el.children = parseNodes(tagName.toLowerCase());
          el.children.forEach((c) => { c.parent = el; });
        }
        nodes.push(el);
        continue;
      }
      const next = html.indexOf('<', i);
      const raw = next < 0 ? html.slice(i) : html.slice(i, next);
      i = next < 0 ? n : next;
      if (raw.trim() !== '') nodes.push(textNode(decodeEntities(raw)));
    }
    return nodes;
  }
  return parseNodes(null);
}
function decodeEntities(s) {
  return s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
}

// ---------------- fixtures + fetch sintético ----------------
const sharedSrc = fs.readFileSync(new URL('../web/app-shared.js', import.meta.url), 'utf8');
const gestaoSrc = fs.readFileSync(process.env.TEST_GESTAO_SOURCE || new URL('../web/app-gestao.js', import.meta.url), 'utf8');

const fetchCalls = [];
// Fixture equivalente ao Caso B da investigação real (Sabrina Gomes Penha): 1 pedido
// OFF + 3 pedidos do site = 4 pedidos que devem aparecer juntos em "Todos".
const CLIENTE_MISTO = {
  cliente_id: 999, nome: 'Cliente Misto Teste', local_cidade: 'Cidade Teste', local_estado: 'TT',
  dias_sem_comprar: 1, ultima_compra: '2026-09-21', total_pedidos: 4, total_gasto: 968.45,
  atacado: 0, pessoa_juridica: 0, max_pecas_pedido: 1,
};
function respostaPara(u) {
  const busca = new URL(u, 'http://localhost/').searchParams.get('busca');
  if (u.includes('pedidos_de=1001')) return { ok: true, pedidos: [
    { numero: 'B65071', origem: 'bling', situacao: 'Pago', cancelado: 0, valor_total: 100 },
    { numero: '57152', origem: 'api', situacao: 'Pedido Pago', cancelado: 0, valor_total: 100 },
  ] };
  if (u.includes('recorte=lista')) {
    if (busca) return { ok: true, rows: [{ ...CLIENTE_MISTO, cliente_id: 1001 }], total: 1,
      totais: { receita: 200, pedidos: 2, clientes: 1, ticket: 100 }, range: { min: '2026-01-01', max: '2026-09-22' } };
    return {
      ok: true, rows: [CLIENTE_MISTO], total: 1,
      totais: { receita: 968.45, pedidos: 4, clientes: 1, ticket: 242.11 },
      range: { min: '2026-01-01', max: '2026-09-22' }, webhook: { ultimo: null, total: 0 },
    };
  }
  if (u.includes('pedidos_de=999')) {
    const canal = new URL(u, 'http://localhost/').searchParams.get('canal');
    const off = [{ numero: 'B65265', data_criacao: '2026-09-21T10:00:00', situacao: 'Pago', cancelado: 0, valor_total: 158.94, origem: 'bling', vendedor: 'Alan Vinicius Pereira Silva' }];
    const site = [
      { numero: '64076', data_criacao: '2025-06-11T10:00:00', situacao: 'Pedido Entregue', cancelado: 0, valor_total: 448.20, origem: 'api', vendedor: null },
      { numero: '61111', data_criacao: '2024-12-20T10:00:00', situacao: 'Pedido Entregue', cancelado: 0, valor_total: 93.10, origem: 'api', vendedor: null },
      { numero: '55416', data_criacao: '2024-05-27T10:00:00', situacao: 'Pedido Entregue', cancelado: 0, valor_total: 268.21, origem: 'api', vendedor: null },
    ];
    return { ok: true, pedidos: canal === 'off' ? off : [...off, ...site] };
  }
  if (u.includes('api/produtos.php')) return { ok: true, produtos: [] };
  return { ok: true };
}

// ---------------- contexto vm + mini-DOM ----------------
const ctx = {
  console,
  window: {},
  location: { search: '' },
  localStorage: { getItem() { return null; }, setItem() {} },
  URLSearchParams,
  setTimeout, clearTimeout,
  Intl, Date, Math, JSON, Number, String, Array, Object, Map, Set, Promise, RegExp,
  fetch: async (url) => {
    const u = String(url);
    fetchCalls.push(u);
    return { ok: true, headers: { get: () => null }, json: async () => respostaPara(u) };
  },
};
ctx.window = ctx;
ctx.window.__PAGE = 'clientes';
ctx.window.__CHAMADOS = false;   // sem o caderno de chamados: menos fetch pra simular
ctx.window.__RECEITA = true;
ctx.window.__CSRF = 'x';
ctx.window.__NAV = [];
ctx.window.temPapel = (p) => p === 'admin';
ctx.window.lucide = { createIcons() {} };
let selectionText = '', selectionNodes = [];
ctx.window.getSelection = () => ({ toString: () => selectionText, anchorNode: selectionNodes[0], focusNode: selectionNodes[1] });
const copied = [];
ctx.navigator = { clipboard: { writeText: async (s) => { copied.push(s); } } };
ctx.window.charts = {};
ctx.charts = ctx.window.charts;

const root = new El('html');
const body = new El('body');
root.appendChild(body);
const contentDiv = new El('div'); contentDiv.setAttribute('id', 'content'); body.appendChild(contentDiv);
const logoutBtn = new El('a'); logoutBtn.setAttribute('id', 'logout-btn'); body.appendChild(logoutBtn);
const byId = new Map();
function registerIds(node) {
  if (node.tagName !== '#text') {
    const id = node.getAttribute('id');
    if (id) byId.set(id, node);
    node.children.forEach(registerIds);
  }
}
registerIds(root);
// innerHTML precisa re-registrar ids toda vez que o app redesenha um pedaço da árvore.
const origSetInnerHTML = Object.getOwnPropertyDescriptor(El.prototype, 'innerHTML').set;
Object.defineProperty(El.prototype, 'innerHTML', {
  set(html) { origSetInnerHTML.call(this, html); registerIds(this); },
});

ctx.document = {
  getElementById: (id) => byId.get(id) || null,
  querySelectorAll: (sel) => root.querySelectorAll(sel),
  querySelector: (sel) => root.querySelector(sel),
  createElement: (tag) => new El(tag),
  documentElement: new El('html'),
  addEventListener() {},
  body,
  activeElement: null,
};
ctx.window.document = ctx.document;

vm.createContext(ctx);
vm.runInContext(sharedSrc, ctx, { filename: 'app-shared.js' });
vm.runInContext(gestaoSrc, ctx, { filename: 'app-gestao.js' }); // boot() roda sozinho no fim do arquivo

// ---------------- checks ----------------
const flush = async () => { for (let k = 0; k < 5; k++) await new Promise((r) => setImmediate(r)); };
const canalDe = (u) => new URL(u, 'http://localhost/').searchParams.get('canal');
const chamadasLista = () => fetchCalls.filter((u) => u.includes('recorte=lista'));
const chamadasPedidos = () => fetchCalls.filter((u) => u.includes('pedidos_de=999'));
const ultimoCanal = () => canalDe(chamadasLista().at(-1));
const click = (el) => el.dispatchEvent(new Ev('click'));

await flush();
assert.equal(ultimoCanal(), 'todos', 'carga inicial deveria mandar canal=todos');
assert.equal(root.querySelector('.cli-fil').parent.classList.contains('grid-cols-2'), true,
  'os quatro segmentos ocupam duas colunas no celular');
assert.equal(byId.get('cli-letras').classList.contains('flex-nowrap'), true, 'A–Z dos clientes fica numa faixa');
assert.equal(byId.get('cli-letras').classList.contains('overflow-x-auto'), true, 'A–Z dos clientes rola dentro da faixa');
assert.match(byId.get('cli-legenda').textContent, /Todos os canais/, 'legenda inicial deveria falar em todos os canais');
assert.match(byId.get('cli-legenda').textContent, /site \(Loja Integrada\), Bling e loja física juntos · ligue o Vendas OFF para ver somente vendas de balcão ou links de pagamento/,
  'legenda deve explicar Todos e o filtro OFF');

click(root.querySelector('.cli-canal'));
await flush();
assert.equal(ultimoCanal(), 'off', 'ligar Vendas OFF deveria mandar canal=off');

const chipAlan = root.querySelectorAll('.cli-vend').find((b) => (b.dataset.vend || '').includes('Alan'));
click(chipAlan);
await flush();
assert.equal(canalDe(chamadasLista().at(-1)), 'off');
assert.ok(chamadasLista().at(-1).includes('vendedor='), 'deveria mandar vendedor= com Alan selecionado');

const btnTodos = root.querySelectorAll('.cli-fil').find((b) => b.dataset.fil === 'todos');
click(btnTodos);
await flush();
assert.equal(ultimoCanal(), 'todos', 'botão principal Todos deveria voltar canal=todos');
assert.ok(!chamadasLista().at(-1).includes('vendedor='), 'vendedor não deveria vazar depois do botão Todos');
assert.ok(byId.get('cli-vendedor-row').classList.contains('hidden'), 'linha de vendedores deveria sumir');
assert.equal(root.querySelector('.cli-canal').getAttribute('aria-pressed'), 'false', 'chip Vendas OFF não deveria ficar aceso');
assert.match(byId.get('cli-legenda').textContent, /Todos os canais/, 'legenda deveria voltar a falar em todos os canais');

// abre a linha do cliente misto em OFF -> cacheia só o pedido OFF (Caso B, isolado)
click(root.querySelector('.cli-canal')); await flush();               // liga OFF
assert.equal(ultimoCanal(), 'off');
click(root.querySelector('.cli-row')); await flush();
assert.equal(canalDe(chamadasPedidos().at(-1)), 'off');
assert.match(byId.get('cli-table').textContent, /B65265/);
assert.doesNotMatch(byId.get('cli-table').textContent, /64076/, 'em OFF não deveria mostrar pedido do site');

click(root.querySelector('.cli-row')); await flush();                 // fecha a linha
click(root.querySelector('.cli-canal')); await flush();               // desliga OFF -> todos
assert.equal(ultimoCanal(), 'todos');
const antesPedidos = chamadasPedidos().length;
click(root.querySelector('.cli-row')); await flush();                 // reabre a MESMA linha
assert.ok(chamadasPedidos().length > antesPedidos, 'reabrir depois de trocar canal não pode reusar o cache antigo (CLI_PEDIDOS_CACHE)');
assert.equal(canalDe(chamadasPedidos().at(-1)), 'todos');
for (const num of ['B65265', '64076', '61111', '55416']) {
  assert.match(byId.get('cli-table').textContent, new RegExp(num), `deveria mostrar o pedido ${num} em Todos, unindo os dois canais`);
}

// Plano 282: autoabre o numero textual canonico, inclusive B minusculo e digitos.
for (const [busca, esperado] of [['B65071', 'B65071'], ['b65071', 'B65071'], ['65071', 'B65071'], ['57152', '57152']]) {
  vm.runInContext(`CLI_BUSCA = ${JSON.stringify(busca)}; CLI_PED_EXPANDED = null; CLI_EXPANDED = null; CLI_PEDIDOS_CACHE.clear(); fetchClientes()`, ctx);
  await flush();
  assert.equal(vm.runInContext('CLI_PED_EXPANDED', ctx), esperado, `busca ${busca} deve abrir ${esperado}`);
}

// T7: o número e o botão de cópia não alternam a linha; a célula fora deles alterna.
vm.runInContext("CLI_PED_EXPANDED = null; CLI_EXPANDED = 1001; drawClientesTable()", ctx);
assert.ok(root.querySelectorAll('[data-ped-copiar]').length >= 4, 'desktop e card mobile recebem o botão');
assert.match(root.querySelector('.ped-row').textContent, /B65071/);
let row = root.querySelector('.ped-row');
const botaoCopiar = row.querySelector('[data-ped-copiar]');
assert.equal(botaoCopiar.getAttribute('aria-label'), 'Copiar número do pedido');
assert.ok(botaoCopiar.classList.contains('min-h-11') && botaoCopiar.classList.contains('min-w-11'), 'alvo de 44px no celular');
assert.ok(botaoCopiar.classList.contains('md:min-h-8') && botaoCopiar.classList.contains('md:min-w-8'), 'linha desktop não cresce pelo botão');
assert.equal(botaoCopiar.querySelector('[data-lucide]').getAttribute('data-lucide'), 'copy');
click(row.querySelector('[data-ped-numero]')); await flush();
assert.equal(vm.runInContext('CLI_PED_EXPANDED', ctx), null, 'clique no texto preserva a linha');
click(row.querySelector('[data-ped-copiar]')); await flush();
assert.equal(copied.at(-1), 'B65071');
assert.equal(vm.runInContext('CLI_PED_EXPANDED', ctx), null, 'copiar não alterna a linha');
assert.match(row.querySelector('[data-ped-feedback]').textContent, /Copiado/);
const feedbackCopiar = row.querySelector('[data-ped-feedback]');
click(root.querySelectorAll('.ped-row').at(-1).querySelector('[data-ped-copiar]')); await flush();
assert.equal(vm.runInContext('CLI_PED_EXPANDED', ctx), null, 'card mobile também não alterna');
row = root.querySelector('.ped-row'); click(row.querySelector('td')); await flush();
assert.equal(vm.runInContext('CLI_PED_EXPANDED', ctx), 'B65071', 'clique fora do número alterna');
selectionText = 'B65071'; row = root.querySelector('.ped-row');
selectionNodes = [row.querySelector('[data-ped-numero]'), row.querySelector('[data-ped-numero]')];
click(row.querySelector('td')); await flush();
assert.equal(vm.runInContext('CLI_PED_EXPANDED', ctx), 'B65071', 'seleção por arraste não recolhe');
selectionNodes = [root, root]; row = root.querySelector('.ped-row'); click(row.querySelector('td')); await flush();
assert.equal(vm.runInContext('CLI_PED_EXPANDED', ctx), null, 'seleção fora da linha não bloqueia o clique');
selectionText = '';

// Fallback sem Clipboard API: textarea temporário e execCommand.
ctx.navigator.clipboard = null; let fallbackValor = null;
const createElement = ctx.document.createElement;
ctx.document.createElement = (tag) => { const e = createElement(tag); if (tag === 'textarea') e.select = () => { fallbackValor = e.value; }; return e; };
ctx.document.execCommand = (cmd) => cmd === 'copy';
click(root.querySelector('.ped-row').querySelector('[data-ped-copiar]')); await flush();
assert.equal(fallbackValor, 'B65071', 'fallback copia o mesmo número');
assert.match(root.querySelector('.ped-row').querySelector('[data-ped-feedback]').textContent, /Copiado/, 'fallback confirma sucesso');

// Sugestões/Leads usam drawContato() e o mesmo HTML de pedidos.
const contBody = new El('div'); contBody.setAttribute('id', 'cont-body'); body.appendChild(contBody);
const contPager = new El('div'); contPager.setAttribute('id', 'cont-pager'); body.appendChild(contPager);
registerIds(contBody); registerIds(contPager);
vm.runInContext("CONT_ROWS = [{ ...CLI_ROWS[0], ultima_compra: '2026-09-21', total_pedidos: 2, total_gasto: 200 }]; CONT_TOTAL = 1; CONT_TAB = 'sugestoes'; CONT_LOADING = false; CONT_EXPANDED = 1001; CONT_PED_EXPANDED = null; drawContato()", ctx);
assert.equal(contBody.querySelector('.cont-row').parent.parent.classList.contains('md:hidden'), true, 'Vendas usa cartão no celular');
assert.ok(contBody.querySelector('#cont-table'), 'Vendas conserva tabela no desktop');
assert.ok(contBody.querySelectorAll('.cont-row').length >= 2, 'cartão e tabela recebem os mesmos clientes');
assert.match(contBody.querySelector('.cont-row').textContent, /Sem comprar/, 'cartão exibe os dados do recorte');
row = contBody.querySelector('.ped-row');
assert.ok(row, 'lista de contato mostra pedidos');
click(row.querySelector('[data-ped-numero]')); await flush();
assert.equal(vm.runInContext('CONT_PED_EXPANDED', ctx), null, 'texto não alterna em Sugestões');
click(row.querySelector('[data-ped-copiar]')); await flush();
assert.equal(vm.runInContext('CONT_PED_EXPANDED', ctx), null, 'botão não alterna em Sugestões');
row = contBody.querySelector('.ped-row'); click(row.querySelector('td')); await flush();
assert.equal(vm.runInContext('CONT_PED_EXPANDED', ctx), 'B65071', 'clique fora alterna em Sugestões');
selectionText = 'B65071'; row = contBody.querySelector('.ped-row');
selectionNodes = [row.querySelector('[data-ped-numero]'), row.querySelector('[data-ped-numero]')];
click(row.querySelector('td')); await flush();
assert.equal(vm.runInContext('CONT_PED_EXPANDED', ctx), 'B65071', 'seleção não recolhe em Sugestões');
selectionNodes = [root, root]; row = contBody.querySelector('.ped-row'); click(row.querySelector('td')); await flush();
assert.equal(vm.runInContext('CONT_PED_EXPANDED', ctx), null, 'seleção fora da linha não bloqueia Sugestões');
selectionText = '';
vm.runInContext('CLI_TOTAL = 300; CLI_PAGE = 5; drawCliPager(); CONT_TOTAL = 300; CONT_PAGE = 5; drawContPager()', ctx);
for (const [pager, rotulo] of [[byId.get('cli-pager'), 'Clientes'], [contPager, 'Vendas']]) {
  const mobile = pager.querySelectorAll('span').find((x) => x.classList.contains('sm:hidden'));
  assert.ok(mobile, `${rotulo}: janela móvel existe`);
  const paginas = mobile.querySelectorAll('button[data-page]').map((b) => Number(b.dataset.page));
  assert.deepEqual(paginas, [4, 4, 5, 6, 6], `${rotulo}: só vizinhas e setas no mobile`);
  assert.ok(mobile.querySelector('button').classList.contains('min-h-11'), `${rotulo}: alvo móvel de 44px`);
}
vm.runInContext("CONT_TAB = 'leads'; CONT_ROWS = [{ ...CLI_ROWS[0], grupo: 'cancelados', data_criacao: '2026-09-20', pedidos_cancelados: 1, ultima_tentativa: '2026-09-21' }]; CONT_EXPANDED = null; drawContato()", ctx);
assert.match(contBody.querySelector('.cont-row').textContent, /Cadastrado em/, 'Leads também usa cartão com seus campos');
assert.match(contBody.querySelector('.cont-row').textContent, /Tentativas/, 'Leads mantém o número de tentativas');
click(contBody.querySelector('.cont-row')); await flush();
assert.equal(vm.runInContext('CONT_EXPANDED', ctx), 1001, 'cartão de Leads abre o histórico');
await new Promise((r) => setTimeout(r, 1600));
assert.equal(feedbackCopiar.textContent, '', 'feedback some depois de cerca de 1,5s');

console.log('test-clientes-canal-todos: TODOS OS CHECKS PASSARAM');
