/* Plano 275 — teste de DOM (sem navegador) da ficha do pedido: carrega web/app-pedido-detalhe.js
   num contexto node:vm com os globais que app-shared.js/app-gestao.js dariam (esc, brl, nf, dmy,
   VER_RECEITA, PODE_ACOES_BLING) e prova, sobre o HTML gerado:
     1. campo vazio SOME (sem "Complemento", "Cupom", "Observações", "Nota fiscal" quando não há);
     2. sem VER_RECEITA não existe NENHUM "R$" — nem nos itens, nem em Valores/Parcelas/Frete;
     3. com VER_RECEITA os valores aparecem e o TOTAL é o da API;
     4. texto da API é escapado (nome com <script> vira &lt;script&gt;);
     5. o estado inicial + aviso quando a ficha ainda não chegou / falhou;
     6. a barra da Loja Integrada só existe para pedido do site com papel de ação, com o
        envio_id do detalhe no data-envio-id; o botão Editar do Bling trava com nota emitida;
     7. Plano 278 — o pedido do SITE usa o MESMO botão "Editar pedido": travado enquanto a
        ficha não chegou, travado sem a cópia no Bling ("ainda não chegou"), travado com nota
        na cópia, e SOLTO com d.bling.id sem nota; a ficha mostra "No Bling". */
import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const src = fs.readFileSync(new URL('../web/app-pedido-detalhe.js', import.meta.url), 'utf8');

function contexto(verReceita, podeAcoes = true) {
  const ctx = {
    console, CSS: { escape: (s) => s },
    document: { addEventListener() {}, querySelectorAll() { return []; }, body: { appendChild() {} }, activeElement: null },
    VER_RECEITA: verReceita, PODE_ACOES_BLING: podeAcoes,
    esc: (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])),
    brl: (n) => (n == null ? '—' : 'R$ ' + Number(n).toFixed(2).replace('.', ',')),
    nf: (n) => (n == null ? '—' : String(Math.round(n))),
    dmy: (iso) => { if (!iso) return '—'; const m = String(iso).slice(0, 10).match(/^(\d{4})-(\d{2})-(\d{2})$/); return m ? `${m[3]}/${m[2]}/${m[1]}` : iso; },
    $: () => null,
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(src, ctx, { filename: 'app-pedido-detalhe.js' });
  return ctx;
}

const detalheSite = (verReceita) => ({
  canal: 'site', numero: '72156',
  situacao: { nome: 'Pedido Pago', codigo: 'pedido_pago', cancelado: false },
  datas: { criacao: '2026-09-09T14:03:00', modificacao: '2026-09-10T08:00:00' },
  cliente: { nome: 'Ana <script>alert(1)</script>', email: 'ana@x.com', telefone: '11 98888-7777', documento_mascarado: '***.456.789-**' },
  entrega: { nome: 'Ana', endereco: 'Rua A', numero: '10', complemento: null, bairro: 'Centro', cidade: 'Osasco', uf: 'SP', cep: '06000-000', referencia: null },
  envio: { forma: 'PAC', valor: verReceita ? 19.9 : null, prazo: 7, rastreio: null, link: null, envio_id: 127982221 },
  pagamento: { forma: 'Pix', tipo: 'pix', parcelamento: 1, parcelas: [], pix: true, boleto: false },
  itens: [{ sku: 'CAM-01', nome: 'Camiseta', variacao: 'G', qtd: 2, unitario: verReceita ? 89.9 : null, subtotal: verReceita ? 179.8 : null, desconto_pct: null }],
  valores: verReceita ? { subtotal: 179.8, frete: 19.9, desconto: 0.55, outras: null, total: 199.15 } : { subtotal: null, frete: null, desconto: null, outras: null, total: null },
  cupom: null, observacoes: null, observacoes_internas: null, nota: null, vendedor: null, loja: null,
  historico: [{ quando: '2026-09-09T14:05:00', nome: 'Pedido Pago', por: 'gateway' }], utm: null,
});
const linha = { numero: '72156', origem: 'seed', itens: [{ sku: 'CAM-01', nome_produto: 'Camiseta', quantidade: 2 }] };

// 5. estado inicial + aviso
{
  const c = contexto(true);
  const html = c.pedidoDetalheHtml(linha, '<div id="inicial">espelho</div>');
  assert.match(html, /id="inicial"/); assert.match(html, /Carregando detalhe ao vivo/);
  c.__PED_DET.set('72156', 'erro');
  const h2 = c.pedidoDetalheHtml(linha, '<div id="inicial">espelho</div>');
  assert.match(h2, /id="inicial"/); assert.match(h2, /Detalhe ao vivo indisponível/);
  assert.doesNotMatch(h2, /R\$/);
}

// 1 + 3 + 4 + 6 — com receita
{
  const c = contexto(true);
  c.__PED_DET.set('72156', detalheSite(true));
  const html = c.pedidoDetalheHtml(linha, 'X');
  assert.doesNotMatch(html, /Carregando/);
  assert.match(html, /R\$ 199,15/, 'TOTAL da API');
  assert.match(html, /R\$ 89,90/, 'unitário do item');
  assert.match(html, /Rua A, 10 · Centro · Osasco\/SP · CEP 06000-000/, 'endereço em uma linha');
  assert.match(html, /wa\.me\/5511988887777/, 'telefone com link wa.me');
  assert.match(html, /\*\*\*\.456\.789-\*\*/, 'documento mascarado');
  assert.match(html, /&lt;script&gt;/, 'texto da API escapado'); assert.doesNotMatch(html, /<script>/);
  // rótulo de campo = `shrink-0">Rótulo</span>` (pedPar); seção = data-ped-sec. "Rastreio" existe
  // na BARRA de ações (placeholder/botão) — o que não pode existir é a LINHA da ficha.
  for (const ausente of ['Cupom', 'Rastreio', 'Referência', 'Vendedor', 'Campanha (UTM)']) {
    assert.doesNotMatch(html, new RegExp(`shrink-0">${ausente}</span>`), `campo vazio "${ausente}" não aparece`);
  }
  assert.doesNotMatch(html, /–/, 'complemento vazio não deixa o separador');
  for (const sec of ['Observações', 'Nota fiscal']) assert.doesNotMatch(html, new RegExp(`data-ped-sec="${sec}"`), `seção vazia "${sec}" some`);
  assert.match(html, /data-ped-sec="Histórico"/); assert.match(html, /gateway/);
  assert.match(html, /data-ped-acoes="72156" data-envio-id="127982221"/, 'barra da LI com o envio_id do detalhe');
  assert.match(html, /data-ped-acao="li_situacao"/); assert.match(html, /data-ped-acao="li_rastreio"/);
  assert.match(html, /data-ped-li-rastreio="72156"/);
  // sem papel de ação: sem barra
  const c2 = contexto(true, false); c2.__PED_DET.set('72156', detalheSite(true));
  assert.doesNotMatch(c2.pedidoDetalheHtml(linha, 'X'), /data-ped-acoes/);
}

// 2 — sem receita: nenhum R$
{
  const c = contexto(false);
  c.__PED_DET.set('72156', detalheSite(false));
  const html = c.pedidoDetalheHtml(linha, 'X');
  assert.doesNotMatch(html, /R\$/, 'sem VER_RECEITA não há R$');
  assert.doesNotMatch(html, /data-ped-sec="Valores"/, 'seção Valores some inteira');
  assert.match(html, /Camiseta/); assert.match(html, /Osasco/);   // o resto da ficha continua
}

// 6 — Bling: parcelas com nome da forma e botão Editar travado por nota
{
  const c = contexto(true);
  const dB = { canal: 'bling', numero: 'B64999', situacao: { nome: 'Pago', cancelado: false }, datas: { criacao: '2026-08-28' },
    cliente: { nome: 'Maria', documento_mascarado: null }, entrega: {}, envio: { forma: 'Destinatário (FOB)', valor: 0 },
    pagamento: { forma: 'C6 PIX', parcelas: [{ vencimento: '2026-08-28', valor: 94.82, forma: 'C6 PIX' }] },
    itens: [{ sku: 'ABC', nome: 'Camiseta', qtd: 1, unitario: 94.82, subtotal: 94.82, desconto_pct: null }],
    valores: { subtotal: 94.82, frete: 0, desconto: 0, outras: 0, total: 94.82 }, cupom: null, observacoes: 'Retira na loja',
    observacoes_internas: null, nota: { id: 555 }, vendedor: 'Larissa Cardozo', vendedor_id: 15596476923, loja: 203136992, historico: [], utm: null };
  const pB = { numero: 'B64999', origem: 'bling', itens: [] };
  c.__PED_DET.set('B64999', dB);
  const html = c.pedidoDetalheHtml(pB, 'X');
  assert.match(html, /28\/08\/2026 · R\$ 94,82 · C6 PIX/, 'parcela com vencimento, valor e forma');
  assert.match(html, /Larissa Cardozo/); assert.match(html, /Retira na loja/); assert.match(html, /data-ped-sec="Nota fiscal"/);
  assert.doesNotMatch(html, /data-ped-acoes/, 'pedido do Bling não ganha a barra da LI');
  assert.doesNotMatch(html, /Internas/, 'observação interna vazia some');
  const btn = c.pedidoEditarBtnHtml(pB);
  assert.match(btn, /disabled title="Pedido com nota fiscal emitida/);
  dB.nota = null;
  assert.doesNotMatch(c.pedidoEditarBtnHtml(pB), /disabled title=/);   // `disabled:opacity-50` é classe Tailwind, não o atributo
  assert.match(c.pedidoEditarBtnHtml({ numero: 'B1', origem: 'bling' }), /disabled title="Aguardando/);
  // Plano 278: pedido do site sem ficha NÃO sai mais vazio — sai travado "Aguardando".
  assert.match(c.pedidoEditarBtnHtml({ numero: '1', origem: 'seed' }), /disabled title="Aguardando/);
  // sem papel de ação continua vazio nos dois canais
  const cSem = contexto(true, false);
  assert.equal(cSem.pedidoEditarBtnHtml(pB), '');
  assert.equal(cSem.pedidoEditarBtnHtml({ numero: '65105', origem: 'li' }), '');
}

// 7 — Plano 278: pedido do SITE editável pela cópia no Bling
{
  const c = contexto(true);
  const pS = { numero: '65105', origem: 'li', itens: [] };
  assert.match(c.pedidoEditarBtnHtml(pS), /disabled title="Aguardando/, 'sem ficha: travado');

  const dS = detalheSite(true);
  dS.numero = '65105'; dS.bling = null;
  c.__PED_DET.set('65105', dS);
  assert.match(c.pedidoEditarBtnHtml(pS), /disabled title="Este pedido ainda não chegou ao Bling\."/, 'sem cópia no Bling: travado');
  const semCopia = c.pedidoDetalheHtml(pS, 'X');
  assert.doesNotMatch(semCopia, /shrink-0">No Bling<\/span>/, 'sem cópia, a linha "No Bling" some');

  dS.bling = { id: 26999000001, numero: 'B65105', situacao: 'Atendido', nota: null, vendedor_id: 15596476923 };
  assert.doesNotMatch(c.pedidoEditarBtnHtml(pS), /disabled title=/, 'com d.bling.id e sem nota: SOLTO');
  const comCopia = c.pedidoDetalheHtml(pS, 'X');
  assert.match(comCopia, /shrink-0">No Bling<\/span>/, 'linha "No Bling" na ficha');
  assert.match(comCopia, /B65105 · Atendido/, 'número e situação da cópia');
  assert.doesNotMatch(comCopia, /data-ped-sec="Nota fiscal"/, 'cópia sem nota: seção some');

  dS.bling.nota = { id: 555 }; dS.nota = { id: 555 };
  assert.match(c.pedidoEditarBtnHtml(pS), /disabled title="Pedido com nota fiscal emitida/, 'nota na cópia trava');
  assert.match(c.pedidoDetalheHtml(pS, 'X'), /data-ped-sec="Nota fiscal"/, 'nota da cópia aparece na ficha do site');
}

console.log('test-pedido-detalhe-dom: TODOS OS CHECKS PASSARAM');
