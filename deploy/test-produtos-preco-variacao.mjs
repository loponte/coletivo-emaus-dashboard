/* Plano 300 (FrontEnd) — preço por variação na ficha e no resumo da busca.
   Carrega do web/app-gestao.js REAL (node:vm, sem jsdom) os blocos "=== Plano 300: preço
   por variação ===" e "=== Plano 300: preço no resumo ===", mais estoqueCelulaHtml e
   varTableRO, e confere:
     - célula da ficha: cheio; promoção em destaque com o cheio riscado; "balcão R$ X" só
       quando o balcão AO VIVO difere do cheio em 1 centavo ou mais (fração de centavo não);
       só no Bling mostra o balcão rotulado; falha -> "—"; coluna só existe quando pedida;
     - resumo: um valor quando os tamanhos batem, FAIXA quando diferem, "promoção" marcada,
       carga em lote (≤ 100 códigos por chamada, uma chamada por página);
     - texto do topo condicionado a window.__EDICAO_PRODUTO (desde o Plano 304 ele mora em
       web/app-produtos-lista.js, a tabela nova — o teste lê de lá).
   Cada mutante é texto FIXO aplicado ao código atual e tem de reprovar. */
import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const src = fs.readFileSync(new URL('../web/app-gestao.js', import.meta.url), 'utf8');
const lista = fs.readFileSync(new URL('../web/app-produtos-lista.js', import.meta.url), 'utf8');
const bloco = (fonte, ini, fim) => { const i = fonte.indexOf(ini), f = fonte.indexOf(fim); assert.ok(i >= 0 && f > i, `bloco sumiu: ${ini}`); return fonte.slice(i, f); };
const func = (fonte, re) => { const m = fonte.match(re); assert.ok(m, `função sumiu: ${re}`); return m[0]; };
const HELPERS = "const esc = (s) => String(s == null ? '' : s).replace(/[&<>\"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '\"': '&quot;', \"'\": '&#39;' }[c]));\n"
  + "const brl = (n) => 'R$ ' + Number(n).toFixed(2).replace('.', ',');\nconst nf = (n) => String(n);\n"
  + "const C = { slate: 's', green: 'g', red: 'r' }; const gesTag = (t) => '<span class=\"tag\">' + t + '</span>';\n"
  + "const sizeLabel = (o) => String(o.sku || '').split('-').pop();\n"
  + "let PROD_VISTA = null; globalThis.__vista = (v) => { PROD_VISTA = v; };\n";

function carregar(fonte) {
  const chamadas = [];
  const slots = new Map();
  const ctx = {
    console, window: {},
    lojaProxy: async (path) => { chamadas.push('loja:' + path); return { data: { cheio: '178.00', promocional: path.endsWith('/2') ? '148.00' : null } }; },
    fetch: async (url) => { chamadas.push(url); if (ctx.__aoBuscar) ctx.__aoBuscar();
      if (url.includes('ao_vivo')) return { ok: true, json: async () => ({ ok: true, precos: { 'X-P': 178, 'X-M': 170, 'X-G': null } }) };
      const cods = decodeURIComponent(new URL(url, 'http://x/').searchParams.get('codigos')).split(',');
      return { ok: true, json: async () => ({ ok: true, precos: Object.fromEntries(cods.map((c) => [c, { site_cheio: 100, site_promocional: null, site_atualizado_em: '2026-09-24T12:00:00Z' }])) }) }; },
    document: { querySelector: (sel) => { const m = /data-preco-resumo="(\d+)"/.exec(sel); if (!m) return null; if (!slots.has(m[1])) slots.set(m[1], { innerHTML: '' }); return slots.get(m[1]); } },
    $: (id) => (id === 'prod-preco-frescor' ? frescor : null),
  };
  const frescor = { textContent: '' };
  vm.createContext(ctx);
  vm.runInContext(HELPERS
    + bloco(fonte, '/* === Plano 300: preço por variação ===', '/* === fim preço por variação === */')
    + bloco(fonte, '/* === Plano 300: preço no resumo ===', '/* === fim preço no resumo === */')
    + func(fonte, /function estoqueCelulaHtml\(o, estoqueBling\) \{.*?\n\}/s) + '\n'
    + func(fonte, /function varTableRO\(vars, estoqueBling(?:, precos)?\) \{.*?\n\}/s), ctx);
  return { ctx, chamadas, slots, frescor };
}

async function bateria(fonte, topo = lista) {
  const { ctx, chamadas, slots, frescor } = carregar(fonte);
  const cel = (p) => ctx.precoCelulaHtml({ sku: 'X-P' }, { 'X-P': p });

  // 1. célula da ficha (ao vivo)
  assert.match(cel({ cheio: 178, promocional: null, balcao: 178 }), /R\$ 178,00/, 'mostra o cheio');
  assert.doesNotMatch(cel({ cheio: 178, promocional: null, balcao: 178 }), /data-balcao-diverge/, 'balcão igual: sem alerta');
  const promo = cel({ cheio: 178, promocional: 148, balcao: 178 });
  assert.match(promo, /preco-promo[^>]*>R\$ 148,00</, 'promoção em destaque');
  assert.match(promo, /line-through[^>]*>R\$ 178,00</, 'cheio riscado ao lado da promoção');
  assert.match(cel({ cheio: 178, promocional: null, balcao: 170 }), /data-balcao-diverge>balcão R\$ 170,00</, 'balcão diferente do cheio: alerta');
  assert.match(cel({ cheio: 178, promocional: null, balcao: 177.99 }), /data-balcao-diverge/, '1 centavo já diverge');
  assert.doesNotMatch(cel({ cheio: 178, promocional: null, balcao: 177.993 }), /data-balcao-diverge/, 'menos de 1 centavo (0,7 ¢) é arredondamento, não alerta');
  assert.match(cel({ cheio: 178, promocional: 148, balcao: 148 }), /data-balcao-diverge/, 'balcão compara com o CHEIO, não com o promocional');
  assert.match(cel({ cheio: null, promocional: null, balcao: 150 }), /R\$ 150,00<\/span><span[^>]*>balcão</, 'só no Bling: balcão rotulado');
  assert.match(ctx.precoCelulaHtml({ sku: 'X-P' }, null), />—</, 'falha: —');
  assert.equal(ctx.precoCelulaHtml({ sku: 'X-P' }, undefined), '', 'não pedido: sem célula');

  // 2. coluna só quando pedida (Tráfego × Vendas não pede)
  const vars = [{ sku: 'X-P', _qtd: 1, ativo: true }];
  const comPreco = ctx.varTableRO(vars, { 'X-P': { fisico: 3, virtual: 2 } }, { 'X-P': { cheio: 178, promocional: null, balcao: 178 } });
  assert.match(comPreco, />Preço<\/th>/, 'cabeçalho Preço na ficha');
  assert.match(comPreco, /data-preco/, 'célula de preço na linha');
  const semPreco = ctx.varTableRO(vars, { 'X-P': { fisico: 3, virtual: 2 } });
  assert.doesNotMatch(semPreco, />Preço<|data-preco/, 'sem preços: tabela como antes');

  // 3. resumo (espelho): valor / faixa / promoção
  const L = (...ps) => ps.map(([c, pr]) => ({ site_cheio: c, site_promocional: pr ?? null }));
  const igual = ctx.precoResumoHtml(L([178], [178], [178]));
  assert.match(igual, /R\$ 178,00/); assert.doesNotMatch(igual, /–/, 'todos iguais: um valor só');
  assert.match(ctx.precoResumoHtml(L([148], [178], [178])), /R\$ 148,00 – R\$ 178,00/, 'tamanhos diferentes: faixa');
  const rp = ctx.precoResumoHtml(L([178, 148], [178]));
  assert.match(rp, /R\$ 148,00 – R\$ 178,00/, 'faixa usa o preço que o cliente paga');
  assert.match(rp, />promoção</, 'promoção marcada');
  assert.equal(ctx.precoResumoHtml(L([null])), null, 'sem preço do site: mantém o que já estava');
  assert.doesNotMatch(ctx.precoResumoHtml(L([178], [148])), /balcão/, 'resumo NUNCA alerta balcão (espelho pode estar velho)');

  // 4. lote: 150 códigos em 2 chamadas (≤ 100); slots atualizados
  const rows = [{ codigos_variacoes: Array.from({ length: 100 }, (_, k) => `A-${k}`) }, { codigos_variacoes: Array.from({ length: 50 }, (_, k) => `B-${k}`) }];
  ctx.__vista(rows);
  await ctx.carregarPrecosResumo(rows);
  assert.equal(chamadas.length, 2, '150 códigos -> 2 chamadas');
  assert.ok(chamadas.every((u) => decodeURIComponent(u.split('codigos=')[1]).split(',').length <= 100), 'nenhuma chamada com mais de 100');
  assert.match(slots.get('0').innerHTML, /R\$ 100,00/, 'slot do card recebe o valor');
  assert.match(frescor.textContent, /catálogo do site de/, 'linha de frescor preenchida');

  // 4b. corrida: outra lista desenhada enquanto o lote voltava -> nada é tocado
  slots.clear(); frescor.textContent = ''; chamadas.length = 0;
  const velha = [{ codigos_variacoes: ['FREEDOM-P'] }], nova = [{ codigos_variacoes: ['LIVRE-P'] }];
  ctx.__vista(velha);
  ctx.__aoBuscar = () => { ctx.__vista(nova); };   // o operador buscou "livre" antes do lote voltar
  await ctx.carregarPrecosResumo(velha);
  ctx.__aoBuscar = null;
  assert.equal(chamadas.length, 1, 'o lote velho chegou a buscar');
  assert.ok(!slots.has('0') || slots.get('0').innerHTML === '', 'lote velho NÃO escreve no card 0 da lista nova');
  assert.equal(frescor.textContent, '', 'lote velho NÃO reescreve a linha de frescor que drawProdutos limpou');

  // 5. ficha aberta: site ao vivo por variação + balcão ao vivo numa chamada só
  chamadas.length = 0;
  const vf = [{ id: 1, sku: 'X-P' }, { id: 2, sku: 'X-M' }, { id: 3, sku: 'X-G' }];
  const pf = await ctx.carregarPrecosFicha(vf);
  assert.equal(chamadas.filter((u) => u.includes('produtos_preco_bling_ao_vivo.php')).length, 1, 'balcão ao vivo: UMA chamada para a ficha inteira');
  assert.equal(chamadas.filter((u) => u.startsWith('loja:produto_preco/')).length, 3, 'preço do site ao vivo por variação');
  assert.deepEqual({ ...pf['X-M'] }, { cheio: 178, promocional: 148, balcao: 170 });
  assert.equal(pf['X-G'].balcao, null, 'balcão ausente fica null');
  assert.match(ctx.varTableRO(vf.map((v) => ({ ...v, _qtd: 0, ativo: true })), {}, pf), /data-balcao-diverge>balcão R\$ 170,00</, 'alerta na ficha com o balcão ao vivo');

  // 6. texto do topo
  // Plano 304: o topo mora em app-produtos-lista.js, com `edita = !!window.__EDICAO_PRODUTO`
  assert.match(topo, /const edita = !!window\.__EDICAO_PRODUTO;/, 'topo lê window.__EDICAO_PRODUTO');
  assert.match(topo, /\$\{edita \? '' : gesTag\('somente leitura', C\.cyan\)\}/, 'quem edita não vê "somente leitura"');
  assert.match(topo, /\$\{edita\s*\? 'Clique no produto[^']*clique em <b>Editar produto<\/b>\.'\s*: '[^']*use o painel do Bling\.'\}/, 'texto de quem edita x de quem não edita');
}

await bateria(src);
console.log('  ok  bateria passa no código atual');

const troca = (de, para) => { assert.equal(src.split(de).length - 1, 1, `mutante sem alvo único: ${de.slice(0, 70)}`); return src.replace(de, para); };
const mutantes = {
  'meio centavo vira alerta': troca('const PRECO_DIVERGE = 0.0095;', 'const PRECO_DIVERGE = 0.005;'),
  'balcão comparado com o promocional': troca('Math.abs(Number(p.balcao) - cheio) >= PRECO_DIVERGE', 'Math.abs(Number(p.balcao) - (promo ?? cheio)) >= PRECO_DIVERGE'),
  'cheio não riscado': troca('<span class="block text-[10px] text-slate-500 line-through">${brl(cheio)}</span>', '<span class="block text-[10px] text-slate-500">${brl(cheio)}</span>'),
  'faixa vira um valor só': troca("const faixa = Math.abs(max - min) >= 0.0095 ? `${brl(min)} – ${brl(max)}` : brl(min);", 'const faixa = brl(min);'),
  'promoção não marcada': troca("${promo ? ' <span class=\"preco-promo text-[10px] font-semibold uppercase tracking-wide\">promoção</span>' : ''}", ''),
  'lote sem teto de 100': troca("  for (let i = 0; i < codigos.length; i += 100) {\n    const j = await fetch('api/produtos_preco_bling.php?codigos=' + encodeURIComponent(codigos.slice(i, i + 100).join(','))",
    "  for (let i = 0; i < codigos.length; i += 1000) {\n    const j = await fetch('api/produtos_preco_bling.php?codigos=' + encodeURIComponent(codigos.slice(i, i + 1000).join(','))"),
  'balcão ao vivo uma chamada por SKU': troca("    fetch('api/produtos_preco_bling_ao_vivo.php?codigos=' + encodeURIComponent(comSku.map((v) => v.sku).join(',')), { cache: 'no-store' })\n      .then((r) => (r.ok ? r.json() : null)).then((j) => (j && j.ok ? j.precos : null)).catch(() => null),",
    "    Promise.all(comSku.map((v) => fetch('api/produtos_preco_bling_ao_vivo.php?codigos=' + encodeURIComponent(v.sku), { cache: 'no-store' }).then((r) => r.json()).then((j) => j.precos))).then((ps) => Object.assign({}, ...ps)).catch(() => null),"),
  'sem guarda de corrida no resumo': troca('  if (PROD_VISTA !== rows) return;\n', ''),
  'coluna sempre presente': troca("${precos !== undefined ? th('Preço', 'text-right') : ''}", "${th('Preço', 'text-right')}"),
};
// Plano 304: o mutante do topo é no arquivo da tabela nova (app-produtos-lista.js)
const trocaTopo = (de, para) => { assert.equal(lista.split(de).length - 1, 1, `mutante sem alvo único: ${de.slice(0, 70)}`); return [src, lista.replace(de, para)]; };
mutantes['"somente leitura" para quem edita'] = trocaTopo("${edita ? '' : gesTag('somente leitura', C.cyan)}", "${gesTag('somente leitura', C.cyan)}");
for (const [nome, fonte] of Object.entries(mutantes)) {
  let motivo = null;
  try { await (Array.isArray(fonte) ? bateria(...fonte) : bateria(fonte)); } catch (e) { motivo = String(e.message).split('\n')[0]; }
  assert.ok(motivo, `mutante "${nome}" PASSOU — o teste não pega essa regressão`);
  console.log(`  ok  mutante reprovado: ${nome} — ${motivo}`);
}
// 7. cabeçalho e rodapé do produtos.php (PHP): mesma regra do window.__EDICAO_PRODUTO
const php = fs.readFileSync(new URL('../web/produtos.php', import.meta.url), 'utf8');
const checaPhp = (f) => {
  assert.match(f, /\$edita = edicao_produto_liberada\(\(string\) \$me\['role'\]\);/, 'produtos.php calcula $edita com a função do servidor');
  assert.match(f, /Produtos · todos os produtos da loja<\?= \$edita \? '' : ', somente leitura' \?>/, 'rodapé: "somente leitura" só para quem não edita');
  assert.match(f, /'subtitle' => \$edita \? '[^']*preço por tamanho'\s*: '[^']*· leitura',/, 'subtítulo: "leitura" só para quem não edita');
};
checaPhp(php);
let phpMut = null;
try { checaPhp(php.replace("<?= $edita ? '' : ', somente leitura' ?>", ', somente leitura')); } catch (e) { phpMut = e.message.split('\n')[0]; }
assert.ok(phpMut, 'mutante "rodapé sempre somente leitura" PASSOU');
console.log(`  ok  mutante reprovado: rodapé sempre "somente leitura" — ${phpMut}`);
console.log('test-produtos-preco-variacao: TODOS OS CHECKS PASSARAM');
