/* Plano 292 (Rodada 9, T6, decisão do Loponte 24/09) — antes, "Editar cadastro" na ficha
   do cliente SUMIA por completo para cliente do site (cliente_id <= 900000000,
   BLING_ID_CLIENTE_OFFSET em inc/clientes_db.php); parecia bug de papel, mas era decisão
   de produto sem explicação nenhuma na tela. Agora o botão fica visível, DESABILITADO, com
   o motivo em TEXTO ao lado (não só `title`, que ninguém lê no toque).

   Extrai fichaClienteHtml() de app-gestao.js por regex (função self-contida: só usa esc,
   tipoTag, dmy, nf, brl, diasTxt, waLink, PODE_ACOES_BLING) e testa o HTML gerado direto,
   sem carregar o arquivo inteiro (que precisaria de um mock enorme de window/document só
   pros efeitos de nível superior — ver deploy/test-historico-sort.mjs pelo mesmo motivo).

   Rodar: node deploy/test-ficha-cliente-editar-dom.mjs */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const src = fs.readFileSync(new URL('../web/app-gestao.js', import.meta.url), 'utf8');
const m = src.match(/function fichaClienteHtml\(c\) \{.*?\n\}\n\n\/\* Plano 272/s);
assert.ok(m, 'não achei fichaClienteHtml em app-gestao.js (mudou de forma?) — atualize o regex deste teste');
const trecho = m[0].replace(/\n\/\* Plano 272$/, '');

const HELPERS = `
function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function tipoTag() { return ''; }
function dmy(iso) { return iso || '—'; }
function nf(n) { return n == null ? '—' : String(n); }
function brl(n) { return n == null ? '—' : 'R$ ' + Number(n).toFixed(2); }
function diasTxt() { return '—'; }
function waLink() { return null; }
`;

const require = createRequire(import.meta.url);
function carregar(podeAcoesBling) {
  const f = path.join(os.tmpdir(), `test-ficha-cliente-editar-${process.pid}-${Date.now()}-${Math.random()}.cjs`);
  fs.writeFileSync(f, `${HELPERS}\nconst PODE_ACOES_BLING = ${podeAcoesBling};\n${trecho}\nmodule.exports = { fichaClienteHtml };\n`);
  const mod = require(f);
  fs.unlinkSync(f);
  return mod.fichaClienteHtml;
}

const clienteBling = { cliente_id: 900000123, nome: 'Fulano do Bling' };
const clienteSite = { cliente_id: 42, nome: 'Fulano do Site' };

// 1 — sem papel de ação (PODE_ACOES_BLING=false): nenhum dos dois mostra o botão, nem
// desabilitado — continua igual a antes, isto não é sobre papel (Plano 292 T5).
{
  const fichaClienteHtml = carregar(false);
  assert.doesNotMatch(fichaClienteHtml(clienteBling), /cli-ficha-editar/, 'sem papel: nenhum botão pro cliente do Bling');
  assert.doesNotMatch(fichaClienteHtml(clienteSite), /cli-ficha-editar/, 'sem papel: nenhum botão pro cliente do site');
}

// 2 — com papel: cliente do BLING ganha o botão de sempre, HABILITADO
{
  const fichaClienteHtml = carregar(true);
  const html = fichaClienteHtml(clienteBling);
  assert.match(html, /id="cli-ficha-editar"[^>]*>/, 'botão existe pro cliente do Bling');
  assert.doesNotMatch(html, /id="cli-ficha-editar"[^>]*disabled/, 'cliente do Bling: botão HABILITADO');
  assert.doesNotMatch(html, /cli-ficha-editar-motivo/, 'cliente do Bling: sem motivo de trava (não está travado)');
}

// 3 — com papel: cliente do SITE mostra o botão DESABILITADO com o motivo em TEXTO (não
// só title) — o defeito que este plano corrige.
{
  const fichaClienteHtml = carregar(true);
  const html = fichaClienteHtml(clienteSite);
  assert.match(html, /id="cli-ficha-editar"[^>]*disabled/, 'cliente do site: botão aparece, DESABILITADO (antes sumia)');
  assert.match(html, /id="cli-ficha-editar-motivo"[^>]*>Cliente do site: o cadastro vem da Loja Integrada — edite por lá\.</,
    'motivo em elemento de TEXTO próprio, legível sem hover/toque longo');
  assert.match(html, /aria-describedby="cli-ficha-editar-motivo"/, 'botão referencia o motivo para leitor de tela');
  // o motivo não pode estar SÓ no atributo title (isso é o defeito que o T6 pede pra tirar)
  const botao = html.match(/<button type="button" id="cli-ficha-editar"[^>]*>/)[0];
  assert.doesNotMatch(botao, /title="/, 'motivo não é só title (ninguém lê title no toque)');
}

console.log('ok  Editar cadastro do cliente do site: visível, desabilitado, motivo em texto (Plano 292 T6)');

// MUTAÇÃO — prova de que o teste morde: a versão ANTIGA (botão SOME pra cliente do site,
// em vez de aparecer desabilitado) faz o check 3 acima falhar.
{
  const antigo = trecho.replace(
    /\$\{!PODE_ACOES_BLING \? '' : Number\(c\.cliente_id\) > 900000000[\s\S]*?: `<span class="inline-flex items-center gap-1\.5 flex-wrap">[\s\S]*?<\/span>`\}/,
    "${PODE_ACOES_BLING && Number(c.cliente_id) > 900000000 ? `<button type=\"button\" id=\"cli-ficha-editar\">Editar cadastro</button>` : ''}"
  );
  assert.notEqual(antigo, trecho, 'mutação: não consegui montar a versão antiga (o trecho mudou de forma?)');
  const f = path.join(os.tmpdir(), `test-ficha-cliente-editar-mut-${process.pid}-${Date.now()}.cjs`);
  fs.writeFileSync(f, `${HELPERS}\nconst PODE_ACOES_BLING = true;\n${antigo}\nmodule.exports = { fichaClienteHtml };\n`);
  const htmlAntigo = require(f).fichaClienteHtml(clienteSite);
  fs.unlinkSync(f);
  assert.doesNotMatch(htmlAntigo, /cli-ficha-editar-motivo/, 'mutação: a versão antiga NÃO tem motivo visível — o teste 3 pegaria essa regressão');
}
console.log('ok  mutação: versão antiga (botão sumindo) diverge da correta — o teste pegaria essa regressão');
