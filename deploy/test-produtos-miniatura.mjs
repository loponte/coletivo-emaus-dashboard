/* Plano 299 (FrontEnd) — miniatura em todos os produtos, nunca imagem quebrada.
   Carrega o bloco REAL "=== Plano 299: miniaturas de produto ===" de web/app-gestao.js num
   node:vm (sem jsdom) e confere: link estável vira <img> com onerror; link do Bling com
   `Expires=` vencido e ausência de imagem viram a MARCA no mesmo tamanho; imagem que falha
   (onerror) vira a marca; carga em LOTE (≤ 80 ids por chamada) com cache (a mesma página
   redesenhada não chama de novo); e as três ligações (lista padrão, busca pelo Bling com
   imagem_li primeiro, só no Bling com o link fresco). Cada mutante é texto FIXO aplicado ao
   código atual e tem de reprovar. */
import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const src = fs.readFileSync(new URL('../web/app-gestao.js', import.meta.url), 'utf8');
const INI = '/* === Plano 299: miniaturas de produto ===', FIM = '/* === fim miniaturas === */';
const ESC = "const esc = (s) => String(s == null ? '' : s).replace(/[&<>\"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '\"': '&quot;', \"'\": '&#39;' }[c]));\n";

function carregar(fonte) {
  const i = fonte.indexOf(INI), f = fonte.indexOf(FIM);
  assert.ok(i >= 0 && f > i, 'bloco de miniaturas sumiu de app-gestao.js (marcadores)');
  const chamadas = [];
  const slots = new Map();
  const ctx = {
    console, Date,
    fetch: async (url) => { chamadas.push(url); const ids = new URL(url, 'http://x/').searchParams.get('ids').split(',');
      return { ok: true, json: async () => ({ ok: true, imagens: Object.fromEntries(ids.map((id) => [id, id === '2' ? null : `https://cdn.awsli.com.br/380x380/p/${id}.png`])) }) }; },
    document: { querySelectorAll: (sel) => { const m = /data-thumb-id="([^"]+)"/.exec(sel); return m && slots.has(m[1]) ? [slots.get(m[1])] : []; } },
  };
  vm.createContext(ctx);
  vm.runInContext(ESC + fonte.slice(i, f) + '\n;globalThis.__PROD_IMG = PROD_IMG;', ctx);
  return { ctx, chamadas, slots };
}

async function bateria(fonte) {
  const { ctx, chamadas, slots } = carregar(fonte);
  const agora = Math.floor(Date.now() / 1000);

  // 1. link estável → <img> com onerror e lazy; sem imagem → a marca
  const ok = ctx.prodThumbHtml('https://cdn.awsli.com.br/380x380/28/p.png', '9001');
  assert.match(ok, /<img src="https:\/\/cdn\.awsli\.com\.br[^"]*"[^>]*loading="lazy"[^>]*onerror="prodThumbFalhou\(this\)"/, 'link estável vira <img> com onerror');
  assert.match(ok, /data-thumb-id="9001"/, 'slot identificado pelo id do pai');
  const vazio = ctx.prodThumbHtml(null);
  assert.match(vazio, /data-thumb-marca/, 'sem imagem → marca');
  assert.doesNotMatch(vazio, /cdn\.|s3\./, 'sem imagem não desenha foto');
  assert.match(vazio, /class="prod-thumb w-9 h-9/, 'marca no MESMO tamanho da foto (linha não pula)');

  // 2. link assinado do Bling: vencido → marca; válido → foto
  const s3 = (exp) => `https://orgbling.s3.amazonaws.com/x/y.jpg?AWSAccessKeyId=A&Expires=${exp}&Signature=S`;
  assert.match(ctx.prodThumbHtml(s3(agora - 60)), /data-thumb-marca/, 'link do Bling vencido → marca, nunca imagem quebrada');
  assert.match(ctx.prodThumbHtml(s3(agora + 30)), /data-thumb-marca/, 'link que vence em < 1 min também não entra');
  assert.match(ctx.prodThumbHtml(s3(agora + 1500)), /<img src="https:\/\/orgbling/, 'link do Bling ainda válido → foto');

  // 3. onerror: a foto que falha vira a marca
  let inserido = '', removido = false;
  const box = { querySelector: () => null, insertAdjacentHTML: (_, h) => { inserido += h; } };
  ctx.prodThumbFalhou({ parentElement: box, remove() { removido = true; }, onerror: 1 });
  assert.ok(removido, 'onerror remove a imagem quebrada');
  assert.match(inserido, /data-thumb-marca/, 'e põe a marca no lugar');

  // 4. lote + cache: 100 ids → 2 chamadas (80 + 20); redesenhar a mesma página → 0 chamadas
  const ids = Array.from({ length: 100 }, (_, k) => String(k + 1));
  const slot = { outerHTML: '' }; slots.set('1', slot);
  await ctx.carregarMiniaturas(ids);
  assert.equal(chamadas.length, 2, 'lotes de até 80 ids (100 → 2 chamadas)');
  assert.ok(chamadas.every((u) => u.split('ids=')[1].split(',').length <= 80), 'nenhuma chamada com mais de 80 ids');
  assert.match(slot.outerHTML, /cdn\.awsli\.com\.br\/380x380\/p\/1\.png/, 'slot da linha recebe a foto quando chega');
  await ctx.carregarMiniaturas(ids);
  assert.equal(chamadas.length, 2, 'cache: a mesma página não chama de novo');
  assert.equal(ctx.__PROD_IMG.get('2'), null, 'id sem imagem fica null no cache (não é perguntado de novo)');

  // 5. ligações nas telas
  assert.match(fonte, /\$\{prodThumbHtml\(PROD_IMG\.get\(String\(p\.produto_id\)\), p\.produto_id\)\}/, 'lista padrão desenha a miniatura de cada pai');
  assert.match(fonte, /carregarMiniaturas\(rows\.map\(\(p\) => p\.produto_id\)\)/, 'lista padrão carrega as fotos da página em lote');
  assert.match(fonte, /prodThumbHtml\(p\.imagem_li \|\| p\.imagem\)/, 'busca pelo Bling prefere a imagem da LI');
  assert.doesNotMatch(fonte, /<img src="\$\{esc\(p\.imagem\)\}"/, 'nenhum <img> cru do link do Bling (sem validade nem onerror)');
  assert.match(fonte, /if \(j && j\.imagem && !row\.imagem_li\)/, 'só no Bling usa o link fresco do ?pai=');
}

await bateria(src);
console.log('  ok  bateria passa no código atual');

const troca = (de, para) => { assert.equal(src.split(de).length - 1, 1, `mutante sem alvo único: ${de.slice(0, 70)}`); return src.replace(de, para); };
const mutantes = {
  'sem checar Expires': troca("  if (m && Number(m[1]) * 1000 <= Date.now() + 60000) return null;\n", ''),
  'sem onerror': troca(' onerror="prodThumbFalhou(this)"', ''),
  'onerror não põe a marca': troca("  if (box && !box.querySelector('[data-thumb-marca]')) box.insertAdjacentHTML('beforeend', PROD_THUMB_MARCA);\n", ''),
  'sem cache': troca("  const faltam = [...new Set(ids.map(String))].filter((id) => id && !PROD_IMG.has(id));", '  const faltam = [...new Set(ids.map(String))];'),
  'lote maior que 80': troca('  for (let i = 0; i < faltam.length; i += 80) {\n    const lote = faltam.slice(i, i + 80);', '  for (let i = 0; i < faltam.length; i += 100) {\n    const lote = faltam.slice(i, i + 100);'),
  'busca volta ao link do Bling': troca('prodThumbHtml(p.imagem_li || p.imagem)', 'prodThumbHtml(p.imagem)'),
  'lista padrão sem miniatura': troca('          ${prodThumbHtml(PROD_IMG.get(String(p.produto_id)), p.produto_id)}\n', ''),
};
for (const [nome, fonte] of Object.entries(mutantes)) {
  let motivo = null;
  try { await bateria(fonte); } catch (e) { motivo = String(e.message).split('\n')[0]; }
  assert.ok(motivo, `mutante "${nome}" PASSOU — o teste não pega essa regressão`);
  console.log(`  ok  mutante reprovado: ${nome} — ${motivo}`);
}
console.log('test-produtos-miniatura: TODOS OS CHECKS PASSARAM');
