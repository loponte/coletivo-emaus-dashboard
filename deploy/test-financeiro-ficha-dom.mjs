/* Plano 277 — teste de DOM (sem navegador) da ficha lateral do Financeiro: carrega
   web/app-financeiro-ficha.js num contexto node:vm com os globais que app-shared.js daria
   ($, esc, brl, dmy, gesTag, C) e prova, sobre o HTML gerado:
     1. conta a RECEBER com taxa mostra "Taxa" e "Líquido";
     2. conta a PAGAR não mostra nem "Taxa" nem "Líquido" (nem quando a linha os traz);
     3. campo vazio SOME — nenhum "—" enfileirado e nenhuma seção vazia;
     4. "Dar baixa" some quando a conta já está paga (situacao 2);
     5. o formulário de editar nasce com os valores da linha (e o detalhe por cima);
     6. "Confirmar baixa" nasce disabled (portador e categoria são obrigatórios);
     7. texto vindo da API é escapado (<script> no histórico vira &lt;script&gt;). */
import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const src = fs.readFileSync(new URL('../web/app-financeiro-ficha.js', import.meta.url), 'utf8');

const REFS = {
  formas: [{ id: 4139559, descricao: 'Pagali Pix' }],
  categorias: [{ id: 81, descricao: 'Despesas gerais', tipo: 1 }, { id: 92, descricao: 'Vendas', tipo: 2 }],
  portadores: [{ id: 71, descricao: 'Bradesco' }],
};

function contexto() {
  const ctx = {
    console,
    document: { addEventListener() {}, querySelectorAll() { return []; }, createElement: () => ({ }), body: { appendChild() {} }, activeElement: null },
    esc: (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])),
    brl: (n) => (n == null ? '—' : 'R$ ' + Number(n).toFixed(2).replace('.', ',')),
    dmy: (iso) => { if (!iso) return '—'; const m = String(iso).slice(0, 10).match(/^(\d{4})-(\d{2})-(\d{2})$/); return m ? `${m[3]}/${m[2]}/${m[1]}` : iso; },
    gesTag: (t) => `<span class="tag">${t}</span>`,
    C: { red: '#f00', amber: '#fa0', green: '#0f0', slate: '#888' },
    $: () => null,
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(src, ctx, { filename: 'app-financeiro-ficha.js' });
  ctx.FinanceiroFicha.init({
    refs: () => REFS,
    nomeRef: (grupo, id) => { const r = REFS[grupo].find((x) => String(x.id) === String(id)); return r ? r.descricao : `#${id}`; },
    post: async () => ({ status: 200, json: { ok: true } }),
    fetchJson: async () => ({ status: 200, json: null }),
  });
  return ctx;
}

const linhaReceber = {
  tipo: 'receber', id: 1000, contato_id: 2000, contato_nome: 'Manuela Manzioli', contato_documento: 'DOC-0',
  historico: 'Venda no site', numero_documento: null, vencimento: '2026-08-01', vencimento_original: '2026-07-25',
  emissao: '2026-07-01', competencia: null, valor: 105.65, saldo: 105.65, situacao: 1, situacao_rotulo: 'Em aberto',
  forma_pagamento_id: 4139559, portador_id: 71, categoria_id: 92, origem_numero: 'NF-0',
  origem_url: 'https://example.test/0', taxa: 1.06, liquido: 104.59, detalhe_em: '2026-09-10T00:00:00+00:00',
};
const linhaPagar = {
  tipo: 'pagar', id: 501, contato_id: 601, contato_nome: 'Fornecedor Um', contato_documento: null,
  historico: null, numero_documento: 'P-501', vencimento: '2026-08-10', vencimento_original: null,
  emissao: '2026-08-01', competencia: '2026-08-01', valor: 50, saldo: 25, situacao: 1, situacao_rotulo: 'Em aberto',
  forma_pagamento_id: 4139559, portador_id: 71, categoria_id: 81, origem_numero: null, origem_url: null,
  // o espelho de PAGAR nunca calcula taxa/líquido; se algo os trouxer, a ficha ainda assim não os mostra
  taxa: 9.99, liquido: 40.01, detalhe_em: '2026-09-10T00:00:00+00:00',
};
const rotulo = (r) => new RegExp(`shrink-0">${r}</span>`);

// 1 + 3 + 7 — conta a receber
{
  const c = contexto();
  const html = c.FinanceiroFicha.fichaHtml({ ...linhaReceber, historico: 'Venda <script>alert(1)</script>' }, null, 'receber', false);
  assert.match(html, rotulo('Taxa'), 'receber mostra Taxa');
  assert.match(html, rotulo('Líquido'), 'receber mostra Líquido');
  assert.match(html, /R\$ 104,59/, 'o líquido da linha');
  assert.match(html, /data-fin-sec="Cliente"/, 'receber chama a pessoa de Cliente');
  assert.doesNotMatch(html, /data-fin-sec="Fornecedor"/);
  assert.match(html, rotulo('Vencimento original'));
  assert.match(html, /25\/07\/2026/);
  assert.match(html, /&lt;script&gt;/, 'histórico escapado');
  assert.doesNotMatch(html, /<script>/, 'nenhum <script> cru');
  // campos que a linha não tem não podem virar "—"
  assert.doesNotMatch(html, rotulo('Competência'), 'competência vazia some');
  assert.doesNotMatch(html, rotulo('Nº documento'), 'nº documento vazio some');
  assert.doesNotMatch(html, /—/, 'nenhum travessão de campo vazio na ficha');
}

// 2 + 3 — conta a pagar
{
  const c = contexto();
  const html = c.FinanceiroFicha.fichaHtml(linhaPagar, null, 'pagar', false);
  assert.doesNotMatch(html, rotulo('Taxa'), 'pagar NÃO mostra Taxa');
  assert.doesNotMatch(html, rotulo('Líquido'), 'pagar NÃO mostra Líquido');
  assert.match(html, /data-fin-sec="Fornecedor"/);
  assert.doesNotMatch(html, /data-fin-sec="Origem"/, 'seção Origem vazia some inteira');
  assert.doesNotMatch(html, /data-fin-sec="Histórico"/, 'seção Histórico vazia some inteira');
  assert.doesNotMatch(html, rotulo('Documento'), 'documento vazio some');
  assert.doesNotMatch(html, rotulo('Vencimento original'), 'vencimento original vazio some');
  assert.match(html, /Bradesco/); assert.match(html, /Despesas gerais/);
  assert.doesNotMatch(html, /—/, 'nenhum travessão de campo vazio na ficha');
}

// a seção mostra "carregando…" enquanto o detalhe não chegou
{
  const c = contexto();
  const html = c.FinanceiroFicha.fichaHtml({ ...linhaPagar, historico: null }, null, 'pagar', true);
  assert.match(html, /data-fin-sec="Histórico"/); assert.match(html, /carregando…/);
}

// 4 — "Dar baixa" some com situacao 2
{
  const c = contexto();
  assert.match(c.FinanceiroFicha.acoesHtml(linhaPagar), /id="fin-dar-baixa"/, 'conta em aberto tem Dar baixa');
  assert.doesNotMatch(c.FinanceiroFicha.acoesHtml({ ...linhaPagar, situacao: 2 }), /id="fin-dar-baixa"/, 'conta paga não tem Dar baixa');
  assert.match(c.FinanceiroFicha.acoesHtml({ ...linhaPagar, situacao: 2 }), /id="fin-editar"/, 'Editar continua');
}

// 5 — o formulário de editar nasce com os valores da linha (detalhe por cima)
{
  const c = contexto();
  const det = { historico: 'Histórico 501', competencia: '2026-08-15', documento: 'P-501', portador_id: 71, categoria_id: 81, saldo: 25 };
  const v = c.FinanceiroFicha.valoresIniciais(linhaPagar, det);
  assert.equal(v.valor, '50.00'); assert.equal(v.vencimento, '2026-08-10');
  assert.equal(v.historico, 'Histórico 501'); assert.equal(v.competencia, '2026-08-15');
  const html = c.FinanceiroFicha.formHtml('pagar', v, [{ id: 601, nome: 'Fornecedor Um' }]);
  assert.match(html, /id="fin-valor"[^>]*value="50\.00"/);
  assert.match(html, /id="fin-vencimento"[^>]*value="2026-08-10"/);
  assert.match(html, /id="fin-emissao"[^>]*value="2026-08-01"/);
  assert.match(html, /id="fin-fornecedor"[^>]*value="Fornecedor Um"/);
  assert.match(html, />Histórico 501<\/textarea>/);
  assert.match(html, /<option value="4139559" selected>/, 'forma da linha vem selecionada');
  assert.match(html, /<option value="71" selected>/, 'conta financeira da linha vem selecionada');
  assert.match(html, /<option value="81" selected>/, 'categoria da linha vem selecionada');
  assert.match(html, /Fornecedor\*/, 'pagar pede Fornecedor');
  // categoria filtrada por tipo: pagar não oferece a de receita (92) e receber não oferece a de despesa (81)
  assert.doesNotMatch(html, /<option value="92"/, 'pagar não oferece categoria de receita');
  const htmlR = c.FinanceiroFicha.formHtml('receber', {}, []);
  assert.match(htmlR, /Cliente\*/, 'receber pede Cliente');
  assert.match(htmlR, /<option value="92"/); assert.doesNotMatch(htmlR, /<option value="81"/);
}

// 6 — "Confirmar baixa" nasce disabled
{
  const c = contexto();
  const rodape = c.FinanceiroFicha.rodapeHtml('baixa');
  assert.match(rodape, /id="fin-bx-confirmar" disabled/, 'Confirmar baixa nasce travado');
  const form = c.FinanceiroFicha.formBaixaHtml(linhaPagar, 'pagar');
  assert.match(form, /id="fin-bx-data"/); assert.match(form, /id="fin-bx-portador"/);
  assert.match(form, /id="fin-bx-categoria"/); assert.match(form, /id="fin-bx-juros"/);
  assert.match(form, /id="fin-bx-desconto"/); assert.match(form, /id="fin-bx-acrescimo"/);
  assert.match(form, /id="erro-portador_id"/, 'erro por campo tem alvo próprio');
  // no incluir o "Salvar e dar baixa" também nasce travado; no editar, não
  assert.match(c.FinanceiroFicha.rodapeHtml('incluir'), /id="fin-baixar" disabled/);
  assert.doesNotMatch(c.FinanceiroFicha.rodapeHtml('editar'), /id="fin-baixar" disabled/);
}

console.log('test-financeiro-ficha-dom: TODOS OS CHECKS PASSARAM');
