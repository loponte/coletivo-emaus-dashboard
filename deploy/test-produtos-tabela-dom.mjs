/* Plano 304 (Parte A) — tabela nova de Produtos (web/app-produtos-lista.js).
   Sem navegador e sem npm: carrega web/app-shared.js e web/app-produtos-lista.js DE VERDADE
   num node:vm, com um mini-DOM só do que a tela usa (getElementById, os chips, o <thead>
   que o bindSort real liga e o listener único da raiz). O fetch é falso e guarda as URLs.

   O que prova:
     1. carga inicial: chip padrão = Ativos (aria-pressed) e a chamada vai com
        filtro=ativos&ordem=recente&dir=desc&pagina=1 (decisão do Loponte, 28/09);
     2. o <thead> passa pelo bindSort REAL: clicar em "Estoque" busca de novo com
        ordem=estoque&dir=desc na página 1; o 3º clique volta a "mais recentes";
     3. o chip Desalinhados (achado no HTML pelo RÓTULO) manda filtro=desalinhados; em Ativos
        o aviso-atalho diz quantos ativos ficaram de fora (contagens.ativos_fora) e leva ao
        chip; os chips mostram as contagens do servidor;
     4. etiqueta discreta só na linha desalinhada; a linha abre a MESMA ficha
        (toggleProdutoBling para raiz do Bling, toggleProdutoParent para só-LI);
     5. resposta velha (filtro trocado no meio) é descartada; frescor do estoque.
   Depois roda a MESMA bateria contra mutantes de texto do arquivo — cada um tem de reprovar.

   Rodar: node deploy/test-produtos-tabela-dom.mjs */
import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const RAIZ = new URL('..', import.meta.url).pathname;
const SHARED = fs.readFileSync(RAIZ + 'web/app-shared.js', 'utf8');
const LISTA = fs.readFileSync(RAIZ + 'web/app-produtos-lista.js', 'utf8');

const LINHAS = [
  { id_li: null, id_bling: 900, nome: 'CAMISETA OVERSIZED FREEDOM', sku: 'F8NR86J5P', imagem: null, ativo: true, estoque: 12, preco_min: 89.9, preco_max: 99.9, variacoes: 5, alinhamento: 'ok', recente: 1, novidade: 1 },
  { id_li: null, id_bling: 800, nome: 'POLO FEMININA PRETA', sku: 'POLOF', imagem: null, ativo: true, estoque: 0, preco_min: 120, preco_max: 120, variacoes: 4, alinhamento: 'parcial', recente: 0.9, novidade: 2 },
  { id_li: 55, id_bling: null, nome: 'BONÉ ANTIGO', sku: 'BONE1', imagem: null, ativo: false, estoque: null, preco_min: null, preco_max: null, variacoes: 0, alinhamento: 'so_li', recente: 0.1, novidade: 3000 },
];
const CONTAGENS = { todos: 3413, ativos: 123, inativos: 2861, sem_estoque: 105, desalinhados: 3032, ativos_fora: 89 };

function classList() {
  const s = new Set();
  return { add: (c) => s.add(c), remove: (c) => s.delete(c), contains: (c) => s.has(c), toggle: (c, on) => (on ? s.add(c) : s.delete(c)), s };
}

function montar(fonteLista) {
  const els = {};
  const chips = {};       // data-f -> {aria, classes}
  const ths = {};         // data-sort -> th falso (o bindSort real liga o clique nele)
  const urls = [];
  const pendentes = [];   // respostas que o teste resolve na mão
  const fichas = [];
  let alinhamento = 0;

  function el(id) {
    if (els[id]) return els[id];
    const ouvintes = {};
    const e = {
      id, value: '', textContent: '', style: {}, dataset: {}, classList: classList(), ouvintes,
      _html: '',
      get innerHTML() { return this._html; },
      set innerHTML(v) { this._html = String(v); },
      addEventListener(t, fn) { (ouvintes[t] ||= []).push(fn); },
      setAttribute() {},
      querySelector(sel) {
        if (sel !== 'thead') return null;
        const m = /<thead[\s\S]*?<\/thead>/.exec(this._html);
        if (!m) return null;
        return {
          querySelectorAll(q) {
            if (q !== 'th[data-sort]') return [];
            return [...m[0].matchAll(/<th [^>]*data-sort="([^"]+)"/g)].map(([, k]) => {
              const oth = {};
              const th = {
                dataset: { sort: k }, closest: (s) => (s === 'table' ? { parentElement: { closest: () => null } } : null),
                addEventListener(t, fn) { (oth[t] ||= []).push(fn); },
                clicar() { (oth.click || []).forEach((fn) => fn({ stopPropagation() {}, preventDefault() {} })); },
              };
              ths[k] = th;
              return th;
            });
          },
        };
      },
    };
    els[id] = e;
    return e;
  }

  const document = {
    documentElement: { classList: { contains: () => false } },
    addEventListener() {}, removeEventListener() {},
    getElementById: el,
    querySelector: () => null,
    querySelectorAll(sel) {
      if (sel !== '#pl-chips [data-f]') return [];
      const m = /id="pl-chips"[^>]*>([\s\S]*?)<\/div>/.exec(el('ges-body').innerHTML);
      if (!m) return [];
      return [...m[1].matchAll(/data-f="([^"]+)"/g)].map(([, f]) => {
        const c = chips[f] = { aria: null, classes: classList() };
        return { dataset: { f }, classList: c.classes, setAttribute: (a, v) => { if (a === 'aria-pressed') c.aria = v; } };
      });
    },
  };

  const ctx = {
    document, console, URLSearchParams, setTimeout, clearTimeout, Date, Math, Number, String, Array, Intl, Promise,
    localStorage: { getItem: () => null, setItem() {} },
    fetch(url) {
      urls.push(String(url));
      return new Promise((res) => pendentes.push({ url: String(url), res }));
    },
    prodThumbHtml: () => '<span class="prod-thumb"></span>',
    toggleProdutoBling: (n, row) => fichas.push({ tipo: 'bling', row }),
    toggleProdutoParent: (n, row) => fichas.push({ tipo: 'li', row }),
    carregarAlinhamento: () => { alinhamento++; },
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(SHARED, ctx);
  vm.runInContext(fonteLista, ctx);

  const tick = () => new Promise((r) => setImmediate(r));
  async function responder(i, corpo) {
    const p = pendentes[i];
    p.res({ ok: true, json: async () => corpo });
    for (let k = 0; k < 5; k++) await tick();
  }
  function params(u) { return new URLSearchParams(u.split('?')[1] || ''); }
  function clicarRaiz(alvos) {
    const ev = { target: { closest: (s) => alvos[s] || null } };
    (el('pl-raiz').ouvintes.click || []).forEach((fn) => fn(ev));
  }
  return { ctx, el, chips, ths, urls, pendentes, fichas, responder, params, clicarRaiz, get alinhamento() { return alinhamento; } };
}

async function bateria(fonteLista) {
  const t = montar(fonteLista);
  t.ctx.window.__EDICAO_PRODUTO = true;
  t.ctx.renderProdutosLista();

  // 1. padrão: Ativos + mais recentes primeiro
  assert.equal(t.chips.ativos && t.chips.ativos.aria, 'true', 'chip padrão é Ativos (aria-pressed=true)');
  for (const f of ['todos', 'inativos', 'sem_estoque', 'desalinhados']) {
    assert.equal(t.chips[f] && t.chips[f].aria, 'false', `chip ${f} nasce apagado`);
  }
  assert.ok(t.chips.ativos.classes.contains('bg-brand-blue'), 'chip Ativos aceso');
  assert.equal(t.urls.length, 1, '1 chamada na carga');
  assert.ok(t.urls[0].startsWith('api/produtos_lista.php?'), 'chama api/produtos_lista.php');
  let p = t.params(t.urls[0]);
  assert.equal(p.get('filtro'), 'ativos', 'carga inicial: filtro=ativos');
  assert.equal(p.get('ordem'), 'recente', 'carga inicial: ordem=recente');
  assert.equal(p.get('dir'), 'desc', 'carga inicial: mais recentes PRIMEIRO (desc)');
  assert.equal(p.get('pagina'), '1');
  assert.equal(t.alinhamento, 1, 'a ficha continua com o alinhamento do Plano 302');

  await t.responder(0, { ok: true, produtos: LINHAS, total: 123, pagina: 1, por_pagina: 50, contagens: CONTAGENS, estoque_atualizado_em: new Date(Date.now() - 5 * 60000).toISOString() });
  const html = t.el('pl-tabela').innerHTML;
  assert.ok(html.includes('data-sort="recente" aria-sort="descending"'), '"Mais recente" aparece ordenada (desc)');
  assert.match(html, /Toque ou clique no nome da coluna para ordenar/, 'mesma dica de Clientes & Vendas');
  for (const k of ['nome', 'estoque', 'preco', 'ativo', 'recente']) assert.ok(t.ths[k], `cabeçalho ${k} ligado pelo bindSort`);
  assert.match(t.el('pl-contagem').textContent, /1–3 de 123/, 'contagem com o total do servidor');
  assert.match(t.el('pl-pager').innerHTML, /data-page="3"/, 'paginador pelo total (123/50 = 3 páginas)');
  assert.equal(t.el('pl-frescor').textContent, 'Estoque atualizado há 5 min', 'frescor do estoque');

  // 4. etiquetas e ficha
  const grupos = html.split('<tbody class="pl-grupo').slice(1);
  assert.equal(grupos.length, 3, 'uma linha por produto');
  assert.doesNotMatch(grupos[0], /pl-etiqueta/, 'linha alinhada (ok) sem etiqueta');
  assert.match(grupos[1], /tamanhos faltando/, 'parcial: "tamanhos faltando"');
  assert.match(grupos[2], /só na Loja Integrada/, 'so_li: "só na Loja Integrada"');
  for (const g of grupos) {
    for (const c of ['prod-chev', 'prod-detail', 'es-tot']) assert.ok(g.includes(c), `a ficha de sempre acha .${c} no nó`);
  }
  assert.match(grupos[1], /esgotado/, 'estoque 0 = esgotado');
  assert.match(grupos[2], />3\.000º</, '"Mais recente" mostra a ordem de cadastro (1º = o mais novo), não o id');
  const grupoFalso = (i) => ({ dataset: { i: String(i) } });
  t.clicarRaiz({ '.pl-linha': { closest: (s) => (s === '.pl-grupo' ? grupoFalso(0) : null) } });
  t.clicarRaiz({ '.pl-linha': { closest: (s) => (s === '.pl-grupo' ? grupoFalso(2) : null) } });
  assert.deepEqual(t.fichas.map((f) => f.tipo), ['bling', 'li'], 'raiz do Bling abre a ficha do Bling; só-LI abre a da LI');
  assert.equal(t.fichas[0].row.id, 900); assert.equal(t.fichas[0].row.sku, 'F8NR86J5P');
  assert.equal(t.fichas[1].row.produto_id, '55');
  t.clicarRaiz({ '.prod-detail': {}, '.pl-linha': { closest: () => grupoFalso(0) } });
  assert.equal(t.fichas.length, 2, 'clique DENTRO da ficha aberta não fecha/reabre a linha');

  // aviso-atalho (em Ativos) e contagens nos chips — da MESMA resposta, sem 2ª chamada
  assert.equal(t.urls.length, 1, 'uma chamada só: as contagens vêm na resposta');
  assert.match(t.el('pl-desalinhados').innerHTML, /89 produtos ativos ficaram fora desta lista/, 'aviso com contagens.ativos_fora');
  assert.match(t.el('pl-desalinhados').innerHTML, /data-f="desalinhados"/, 'o aviso é atalho para o chip');
  assert.equal(t.el('pl-n-desalinhados').textContent, '3.032', 'chip Desalinhados com a contagem');
  assert.equal(t.el('pl-n-ativos').textContent, '123', 'chip Ativos com a contagem');

  // 2. cabeçalho: bindSort real -> nova busca no servidor, página 1
  t.ths.estoque.clicar();
  assert.equal(t.urls.length, 2, 'clique no cabeçalho busca de novo');
  p = t.params(t.urls[1]);
  assert.equal(p.get('ordem'), 'estoque'); assert.equal(p.get('dir'), 'desc'); assert.equal(p.get('pagina'), '1');
  assert.equal(p.get('filtro'), 'ativos', 'ordenar não muda o filtro');
  await t.responder(1, { ok: true, produtos: LINHAS, total: 3 });
  t.ths.estoque.clicar();
  assert.equal(t.params(t.urls[2]).get('dir'), 'asc', '2º clique: crescente');
  await t.responder(2, { ok: true, produtos: LINHAS, total: 3 });
  t.ths.estoque.clicar();
  p = t.params(t.urls[3]);
  assert.equal(p.get('ordem'), 'recente', '3º clique limpa: volta a mais recentes');
  assert.equal(p.get('dir'), 'desc');
  await t.responder(3, { ok: true, produtos: LINHAS, total: 3 });

  // 3. chip Desalinhados, achado no HTML pelo rótulo
  const m = /data-f="([^"]+)"[^>]*>Desalinhados</.exec(t.el('ges-body').innerHTML);
  assert.ok(m, 'chip "Desalinhados" existe');
  t.clicarRaiz({ '[data-f]': { dataset: { f: m[1] } } });
  p = t.params(t.urls[4]);
  assert.equal(p.get('filtro'), 'desalinhados', 'chip Desalinhados envia filtro=desalinhados');
  assert.equal(p.get('pagina'), '1');
  assert.equal(t.chips.desalinhados.aria, 'true', 'chip Desalinhados aceso');
  assert.equal(t.chips.ativos.aria, 'false', 'Ativos apagou');
  assert.equal(t.el('pl-desalinhados').innerHTML, '', 'fora de Ativos o aviso some (nas outras vistas o desalinhado aparece com etiqueta)');

  // 5. corrida: troca para Inativos antes de Desalinhados responder — a resposta velha é descartada
  t.clicarRaiz({ '[data-f]': { dataset: { f: 'inativos' } } });
  await t.responder(5, { ok: true, produtos: [LINHAS[2]], total: 1 });
  await t.responder(4, { ok: true, produtos: LINHAS, total: 99 });
  assert.match(t.el('pl-contagem').textContent, /de 1$/, 'resposta velha (Desalinhados) não sobrescreve Inativos');
  assert.match(t.el('pl-tabela').innerHTML, /BONÉ ANTIGO/);
  assert.doesNotMatch(t.el('pl-tabela').innerHTML, /FREEDOM/);

  // frescor velho vira aviso âmbar
  const velho = t.ctx.plFrescorTexto(new Date(Date.now() - 3 * 86400000).toISOString());
  assert.equal(velho.texto, 'Estoque atualizado há 3 dias'); assert.equal(velho.velho, true, '1 dia ou mais = âmbar');
  assert.equal(t.ctx.plFrescorTexto(null).texto, '', 'sem data = sem aviso');
}

await bateria(LISTA);
console.log('ok  tabela de Produtos: padrão Ativos + recentes, bindSort, chip Desalinhados, ficha, corrida');

const MUTANTES = [
  ['padrão vira Todos', "const PL_FILTRO_PADRAO = 'ativos';", "const PL_FILTRO_PADRAO = 'todos';"],
  ['cabeçalho sem bindSort', "bindSort(tabela.querySelector('thead'), PL.sort,", "void (tabela.querySelector('thead'), PL.sort,"],
  ['chip Desalinhados com chave errada', "['desalinhados', 'Desalinhados']", "['desalinhado', 'Desalinhados']"],
  ['ordem padrão crescente', "dir: PL.sort.dir === 1 ? 'asc' : 'desc'", "dir: PL.sort.dir === 1 ? 'desc' : 'asc'"],
  ['ficha trocada', 'if (p.id_bling != null) return toggleProdutoBling', 'if (p.id_bling == null) return toggleProdutoBling'],
  ['aviso sem a contagem de ativos de fora', 'Number(PL.contagens.ativos_fora) || 0', 'Number(PL.contagens.desalinhados) || 0'],
  ['sem descarte de resposta velha', '  if (seq !== PL.seq) return;\n  PL.carregando = false;', '  PL.carregando = false;'],
];
let falhas = 0;
for (const [nome, de, para] of MUTANTES) {
  assert.ok(LISTA.includes(de), `mutante "${nome}": trecho não achado em app-produtos-lista.js (mudou? atualize o teste)`);
  let reprovou = false;
  try { await bateria(LISTA.replace(de, para)); } catch (_) { reprovou = true; }
  if (reprovou) console.log(`ok  mutante reprovado: ${nome}`);
  else { console.log(`FALHA mutante passou: ${nome}`); falhas++; }
}
if (falhas) { console.error(`${falhas} mutante(s) sobreviveram`); process.exit(1); }
console.log('Tudo certo.');
