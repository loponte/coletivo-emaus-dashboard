/* cadastro-venda.js — cálculos puros de dinheiro e parcelas (Plano 250). */
(function (root) {
  'use strict';

  function centavos(v) {
    if (v === null || v === undefined || v === '') return 0;
    let s = String(v).trim().replace(/\s/g, '');
    if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
    else if (/^-?\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
    const n = Number(s);
    return Number.isFinite(n) ? Math.round(n * 100) : 0;
  }

  function fmtBRL(c) {
    return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format((Number(c) || 0) / 100);
  }

  function totalItem(it) {
    const qtd = Math.round((Number(it.qtd) || 0) * 1000) / 1000;
    const valorC = Math.round(Number(it.valorC) || 0);
    const desc = Math.max(0, Math.min(100, Number(it.desc) || 0));
    return Math.round(qtd * valorC * (100 - desc) / 100);
  }

  function calcTotais(itens, descontoC, outrasC) {
    let somaQtd = 0, brutoC = 0, totalItensC = 0;
    (itens || []).forEach((it) => {
      const qtd = Math.round((Number(it.qtd) || 0) * 1000) / 1000;
      somaQtd += qtd;
      brutoC += Math.round(qtd * (Number(it.valorC) || 0));
      totalItensC += totalItem(it);
    });
    return {
      nItens: (itens || []).length,
      somaQtd: Math.round(somaQtd * 1000) / 1000,
      descItensC: brutoC - totalItensC,
      totalItensC,
      totalC: Math.max(0, totalItensC - (Number(descontoC) || 0) + (Number(outrasC) || 0)),
    };
  }

  function gerarParcelas(totalC, n, dataISO) {
    n = Math.max(1, Math.min(12, Math.trunc(Number(n) || 1)));
    totalC = Math.max(0, Math.round(Number(totalC) || 0));
    const m = String(dataISO || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
    const y0 = m ? Number(m[1]) : new Date().getUTCFullYear();
    const mo0 = m ? Number(m[2]) - 1 : new Date().getUTCMonth();
    const d0 = m ? Number(m[3]) : new Date().getUTCDate();
    const base = Math.floor(totalC / n), out = [];
    for (let k = 0; k < n; k++) {
      const first = new Date(Date.UTC(y0, mo0 + k, 1));
      const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
      const dt = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth(), Math.min(d0, last)));
      out.push({ vencimento: dt.toISOString().slice(0, 10), valorC: k === n - 1 ? totalC - base * (n - 1) : base });
    }
    return out;
  }

  function montarBody(form) {
    const venda = form.venda && form.venda.itens && form.venda.itens.length ? form.venda : null;
    return {
      chave: form.chave,
      modo: form.modo,
      cliente: { ...form.cliente },
      venda: venda ? {
        vendedor_id: Number(venda.vendedor_id), data: venda.data,
        situacao_id: Number(venda.situacao_id), forma_id: Number(venda.forma_id),
        itens: venda.itens.map((it) => ({ codigo: it.codigo, descricao: it.descricao,
          quantidade: Number(it.qtd), valor: Number((it.valorC / 100).toFixed(2)), desconto_pct: Number(it.desc) || 0 })),
        desconto: Number(((venda.descontoC || 0) / 100).toFixed(2)),
        outras_despesas: Number(((venda.outrasC || 0) / 100).toFixed(2)),
        parcelas: (venda.parcelas || []).map((p) => ({ vencimento: p.vencimento, valor: Number((p.valorC / 100).toFixed(2)) })),
        observacoes: venda.observacoes || '',
      } : null,
    };
  }

  const api = { centavos, fmtBRL, totalItem, calcTotais, gerarParcelas, montarBody };
  root.CadVenda = api;
  if (typeof module !== 'undefined') module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
