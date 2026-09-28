/* Varredura visual de 24/09/2026 — guarda os consertos que a auditoria no navegador mediu
   (checkbox espremido, tema escuro das telas antigas, título atropelando o logo, vírgula
   decimal, valor partido no meio) e, desde 28/09, as telas novas de Produtos (texto branco
   sobre roxo/vermelho no escuro, X da foto, alvos de 44px da lista). Sem navegador: carrega app-shared.js num node:vm para o
   que é comportamento (deltaBadge) e confere a marcação/CSS do resto. Cada mutante é texto
   FIXO aplicado ao código atual — nunca referência git que se move — e tem de reprovar. */
import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const RAIZ = new URL('..', import.meta.url).pathname;
const ler = (p) => fs.readFileSync(RAIZ + p, 'utf8');
const real = {
  shared: ler('web/app-shared.js'), drawer: ler('web/app-trafego-drawer.js'), admin: ler('web/admin.php'),
  adminJs: ler('web/app-admin.js'), ficha: ler('web/ficha.php'), producao: ler('web/producao.php'),
  theme: ler('web/theme.css'), organico: ler('web/app-organico.js'), gestao: ler('web/app-gestao.js'),
};

function bateria(f) {
  const ctx = { document: { documentElement: { classList: { contains: () => false } }, addEventListener() {}, getElementById: () => null, querySelector: () => null, querySelectorAll: () => [] }, console, localStorage: { getItem: () => null, setItem() {} } };
  ctx.window = ctx; vm.createContext(ctx); vm.runInContext(f.shared, ctx);
  // vírgula decimal na variação "vs. período anterior"
  assert.match(ctx.deltaBadge(7.8), /\+7,8%/, 'deltaBadge com vírgula');
  assert.match(ctx.deltaBadge(-10.2), /-10,2%/, 'deltaBadge negativo com vírgula');
  assert.doesNotMatch(f.organico, /tnum capitalize">\$\{v\}/, 'capitalize transformava "%/mês" em "%/Mês"');
  // valor do card do Tráfego total não pode partir no meio do número
  assert.doesNotMatch(f.drawer.slice(f.drawer.indexOf('function ttCard'), f.drawer.indexOf('function ttHost')), /break-words">\$\{o\.valor\}/, 'ttCard sem break-words no valor');
  // checkbox de papel não encolhe quando o texto quebra linha
  assert.match(f.admin, /class="u-papel w-4 h-4 shrink-0/, 'checkbox de papel com shrink-0');
  assert.match(f.admin, /html\.dark \.b-admin\{/, 'crachá de papel com variante escura');
  assert.match(f.adminJs, /class="edit glass inline-flex items-center justify-center/, 'ícone do editar centrado');
  // ficha técnica legível no escuro
  assert.match(f.ficha, /html\.dark \.chk\{ color:var\(--tx-1\); \}/, 'rótulo das caixas da ficha no escuro');
  // título da Produção não atropela o logo no telefone
  assert.match(f.producao, /<div class="min-w-0 hidden lg:block">\s*<h1[^>]*>Produção/, 'título da Produção só do lg para cima');
  // superfícies por cima de conteúdo são opacas no escuro
  assert.match(f.theme, /html\.dark header\.lg-strong, html\.dark #drawer-panel,[^{]*\.lg-strong\.sticky \{ background: #140e27; \}/, 'header/gaveta/drawers opacos no escuro');
  assert.match(f.theme, /html\.dark \.on-accent \{ color: #0b0716 !important; \}/, 'nº do ranking legível no escuro');
  // Varredura 28/09 — telas novas de Produtos (edição, confirmação, lista/busca)
  assert.match(f.theme, /html\.dark :is\(\.bg-brand-blue, \.bg-brand-red[^)]*\)\.text-white,/, 'texto branco puro sobre roxo/vermelho no escuro');
  assert.match(f.theme, /html\.dark \.bg-brand-red[^{]*\{ background-color: rgb\(185 28 28\) !important; \}/, 'botão de perigo escurecido no escuro');
  assert.match(f.theme, /#produto-modal \.pe-img-remover \{ color: #ffffff !important; \}/, 'X de remover foto branco no claro');
  assert.match(f.theme, /\.prod-link::after \{ content: ""; position: absolute; inset: -11px; \}/, 'ícone "Abrir no site" com 44px de toque');
  assert.match(f.gestao, /class="prod-link shrink-0/, 'ícone da lista com a classe da área de toque');
  assert.match(f.gestao, /<button class="prod-exp flex[^"]*\bmin-h-11\b/, 'linha da lista com 44px');
  assert.match(f.gestao, /<button class="prod-exp-bling flex[^"]*\bmin-h-11\b/, 'linha da busca no Bling com 44px');
}

bateria(real);
console.log('  ok  bateria passa no código atual');

const troca = (s, de, para) => { assert.equal(s.split(de).length - 1, 1, `mutante sem alvo único: ${de.slice(0, 60)}`); return s.replace(de, para); };
const mutantes = {
  'deltaBadge com ponto': { ...real, shared: troca(real.shared, "${up ? '+' : ''}${decBR(v)}%", "${up ? '+' : ''}${v}%") },
  'capitalize de volta': { ...real, organico: troca(real.organico, 'font-display text-xl font-bold text-white tnum">${v}', 'font-display text-xl font-bold text-white tnum capitalize">${v}') },
  'valor do card partido': { ...real, drawer: troca(real.drawer, 'tnum mt-0.5">${o.valor}', 'tnum mt-0.5 break-words">${o.valor}') },
  'checkbox espremido': { ...real, admin: troca(real.admin, 'class="u-papel w-4 h-4 shrink-0 mt-0.5"', 'class="u-papel w-4 h-4"') },
  'crachá sem escuro': { ...real, admin: troca(real.admin, 'html.dark .b-admin{', 'html.claro .b-admin{') },
  'ícone do editar solto': { ...real, adminJs: troca(real.adminJs, 'class="edit glass inline-flex items-center justify-center', 'class="edit glass') },
  'ficha escura ilegível': { ...real, ficha: troca(real.ficha, 'html.dark .chk{ color:var(--tx-1); }', '') },
  'título da Produção no telefone': { ...real, producao: troca(real.producao, '<div class="min-w-0 hidden lg:block">', '<div class="min-w-0">') },
  'header translúcido': { ...real, theme: troca(real.theme, 'html.dark header.lg-strong, ', '') },
  'ranking branco no escuro': { ...real, theme: troca(real.theme, 'html.dark .on-accent { color: #0b0716 !important; }', 'html.dark .on-accent { color: #fff !important; }') },
  'Salvar tudo com #f4f1ff no escuro': { ...real, theme: troca(real.theme, 'html.dark :is(.bg-brand-blue, .bg-brand-red, .bg-brand-blue\\/90).text-white,', 'html.dark .nada,') },
  'perigo em vermelho claro': { ...real, theme: troca(real.theme, '{ background-color: rgb(185 28 28) !important; }', '{ }') },
  'X da foto escuro no claro': { ...real, theme: troca(real.theme, '#produto-modal .pe-img-remover { color: #ffffff !important; }', '') },
  'link de 22px': { ...real, gestao: troca(real.gestao, 'class="prod-link shrink-0', 'class="shrink-0') },
  'linha da lista de 41px': { ...real, gestao: troca(real.gestao, '<button class="prod-exp flex items-center gap-2 sm:gap-3 flex-1 min-w-0 min-h-11', '<button class="prod-exp flex items-center gap-2 sm:gap-3 flex-1 min-w-0') },
  'linha da busca de 41px': { ...real, gestao: troca(real.gestao, '<button class="prod-exp-bling flex items-center gap-2 sm:gap-3 flex-1 min-w-0 min-h-11', '<button class="prod-exp-bling flex items-center gap-2 sm:gap-3 flex-1 min-w-0') },
};
for (const [nome, m] of Object.entries(mutantes)) {
  let motivo = null;
  try { bateria(m); } catch (e) { motivo = String(e.message).split('\n')[0]; }
  assert.ok(motivo, `mutante "${nome}" PASSOU — o teste não pega essa regressão`);
  console.log(`  ok  mutante reprovado: ${nome} — ${motivo}`);
}
console.log('test-varredura-visual: TODOS OS CHECKS PASSARAM');
