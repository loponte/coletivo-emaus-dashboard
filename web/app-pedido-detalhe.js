/* app-pedido-detalhe.js — ficha COMPLETA do pedido (site e OFF) e "mudar o pedido" (Plano 275).

   Carregado logo depois de app-gestao.js nas páginas que abrem pedidos (clientes, gestão,
   vendas, produtos, tráfego). app-gestao.js `itensDoPedidoHtml(p)` desenha o espelho como
   ESTADO INICIAL dentro de <div data-ped-detalhe="numero"> e chama carregarDetalhe(p); quando
   `api/clientes.php?detalhe_pedido=` responde, o bloco vira a ficha: Itens, Valores, Pagamento,
   Entrega, Cliente, Observações, Nota fiscal, Histórico, Origem. Campo vazio não aparece;
   sem VER_RECEITA não há nenhum "R$". Falha → mantém o inicial + "detalhe ao vivo indisponível".

   Mudar o pedido:
   · site — barra "Loja Integrada" (select de situações + rastreio) que reaproveita o listener
     delegado [data-ped-acao] de app-gestao.js (ações li_situacao / li_rastreio);
   · Bling — botão "Editar pedido" (hook pedidoEditarBtnHtml na barra do Bling) abre modal
     (z-[60], Esc, foco preso — padrão do Plano 274 em app-cadastro.js abrirCliente()) e envia
     action:'editar'.
   Plano 278: o pedido do SITE ganha o MESMO sistema do OFF — a barra do Bling (NF, situação,
   estorno, editar) age sobre a CÓPIA dele no Bling (`d.bling`, que a Loja Integrada empurrou).
   A barra nasce travada em app-gestao.js e pedBarraBlingAjustar() a solta quando a ficha chega;
   sem cópia ela vira "Este pedido ainda não chegou ao Bling.".
   Depende dos globais de app-shared.js/app-gestao.js: esc, brl, nf, dmy, $, VER_RECEITA,
   PODE_ACOES_BLING, itensDoPedidoHtml. Todo texto vindo da API passa por esc(). */

const PED_DET = new Map();        // numero -> detalhe normalizado | 'erro'
const PED_DET_PEND = new Set();   // números com fetch em andamento
const PED_LINHA = new Map();      // numero -> linha do espelho (p) para redesenhar
let PED_REF = null;               // {situacoes, vendedores, li_situacoes} de api/pedido_acoes.php?ref=1
let PED_REF_PROM = null;

function pedRef() {
  if (PED_REF_PROM) return PED_REF_PROM;
  const vazio = { situacoes: [], vendedores: [], li_situacoes: [] };
  if (typeof fetch !== 'function') return Promise.resolve(vazio);
  PED_REF_PROM = fetch('api/pedido_acoes.php?ref=1', { cache: 'no-store' }).then((r) => r.json())
    .then((j) => { PED_REF = (j && j.ok) ? j : vazio; return PED_REF; })
    .catch(() => { PED_REF = vazio; return PED_REF; })
    .then((ref) => {   // selects já desenhados antes da resposta ganham as opções
      document.querySelectorAll('select[data-ped-li-sit]').forEach((sel) => { const v = sel.value; sel.innerHTML = pedOpcoesLi(); sel.value = v; });
      return ref;
    });
  return PED_REF_PROM;
}
function pedOpcoesLi() {
  const lista = (PED_REF && PED_REF.li_situacoes) || [];
  return '<option value="">Situação…</option>' + lista.map((s) => `<option value="${esc(s.codigo)}">${esc(s.nome)}</option>`).join('');
}

/* ---------- helpers de render ---------- */
const pedVal = (v) => v != null && v !== '' && !(Array.isArray(v) && !v.length);
const pedDin = (v) => (VER_RECEITA && v != null && v !== '') ? brl(Number(v)) : '';
// `v` já vem em HTML (quem chama escapa); linha some quando vazio.
const pedPar = (k, v) => pedVal(v) ? `<div class="flex gap-2 text-xs py-0.5"><span class="text-slate-500 w-28 shrink-0">${esc(k)}</span><span class="text-slate-200 break-words min-w-0">${v}</span></div>` : '';
const pedSec = (titulo, corpo) => String(corpo || '').trim()
  ? `<div class="mt-3 first:mt-0" data-ped-sec="${esc(titulo)}"><p class="text-[10px] uppercase tracking-wide text-slate-500 mb-1">${esc(titulo)}</p>${corpo}</div>` : '';
const pedDataHora = (iso) => {
  if (!iso) return '';
  const m = String(iso).match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?/);
  return m ? `${m[3]}/${m[2]}/${m[1]}${m[4] ? ' ' + m[4] + ':' + m[5] : ''}` : esc(iso);
};
const pedTel = (t) => {
  const d = String(t || '').replace(/\D/g, '');
  if (!d) return '';
  const n = d.startsWith('55') && d.length >= 12 ? d : '55' + d;
  return `<a class="text-brand-cyan hover:underline" href="https://wa.me/${n}" target="_blank" rel="noopener">${esc(t)}</a>`;
};
const pedLink = (texto, href) => href ? `<a class="text-brand-cyan hover:underline" href="${esc(href)}" target="_blank" rel="noopener">${esc(texto)}</a>` : esc(texto);

function pedItensHtml(d) {
  const itens = d.itens || [];
  if (!itens.length) return '<p class="text-xs text-slate-500">Sem itens registrados.</p>';
  return itens.map((i) => {
    const preco = (VER_RECEITA && i.unitario != null)
      ? `<span class="text-[11px] text-slate-400 tnum shrink-0 text-right">${brl(Number(i.unitario))}${i.desconto_pct ? ` −${esc(i.desconto_pct)}%` : ''}${i.subtotal != null ? `<span class="block text-slate-200">${brl(Number(i.subtotal))}</span>` : ''}</span>`
      : '';
    return `<div class="flex items-start gap-2 py-1 border-b border-line/40 last:border-0">
      <span class="text-slate-400 tnum w-10 shrink-0">${nf(i.qtd)}×</span>
      <span class="flex-1 min-w-0"><span class="text-slate-200 break-words">${esc(i.nome || i.sku || '—')}</span>${i.variacao ? ` <span class="text-[11px] text-slate-500">${esc(i.variacao)}</span>` : ''}${i.sku ? `<span class="block text-[11px] text-slate-500">${esc(i.sku)}</span>` : ''}</span>
      ${preco}</div>`;
  }).join('');
}
function pedValoresHtml(d) {
  if (!VER_RECEITA) return '';
  const v = d.valores || {};
  const desc = v.desconto != null && Number(v.desconto) !== 0
    ? (v.desconto_unidade === 'PERCENTUAL' ? `${esc(v.desconto)}%` : brl(Number(v.desconto))) : '';
  return pedPar('Subtotal', pedDin(v.subtotal)) + pedPar('Frete', pedDin(v.frete)) + pedPar('Desconto', desc)
    + pedPar('Outras despesas', v.outras != null && Number(v.outras) !== 0 ? brl(Number(v.outras)) : '')
    + pedPar('TOTAL', v.total != null ? `<strong class="text-white">${brl(Number(v.total))}</strong>` : '');
}
function pedPagamentoHtml(d) {
  const pg = d.pagamento || {};
  const flags = [pg.pix ? 'Pix' : '', pg.boleto ? 'Boleto' : ''].filter(Boolean).join(' · ');
  const parcelas = (pg.parcelas || []).map((pc) => [dmy(pc.vencimento), pedDin(pc.valor), esc(pc.forma || '')].filter((x) => x && x !== '—').join(' · '))
    .filter(Boolean).map((l) => `<div>${l}</div>`).join('');
  return pedPar('Forma', esc(pg.forma)) + pedPar('Tipo', esc(pg.tipo)) + pedPar('Parcelamento', pg.parcelamento ? `${esc(pg.parcelamento)}×` : '')
    + pedPar('Meio', flags) + pedPar('Parcelas', parcelas);
}
function pedEntregaHtml(d) {
  const e = d.envio || {}, en = d.entrega || {};
  const linha1 = [en.endereco, en.numero].filter(Boolean).join(', ') + (en.complemento ? ` – ${en.complemento}` : '');
  const cid = [en.cidade, en.uf].filter(Boolean).join('/');
  const endereco = [linha1, en.bairro, cid, en.cep ? `CEP ${en.cep}` : ''].filter((x) => x && x.trim()).map(esc).join(' · ');
  return pedPar('Forma', esc(e.forma)) + pedPar('Prazo', e.prazo != null ? `${esc(e.prazo)} dia${Number(e.prazo) === 1 ? '' : 's'}` : '')
    + pedPar('Valor', pedDin(e.valor)) + pedPar('Rastreio', e.rastreio ? pedLink(e.rastreio, e.link) : '')
    + pedPar('Destinatário', esc(en.nome)) + pedPar('Endereço', endereco) + pedPar('Referência', esc(en.referencia));
}
function pedClienteHtml(d) {
  const c = d.cliente || {};
  return pedPar('Nome', esc(c.nome)) + pedPar('E-mail', c.email ? `<a class="text-brand-cyan hover:underline" href="mailto:${esc(c.email)}">${esc(c.email)}</a>` : '')
    + pedPar('Telefone', pedTel(c.telefone)) + pedPar('Documento', esc(c.documento_mascarado));
}
function pedOrigemHtml(d) {
  const cup = d.cupom && (d.cupom.codigo || d.cupom.descricao)
    ? [d.cupom.codigo, d.cupom.descricao, d.cupom.valor != null && VER_RECEITA ? (d.cupom.tipo === 'porcentagem' ? `${d.cupom.valor}%` : brl(Number(d.cupom.valor))) : ''].filter(Boolean).map(esc).join(' · ') : '';
  // Plano 278 — pedido do site: a cópia dele no Bling (é lá que sai a nota e baixa o estoque).
  const cop = d.canal === 'site' && d.bling && d.bling.id
    ? [esc(d.bling.numero || ''), esc(d.bling.situacao || '')].filter(Boolean).join(' · ') : '';
  return pedPar('Canal', d.canal === 'bling' ? 'Bling (venda OFF)' : 'Site (Loja Integrada)') + pedPar('Loja', d.loja != null ? esc(d.loja) : '')
    + pedPar('No Bling', cop)
    + pedPar('Vendedor', esc(d.vendedor)) + pedPar('Campanha (UTM)', esc(d.utm)) + pedPar('Cupom', cup)
    + pedPar('Nº na loja', esc(d.numero_loja)) + pedPar('Id externo', esc(d.id_externo));
}
function pedPedidoHtml(d) {
  const s = d.situacao || {}, dt = d.datas || {};
  return pedPar('Situação', s.nome ? `${esc(s.nome)}${s.cancelado ? ' <span class="text-brand-red">(cancelado)</span>' : ''}` : '')
    + pedPar('Criado em', pedDataHora(dt.criacao)) + pedPar('Modificado em', pedDataHora(dt.modificacao))
    + pedPar('Saída', dmy(dt.saida) !== '—' ? dmy(dt.saida) : '') + pedPar('Previsto para', dmy(dt.prevista) !== '—' ? dmy(dt.prevista) : '');
}
function pedHistoricoHtml(d) {
  return (d.historico || []).map((h) => `<div class="text-xs text-slate-300 py-0.5"><span class="text-slate-500 tnum">${pedDataHora(h.quando)}</span> · ${esc(h.nome)}${h.por ? ` <span class="text-slate-500">· ${esc(h.por)}</span>` : ''}</div>`).join('');
}

/* Barra "Loja Integrada" do pedido do site — mesmos atributos da barra do Bling para o
   listener delegado de app-gestao.js: [data-ped-acoes], [data-ped-acao], [data-ped-msg]. */
function pedBarraLiHtml(d) {
  if (!PODE_ACOES_BLING || d.canal !== 'site') return '';
  if (typeof fetch === 'function' && !PED_REF) pedRef();
  const num = esc(d.numero), envioId = d.envio && d.envio.envio_id ? d.envio.envio_id : '';
  const btn = (acao, rot) => `<button type="button" data-ped-acao="${acao}" data-num="${num}" class="px-2.5 py-1 rounded-lg bg-ink-700/60 text-slate-200 border border-line hover:border-brand-cyan text-xs">${rot}</button>`;
  return `<div class="flex flex-wrap items-center gap-2 mt-3 pt-2 border-t border-line/40" data-ped-acoes="${num}" data-envio-id="${esc(envioId)}">
    <span class="text-[10px] uppercase tracking-wide text-slate-500 mr-1">Loja Integrada</span>
    <select data-ped-li-sit="${num}" class="px-2 py-1 rounded-lg bg-ink-800 text-slate-200 border border-line text-xs">${pedOpcoesLi()}</select>
    ${btn('li_situacao', 'Mudar situação')}
    ${envioId ? `<input data-ped-li-rastreio="${num}" value="${esc((d.envio || {}).rastreio || '')}" placeholder="Rastreio" maxlength="60" class="px-2 py-1 rounded-lg bg-ink-800 text-slate-200 border border-line text-xs w-40">${btn('li_rastreio', 'Salvar rastreio')}` : ''}
    <span class="text-xs text-slate-400" data-ped-msg="${num}" role="status"></span>
  </div>`;
}

function pedFichaHtml(d) {
  return `<div class="grid gap-x-6 md:grid-cols-2">
    <div>${pedSec('Itens', pedItensHtml(d))}${pedSec('Valores', pedValoresHtml(d))}${pedSec('Pagamento', pedPagamentoHtml(d))}${pedSec('Nota fiscal', pedPar('Nota', d.nota ? esc(d.nota.numero || d.nota.id) : ''))}</div>
    <div>${pedSec('Pedido', pedPedidoHtml(d))}${pedSec('Entrega', pedEntregaHtml(d))}${pedSec('Cliente', pedClienteHtml(d))}
      ${pedSec('Observações', pedPar('Do cliente', esc(d.observacoes)) + pedPar('Internas', esc(d.observacoes_internas)))}
      ${pedSec('Histórico', pedHistoricoHtml(d))}${pedSec('Origem', pedOrigemHtml(d))}</div>
  </div>${pedBarraLiHtml(d)}`;
}

/* ---------- API pública (usada por app-gestao.js) ---------- */
function pedidoDetalheHtml(p, inicial) {
  const num = String(p.numero), d = PED_DET.get(num);
  if (d && d !== 'erro') return pedFichaHtml(d);
  const aviso = d === 'erro'
    ? '<p class="text-[11px] text-slate-500 mt-2">Detalhe ao vivo indisponível — mostrando o que o painel guarda.</p>'
    : '<p class="text-[11px] text-slate-500 mt-2">Carregando detalhe ao vivo…</p>';
  return (inicial || '') + aviso;
}
function carregarDetalhe(p) {
  const num = String(p.numero);
  PED_LINHA.set(num, p);
  if (PED_DET.has(num) || PED_DET_PEND.has(num) || typeof fetch !== 'function') {
    /* Plano 278 — reabrir uma linha cuja ficha JÁ está em cache não passa por pedRedesenhar():
       a barra do Bling nasceria travada em app-gestao.js e ficaria assim para sempre. O ajuste
       roda no próximo tick, quando quem chamou itensDoPedidoHtml() já pôs o HTML no DOM. */
    if (PED_DET.has(num) && typeof setTimeout === 'function') setTimeout(() => pedBarraBlingAjustar(num), 0);
    return;
  }
  PED_DET_PEND.add(num);
  fetch(`api/clientes.php?detalhe_pedido=${encodeURIComponent(num)}`, { cache: 'no-store' })
    .then((r) => { if (r.status === 401) { location.href = 'login.php'; return null; } return r.json(); })
    .then((j) => { PED_DET.set(num, (j && j.ok && j.detalhe) ? j.detalhe : 'erro'); })
    .catch(() => { PED_DET.set(num, 'erro'); })
    .finally(() => { PED_DET_PEND.delete(num); pedRedesenhar(num); });
}
function pedidoDetalheInvalidar(numero) { PED_DET.delete(String(numero)); }
function pedidoDetalheTentarNovamente(numero) {
  const num = String(numero);
  if (PED_DET.get(num) === 'erro' && !PED_DET_PEND.has(num)) PED_DET.delete(num);
}
function pedRedesenhar(num) {
  const p = PED_LINHA.get(num);
  if (!p || typeof itensDoPedidoHtml !== 'function') return;
  document.querySelectorAll(`[data-ped-detalhe="${CSS.escape(num)}"]`).forEach((el) => { el.outerHTML = itensDoPedidoHtml(p); });
  pedBarraBlingAjustar(num);   // Plano 278 — o redesenho é quem reconstrói a barra travada
  if (window.lucide) lucide.createIcons();
}
/* Plano 278 — a barra do Bling de um pedido do SITE nasce travada em app-gestao.js
   (acoesBlingHtml não sabe se a cópia existe). Só a ficha ao vivo sabe: com `d.bling.id` os
   controles abrem; sem ela a barra inteira vira uma linha de aviso. Roda depois de cada
   redesenho — é ele que reconstrói o HTML travado. */
function pedBarraBlingAjustar(num) {
  const d = PED_DET.get(num);
  if (!d || d === 'erro' || d.canal !== 'site') return;
  document.querySelectorAll(`[data-ped-detalhe="${CSS.escape(num)}"] [data-ped-bling-espera]`).forEach((barra) => {
    if (d.bling && d.bling.id) {
      barra.removeAttribute('data-ped-bling-espera');
      barra.querySelectorAll('button[data-ped-acao],select[data-ped-sit]').forEach((el) => { el.disabled = false; el.removeAttribute('title'); });
    } else {
      barra.outerHTML = '<div class="mt-3 pt-2 border-t border-line/40"><span class="text-[11px] text-slate-500">Este pedido ainda não chegou ao Bling.</span></div>';
    }
  });
}
/* Plano 278 — vale para os DOIS canais. No OFF o que se edita é o próprio pedido do Bling;
   no site é a CÓPIA dele no Bling (`d.bling`), que só existe depois que a
   Loja Integrada empurrou — sem cópia o botão fica travado dizendo isso. */
function pedidoEditarBtnHtml(p) {
  if (!PODE_ACOES_BLING) return '';
  const num = String(p.numero), d = PED_DET.get(num);
  const pronto = d && d !== 'erro';
  const site = pronto ? d.canal === 'site' : p.origem !== 'bling';
  const copia = (pronto && site) ? (d.bling && d.bling.id ? d.bling : null) : null;
  const situacao = pronto ? (site ? copia?.situacao : d.situacao?.nome) : '';
  const cancelado = pronto && (site ? /cancelad/i.test(situacao || '') : !!d.situacao?.cancelado);
  const trava = d === 'erro' ? 'disabled title="Detalhe ao vivo indisponível — tente reabrir."'
    : !pronto ? 'disabled title="Aguardando a ficha ao vivo do Bling."'
    : (site && !copia) ? 'disabled title="Este pedido ainda não chegou ao Bling."'
    : cancelado ? 'disabled title="Pedido cancelado não pode ser editado."' : '';
  return `<button type="button" data-ped-editar="${esc(num)}" ${trava} class="px-2.5 py-1 rounded-lg bg-ink-700/60 text-slate-200 border border-line hover:border-brand-cyan text-xs disabled:opacity-50">Editar pedido</button>`;
}

/* ---------- modal "Editar pedido" (Bling) ---------- */
let pedModalRetorno = null, pedModalSalvando = false, pedItemSeq = 0, pedBuscaSeq = 0, pedBuscaTimer = null;
const pedItemMeta = new Map();
const pedInp = (id, value, attrs = '') => `<input id="${id}" class="inp" value="${esc(value)}" ${attrs}>`;
function pedItemLinha(i, k, soLeitura) {
  const bloqueio = soLeitura ? 'disabled' : '';
  return `<tr class="border-t border-line/40" data-ped-item="${k}">
    <td data-label="Código" class="py-1 pr-2 text-xs text-slate-400 tnum">${esc(i.codigo || '')}</td>
    <td data-label="Produto" class="py-1 pr-2 text-xs text-slate-200 break-words">${esc(i.descricao || '')}</td>
    <td data-label="Qtd" class="py-1 pr-2">${pedInp(`ped-it-qtd-${k}`, i.quantidade ?? 1, `type="number" min="0.001" max="999" step="0.001" inputmode="decimal" aria-label="Quantidade" ${bloqueio}`)}</td>
    <td data-label="Valor" class="py-1 pr-2">${pedInp(`ped-it-valor-${k}`, i.valor ?? '', `inputmode="decimal" aria-label="Valor unitário" ${bloqueio}`)}</td>
    <td data-label="Desc. %" class="py-1 pr-2">${pedInp(`ped-it-desc-${k}`, i.desconto_pct ?? 0, `type="number" min="0" max="100" step="0.01" inputmode="decimal" aria-label="Desconto %" ${bloqueio}`)}</td>
    <td class="py-1"><button type="button" data-ped-remover="${k}" class="glass rounded-lg px-2 min-h-11 text-xs disabled:opacity-50 disabled:cursor-not-allowed" aria-label="Remover ${esc(i.descricao || 'produto')}" ${bloqueio}>Remover</button></td></tr>`;
}
function pedItensDoFormulario() {
  return [...document.querySelectorAll('#ped-modal [data-ped-item]')].map((row) => {
    const k = Number(row.dataset.pedItem), meta = pedItemMeta.get(k);
    return { codigo: meta.codigo, descricao: meta.descricao, produto_id: meta.produto_id,
      quantidade: Number($(`ped-it-qtd-${k}`).value), valor: $(`ped-it-valor-${k}`).value.trim(),
      desconto_pct: Number($(`ped-it-desc-${k}`).value || 0) };
  });
}
async function pedBuscarProdutos(q) {
  const seq = ++pedBuscaSeq, area = $('ped-prod-resultados');
  if (!area || q.trim().length < 2) { if (area) area.innerHTML = ''; return; }
  area.innerHTML = '<p class="text-xs text-slate-400">Buscando…</p>';
  try {
    const r = await fetch(`api/cadastro.php?produtos=${encodeURIComponent(q.trim())}`, { cache: 'no-store' });
    if (r.status === 401) { location.href = 'login.php'; return; }
    const j = await r.json(); if (!r.ok || !j.ok) throw new Error(j.message || 'Busca indisponível.');
    if (seq !== pedBuscaSeq || !$('ped-prod-resultados')) return;
    if (j.fonte !== 'bling') { area.textContent = 'Produtos do Bling indisponíveis neste momento.'; return; }
    const produtos = (j.produtos || []).filter((p) => Number(p.id) > 0);
    area.innerHTML = produtos.length ? produtos.map((p, n) => `<button type="button" data-ped-prod="${n}" class="block w-full min-h-11 text-left px-3 py-2 border-b border-line text-xs hover:bg-brand-blue/10">${esc(p.nome)} · ${esc(p.sku)} · ${p.preco == null ? 'sem preço' : brl(Number(p.preco))}</button>`).join('')
      : '<p class="text-xs text-slate-400">Nenhum produto encontrado.</p>';
    area.querySelectorAll('[data-ped-prod]').forEach((b) => { b.onclick = () => {
      const p = produtos[Number(b.dataset.pedProd)], k = pedItemSeq++;
      if (document.querySelectorAll('#ped-modal [data-ped-item]').length >= 50) { $('ped-modal-erro').textContent = 'O pedido aceita no máximo 50 itens.'; return; }
      const item = { codigo: p.sku || '', descricao: p.nome || '', produto_id: Number(p.id), quantidade: 1,
        valor: p.preco == null ? '' : Number(p.preco).toFixed(2), desconto_pct: 0 };
      pedItemMeta.set(k, item); $('ped-itens-corpo').insertAdjacentHTML('beforeend', pedItemLinha(item, k, false));
      $('ped-prod-busca').value = ''; area.innerHTML = ''; $(`ped-it-qtd-${k}`).focus();
    }; });
  } catch (err) { if (seq === pedBuscaSeq && area) area.textContent = err.message || 'Busca indisponível.'; }
}
function abrirEdicaoPedido(num) {
  const d = PED_DET.get(num);
  if (!d || d === 'erro') return;
  /* Plano 278 — no pedido do SITE quem é editada é a CÓPIA no Bling: sem cópia não há o que
     abrir. Os valores iniciais vêm de `d` (a ficha do site já
     tem itens, valores e observações no mesmo shape); só o vendedor mora na cópia. */
  const site = d.canal === 'site', copia = site && d.bling && d.bling.id ? d.bling : null;
  const situacao = site ? (copia?.situacao || '') : (d.situacao?.nome || '');
  if (site ? (!copia || /cancelad/i.test(situacao)) : d.situacao?.cancelado) return;
  const temNota = !!(site ? copia.nota : d.nota);
  // Plano 292 (T6): "Atendido" NÃO trava mais os itens — só nota emitida e Entregue
  // (mesma regra de bling_pedido_atualizar, inc/bling_client.php, que também tem de mudar
  // JUNTO: soLeitura aqui e a trava lá são as duas metades da mesma decisão).
  const entregue = /entregu/i.test(situacao);
  const itensSoLeitura = temNota || entregue;
  const travaNota = temNota ? 'disabled' : '';
  const rotuloTravaNota = temNota ? ' <span class="text-[10px]">(travado pela nota)</span>' : '';
  fecharEdicaoPedido();
  pedModalRetorno = document.activeElement;
  const vendAtual = site ? copia.vendedor_id : d.vendedor_id;
  /* Plano 293 (passada visual do T6): a trava era texto comum — a de nota se lia como mais um
     rótulo e a de Entregue ficava DEPOIS da tabela de itens, fora da tela no celular, enquanto
     Qtd/Valor já apareciam apagados sem motivo à vista. As duas viram o mesmo aviso, no topo. */
  const travaAviso = (txt) => `<p class="flex items-start gap-2 rounded-xl border border-brand-amber/30 bg-brand-amber/10 px-3 py-2 text-xs text-slate-200" role="note"><svg class="w-4 h-4 shrink-0 mt-px text-brand-amber" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect width="18" height="11" x="3" y="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg><span>${txt}</span></p>`;
  const aviso = site ? `<p class="text-[11px] text-slate-400">Edita este pedido no Bling, que é o dono de clientes e pedidos (nota fiscal, estoque, vendedor); a integração replica para a Loja Integrada.</p>` : '';
  const vend = ((PED_REF && PED_REF.vendedores) || []).map((v) => `<option value="${esc(v.id)}" ${Number(v.id) === Number(vendAtual) ? 'selected' : ''}>${esc(v.nome)}</option>`).join('');
  pedItemMeta.clear(); pedItemSeq = 0;
  const itens = (d.itens || []).map((i) => {
    const k = pedItemSeq++, item = { codigo: i.sku || '', descricao: i.nome || '', produto_id: i.produto_id || 0,
      quantidade: i.qtd ?? 1, valor: i.unitario != null ? Number(i.unitario).toFixed(2) : '', desconto_pct: i.desconto_pct ?? 0 };
    pedItemMeta.set(k, item); return pedItemLinha(item, k, itensSoLeitura);
  }).join('');
  const envio = site ? copia : (d.envio || {}), temVolume = !!envio.tem_volume;
  const v = d.valores || {}, dt = d.datas || {};
  const box = document.createElement('div');
  box.id = 'ped-modal'; box.className = 'fixed inset-0 z-[60] grid place-items-center px-4 py-6';
  box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true'); box.setAttribute('aria-label', `Editar pedido ${num}`);
  box.innerHTML = `<div id="ped-modal-bg" class="absolute inset-0 bg-black/55 backdrop-blur-sm"></div>
    <form id="ped-modal-form" novalidate class="relative lg-strong rounded-2xl w-full max-w-3xl max-h-[calc(100dvh-3rem)] overflow-y-auto p-4 space-y-3">
      <div class="flex items-center justify-between gap-3"><h3 class="text-base font-semibold text-white">Editar pedido ${esc(num)} no Bling</h3>
        <button type="button" id="ped-modal-fechar" class="glass rounded-xl min-h-11 px-4" aria-label="Fechar edição do pedido">Fechar</button></div>
      ${aviso}
      ${temNota ? travaAviso('Pedido com nota fiscal emitida: só rastreio e observações podem mudar aqui.')
        : entregue ? travaAviso('Pedido entregue: os itens não podem mais mudar.') : ''}
      <div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <label class="text-xs text-slate-400">Data${rotuloTravaNota}<br>${pedInp('ped-data', (dt.criacao || '').slice(0, 10), `type="date" ${travaNota}`)}</label>
        <label class="text-xs text-slate-400">Data prevista${rotuloTravaNota}<br>${pedInp('ped-prevista', (dt.prevista || '').slice(0, 10), `type="date" ${travaNota}`)}</label>
        <label class="text-xs text-slate-400">Vendedor${rotuloTravaNota}<br><select id="ped-vendedor" class="inp" ${travaNota}><option value="">—</option>${vend}</select></label>
        <label class="text-xs text-slate-400">Desconto (R$)${rotuloTravaNota}<br>${pedInp('ped-desconto', v.desconto != null && v.desconto_unidade !== 'PERCENTUAL' ? Number(v.desconto).toFixed(2) : '0.00', `inputmode="decimal" ${travaNota}`)}</label>
        <label class="text-xs text-slate-400">Outras despesas (R$)${rotuloTravaNota}<br>${pedInp('ped-outras', v.outras != null ? Number(v.outras).toFixed(2) : '0.00', `inputmode="decimal" ${travaNota}`)}</label>
      </div>
      <label class="block text-xs text-slate-400">Observações<br><textarea id="ped-obs" class="inp" rows="2" maxlength="2000">${esc(d.observacoes || '')}</textarea></label>
      <label class="block text-xs text-slate-400">Observações internas<br><textarea id="ped-obs-int" class="inp" rows="2" maxlength="2000">${esc(d.observacoes_internas || '')}</textarea></label>
      <label class="block text-xs text-slate-400">Código de rastreio${temVolume ? '' : ' <span class="text-[10px]">(sem volume no Bling)</span>'}<br>${pedInp('ped-rastreio', envio.rastreio || '', `maxlength="60" ${temVolume ? '' : 'disabled'}`)}</label>
      ${temVolume ? '' : '<p class="text-xs text-slate-400">Este pedido não tem volume de transporte no Bling — cadastre a logística lá.</p>'}
      <div class="overflow-x-auto"><table id="ped-itens-tabela" class="w-full text-sm"><thead><tr class="text-left text-[11px] uppercase tracking-wide text-slate-500">
        <th class="pb-1 pr-2 font-medium">Código</th><th class="pb-1 pr-2 font-medium">Produto</th><th class="pb-1 pr-2 font-medium">Qtd</th><th class="pb-1 pr-2 font-medium">Valor</th><th class="pb-1 font-medium">Desc. %</th><th></th></tr></thead>
        <tbody id="ped-itens-corpo">${itens}</tbody></table></div>
      ${itensSoLeitura ? ''
        : '<div><button type="button" id="ped-add-prod" class="glass rounded-xl min-h-11 px-4 text-xs">+ Adicionar produto</button><div id="ped-prod-area" hidden><label class="block text-xs text-slate-400">Buscar produto<br><input id="ped-prod-busca" class="inp" placeholder="Nome ou código" autocomplete="off"></label><div id="ped-prod-resultados" class="max-h-48 overflow-y-auto"></div></div></div>'}
      <p id="ped-modal-erro" class="text-sm text-brand-red" role="alert"></p>
      <button id="ped-modal-salvar" class="bg-brand-blue text-white min-h-11 rounded-xl px-5 disabled:opacity-50">Salvar no Bling</button>
    </form>`;
  document.body.appendChild(box);
  box.addEventListener('click', (e) => e.stopPropagation());   // o modal nasce fora da tabela, mas nenhum clique pode chegar às linhas
  $('ped-modal-fechar').onclick = fecharEdicaoPedido; $('ped-modal-bg').onclick = fecharEdicaoPedido;
  box.addEventListener('click', (e) => { const b = e.target.closest('[data-ped-remover]'); if (!b) return;
    if (box.querySelectorAll('[data-ped-item]').length <= 1) { $('ped-modal-erro').textContent = 'O pedido precisa ter pelo menos um item.'; return; }
    b.closest('[data-ped-item]').remove();
  });
  const busca = $('ped-prod-busca');
  const add = $('ped-add-prod'); if (add) add.onclick = () => { $('ped-prod-area').hidden = false; busca.focus(); };
  if (busca) busca.oninput = () => { clearTimeout(pedBuscaTimer); pedBuscaTimer = setTimeout(() => pedBuscarProdutos(busca.value), 250); };
  $('ped-modal-form').onsubmit = (e) => salvarEdicaoPedido(e, num, d, pedLerFormulario(d));   // valores iniciais: só o que MUDAR é enviado
  box.onkeydown = (e) => {
    if (e.key === 'Escape') { e.preventDefault(); fecharEdicaoPedido(); }
    if (e.key === 'Tab') {
      const els = [...box.querySelectorAll('button:not(:disabled),input,select,textarea,a[href]')];
      const first = els[0], last = els.at(-1);
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  };
  $(temNota ? 'ped-obs' : 'ped-data').focus();
}
function fecharEdicaoPedido() {
  if (pedModalSalvando) return;
  const box = $('ped-modal'); if (!box) return;
  box.remove();
  clearTimeout(pedBuscaTimer); ++pedBuscaSeq;
  if (pedModalRetorno && pedModalRetorno.focus) pedModalRetorno.focus();
}
/* Lê o formulário no shape do body da ação `editar`. Chamado ao abrir (valores iniciais) e ao
   salvar: só as chaves que MUDARAM vão ao servidor — um desconto em % do Bling aparece como
   0,00 no campo (só editamos em R$) e, se fosse enviado sem mudança, apagaria o desconto. */
function pedLerFormulario(d) {
  const itens = pedItensDoFormulario();
  return { data: $('ped-data').value, dataPrevista: $('ped-prevista').value, vendedor_id: $('ped-vendedor').value ? Number($('ped-vendedor').value) : '',
    desconto: $('ped-desconto').value.trim(), outras_despesas: $('ped-outras').value.trim(),
    observacoes: $('ped-obs').value, observacoes_internas: $('ped-obs-int').value,
    rastreamento: $('ped-rastreio').disabled ? null : $('ped-rastreio').value.trim(), itens };
}
async function salvarEdicaoPedido(e, num, d, inicial) {
  e.preventDefault();
  if (pedModalSalvando) return;
  const erro = $('ped-modal-erro'); erro.textContent = '';
  const agora = pedLerFormulario(d), body = { action: 'editar', numero: num, csrf: window.__CSRF };
  for (const k of Object.keys(agora)) {
    if (JSON.stringify(agora[k]) !== JSON.stringify(inicial[k])) body[k] = agora[k];
  }
  if (body.rastreamento === null) delete body.rastreamento;
  if (body.vendedor_id === '') delete body.vendedor_id;
  if (Object.keys(body).length === 3) { erro.textContent = 'Nada foi alterado.'; return; }
  pedModalSalvando = true; $('ped-modal-salvar').disabled = true;
  try {
    const r = await fetch('api/pedido_acoes.php', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    if (r.status === 401) { location.href = 'login.php'; return; }
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.ok) throw new Error(j.message || 'O Bling recusou a edição.');
    pedModalSalvando = false; fecharEdicaoPedido();
    if (j.pedido && typeof CLI_PEDIDOS_CACHE !== 'undefined') {
      for (const lista of CLI_PEDIDOS_CACHE.values()) for (const p of lista) if (String(p.numero) === String(j.pedido.numero)) { p.situacao = j.pedido.situacao; p.cancelado = j.pedido.cancelado; }
    }
    pedidoDetalheInvalidar(num); pedRedesenhar(num);   // a ficha recarrega do Bling já editado
  } catch (err) {
    erro.textContent = err.message || 'Falha de conexão. Tente novamente.';
  } finally {
    pedModalSalvando = false; const b = $('ped-modal-salvar'); if (b) b.disabled = false;
  }
}

/* Clique no "Editar pedido": listener PRÓPRIO (não é o [data-ped-acao] de app-gestao.js —
   aquele confirma e envia; este abre o modal). Carrega ?ref=1 antes para o select de vendedor. */
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-ped-editar]');
  if (!b || b.disabled) return;
  e.stopPropagation();
  const num = b.dataset.pedEditar;
  pedRef().then(() => abrirEdicaoPedido(num));
});

window.pedidoDetalheHtml = pedidoDetalheHtml;
window.carregarDetalhe = carregarDetalhe;
window.pedidoDetalheInvalidar = pedidoDetalheInvalidar;
window.pedidoDetalheTentarNovamente = pedidoDetalheTentarNovamente;
window.pedidoEditarBtnHtml = pedidoEditarBtnHtml;
window.__PED_DET = PED_DET;   // só para deploy/test-pedido-detalhe-dom.mjs semear a ficha sem rede
