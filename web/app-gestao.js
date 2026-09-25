/* app-gestao.js — páginas Gestão e Vendas (abas compartilhadas conforme a página).
   Modelo Loja Integrada: produto-PAI (tipo "atributo") tem filhos = variações (tipo
   "atributo_opcao"), cada uma com sku/estoque/ativo/preço próprios. A aba Produtos mostra o
   produto principal e expande as variações no mesmo lugar — tudo SOMENTE LEITURA (Plano 051:
   o painel é espelho da Loja Integrada, não altera produto/estoque; escrita fica bloqueada no
   backend em api/loja_write.php). Lê via api/loja_proxy.php.
   Limitações da API LI: só filtra por ?ativo= e ?sku= (exato) — nome é IGNORADO. */

const GES_RO = !(window.temPapel && (temPapel('admin') || temPapel('gestor'))); // Plano 255: admin/gestor mexem; vendedor/mídia só leem (o backend também bloqueia)
// Plano 117: as abas saíram do topo e viraram itens da sidebar (montados pelo
// servidor em nav_script → window.__NAV). O front só precisa saber QUAL aba abrir:
// vem de ?tab= na URL. Plano 252: este mapa espelha PAGINA_TABS de roles.php —
// mudou lá, mude aqui.
// 'processos' saiu em 2026-07-21: virou a página "Processos" (painel.php). Fora desta
// lista, ?tab=processos cai na aba padrão — o renderProcessos continua no arquivo,
// só inalcançável. Reativar: devolver 'processos' aqui E em roles.php (GESTAO_SUB/GESTAO_TABS).
const GES_PAGINA = window.__PAGE || 'gestao';
// Plano 255: 'clientes' virou página própria (clientes.php) e saiu de gestao/vendas.
// Plano 257: 'trafego' virou página própria (trafego.php) e saiu de gestao/vendas —
// mesmo movimento que o 255 fez com 'clientes'.
// Plano 259: 'produtos' idem (produtos.php), abaixo de Clientes & Vendas no menu.
const PAGINA_TABS = {
  'clientes': ['clientes'],
  'trafego': ['trafego'],
  'produtos': ['produtos'],
  'gestao': ['financeiro'],
  'vendas': ['sugestoes', 'leads'],
};
const GES_TABS_VALIDAS = PAGINA_TABS[GES_PAGINA];
// Plano 255: a padrão é a 1ª aba da página (todos os papéis com acesso à página a veem).
const GES_TAB_PADRAO = GES_TABS_VALIDAS[0];
let GES_TAB = (() => {
  const t = new URLSearchParams(location.search).get('tab');
  return GES_TABS_VALIDAS.includes(t) ? t : GES_TAB_PADRAO;
})();
/* Plano 257 — quem NÃO pode ver receita (mídia e o papel `anuncios`) fica com clientes,
   sugestões e ticket médio; some faturamento, total gasto e valor de pedido. O servidor
   já APAGA esses campos (api/clientes.php, via pode_receita) — estes flags existem para a
   tela não desenhar coluna vazia nem "R$ 0,00" no lugar de um número que não veio.
   `!== false` porque uma página que não injetou o flag não deve virar tela sem dinheiro
   por acidente; o back continua sendo o controle. */
const VER_RECEITA  = window.__RECEITA !== false;
// O caderno de "já chamados" é dos vendedores (ver api/contatos.php).
const VER_CHAMADOS = window.__CHAMADOS !== false;

let LOJA = null;
let LOJA_MTIME = 0;       // ms — idade do snapshot loja.json (header X-Snapshot-Mtime, Plano 096)
let GA4 = null;           // resposta corrente do cruzamento no host (Plano 269)
const GA4_CACHE = {};     // janela/data -> resposta; voltar a um recorte não refaz a query
let GA4_WIN = '30d';      // preset ativo da aba Tráfego: '7d' | '14d' | '30d' | 'custom' (plano 155)
let GA4_DE = null, GA4_ATE = null;   // usados só quando GA4_WIN === 'custom'
let GA4_CAT = null;       // ID do nó de categoria filtrado na aba Tráfego (plano 157; era nome de balde)
let GA4_CAT_ABERTA = null;// ID da categoria-mãe expandida (só uma por vez)
// Plano 217: ordenação LOCAL da tabela "Todos os produtos" — os produtos já estão
// todos em memória (w.cross), então ordenar não custa request. Mesmo helper e mesmo
// ciclo de 3 cliques da tabela de Clientes (app-shared.js:230).
let GA4_SORT = { key: 'visitas', dir: -1 }; // nasce por sessões/visitas, decrescente (Plano 269)
/* Plano 217: o `open` de um <details> é estado do DOM, e drawTrafego() reescreve o
   innerHTML inteiro a cada clique. Sem guardar aqui, clicar numa categoria fechava o
   acordeão e obrigava a reabri-lo para chegar na subcategoria — justamente o caminho
   "clico em Masculino, clico em Básicas" que este plano veio consertar. */
let GA4_CATS_ABERTO = false;   // Categorias nascem fechadas
let GA4_TAB_ABERTA = true;     // a tabela de produtos nasce aberta
/* Plano 228: a tabela paginava nada — renderizava o array inteiro (centenas de linhas
   numa janela ampla). 20 por página a pedido do operador. `sortRows` continua ordenando
   o conjunto TODO antes do fatiamento: paginar sobre o já ordenado é o que faz a
   página 1 ser mesmo o topo do ranking, e não os 20 primeiros que chegaram. */
const GA4_TAB_PER = 20;
let GA4_TAB_PAGE  = 1;
let GA4_CONV_ABERTA = false;   // "Conversões" nasce ENCOLHIDA (plano 228)
const LOJA_URL = 'https://www.coletivoemaus.com';  // SEM www o site não carrega (operador, 2026-07-06)

// Links pro painel da Loja Integrada (portado de app-loja.js — Planos 029/030). Só linka id numérico.
const LI_BASE = 'https://app.lojaintegrada.com.br/painel';
/* Plano 222: `cliUrl`/`liLink` saíram daqui — o único uso era o ícone que abria o
   CLIENTE no admin da LI, e ele agora abre a ficha local (fichaDe/abreFichaCliente).
   `LI_BASE` fica: a aba Produtos ainda linka o produto no admin (linha ~231).
   app-loja.js tem cópia própria dos dois helpers — remover aqui não o afeta. */

// Plano 220: tipoTag/diasTxt saíram de dentro de drawClientesTable() pro escopo do
// módulo, pra etiqueta de atacado nunca divergir entre tabelas. (O consumidor original
// era o ranking "quem mais gastou"; ele saiu no plano 228, mas o escopo de módulo
// continua certo — Sugestões de WhatsApp e Leads usam os mesmos dois helpers.)
const diasTxt = (c) => c.dias_sem_comprar == null ? 'nunca comprou' : `${nf(c.dias_sem_comprar)} dias`;
/* Plano 184: atacado = 10+ peças num pedido só (decisão do operador, 2026-08-06).
   PJ virou etiqueta separada — deixou de ser critério, mas continua sendo
   informação útil na hora de emitir nota. As duas podem aparecer juntas. */
const tipoTag = (c) => {
  const pj = c.pessoa_juridica * 1 ? gesTag('PJ', C.violet) : '';
  const tag = c.atacado * 1
    ? `<span title="Maior pedido: ${nf(c.max_pecas_pedido)} peças">${gesTag('Atacado', C.amber)}</span>`
    : gesTag('Varejo', C.slate);
  return tag + (pj ? ' ' + pj : '');
};

/* Plano 222: ficha do cliente em modal. Criada aqui no escopo do módulo — não
   dentro de drawClientesTable() — porque três telas a usam: Clientes & Vendas,
   Sugestões de WhatsApp e Leads. Busca sob demanda (api clientes.php?ficha=<id>):
   dado pessoal não viaja em listagem. */
const CLI_FICHA_CACHE = {};   // id -> objeto; evita rebuscar ao reabrir na mesma sessão

/* Só dígitos + 55 na frente. O banco guarda sem máscara (medido: 47.424 com 11
   dígitos, 1.729 com 10), mas normalizar é barato e cobre o registro sujo. */
function waLink(tel) {
  const d = String(tel || '').replace(/\D/g, '');
  if (d.length < 10) return null;                 // sem DDD não dá para montar link
  return 'https://wa.me/55' + d;
}

/* ---------- Plano 236: rastreio de "quem já chamou" (api/contatos.php) ----------
   As mesmas 3 telas (Clientes & Vendas, Sugestões de WhatsApp, Leads) usam estes
   helpers — telas próprias, backend único. */
const CONTATOS_TELAS = ['clientes', 'sugestoes', 'leads'];

/* Grava o contato ANTES do link abrir, sem bloquear a navegação: keepalive:true
   faz o POST sobreviver mesmo que o clique já tenha saído da página pro wa.me, e
   nunca há preventDefault no <a> — o link continua abrindo normal mesmo se este
   fetch falhar (é telemetria de coordenação entre vendedores, não o contato em si). */
function registrarContatoWhatsapp({ cliente_id, cliente_nome, telefone, tela }) {
  fetch('api/contatos.php', {
    method: 'POST', keepalive: true, headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      action: 'registrar', cliente_id: String(cliente_id),
      cliente_nome: cliente_nome || null, telefone: telefone || null,
      tela: CONTATOS_TELAS.includes(tela) ? tela : 'clientes', csrf: window.__CSRF,
    }),
  }).catch(() => {});
}

/* Busca em LOTE quem já chamou os ids pedidos — usada pelos chips de linha (1
   chamada por página desenhada, nunca 1 por linha) e pela ficha modal (1 id só). */
async function carregarStatusContato(ids) {
  if (!VER_CHAMADOS) return {};   // Plano 257: sem acesso ao caderno, nem chama (403 garantido)
  const uniq = [...new Set((ids || []).map((v) => String(v)).filter(Boolean))];
  if (!uniq.length) return {};
  const j = await fetch('api/contatos.php?status=1&ids=' + uniq.join(','), { cache: 'no-store' })
    .then((r) => r.json()).catch(() => null);
  return (j && j.ok) ? j.status : {};
}

// Rótulo curto pros chips/filtros — nomes reais do Bling (plano 236).
const VENDEDOR_CURTO = { 'Alan Vinicius Pereira Silva': 'Alan', 'Larissa Cardozo': 'Larissa' };
function vendCurto(nome) { return VENDEDOR_CURTO[nome] || String(nome || '').split(' ')[0] || (nome || '—'); }

// Chip por linha nas 3 listas: "Alan ✓"/"Larissa ✓" por vendedor que já chamou este cliente.
function chipsContatoHtml(status, clienteId) {
  const arr = (status && status[String(clienteId)]) || [];
  if (!arr.length) return '';
  return arr.map((s) => gesTag(vendCurto(s.vendedor_nome) + ' ✓', C.green)).join(' ');
}

/* Plano 238 — "desfazer" um "já chamou" clicado errado. Confirmação por CLIQUE DUPLO
   intencional (diálogos nativos são proibidos no projeto): 1º clique arma o
   botão ("confirmar?"), 2º clique dispara o POST. Desarma sozinho depois de 4s (evita
   um clique tardio, dias depois, disparar a remoção sem querer). `vendedorUid`: omitido
   quando o alvo é o PRÓPRIO contato do logado (o backend usa a sessão nesse caso); só
   é preciso quando ADMIN remove o contato de outro vendedor (api/contatos.php espera
   {action:'remover', cliente_id, vendedor_uid?, csrf}). */
function botaoDesfazerHtml(clienteId, vendedorUid) {
  return ` <button type="button" class="contato-desfazer text-[11px] text-slate-400 hover:text-brand-red underline decoration-dotted cursor-pointer"
    data-cid="${esc(clienteId)}" data-uid="${esc(vendedorUid || '')}" data-armado="0">desfazer</button>`;
}
function removerContato(clienteId, vendedorUid) {
  const body = { action: 'remover', cliente_id: String(clienteId), csrf: window.__CSRF };
  if (vendedorUid) body.vendedor_uid = vendedorUid;
  return fetch('api/contatos.php', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
    .then((r) => r.json()).catch(() => null);
}
// Liga o clique-duplo-intencional em todo `.contato-desfazer` dentro de `root`. `onDone`
// roda só depois do POST confirmar sucesso — quem chama decide o que refetch/re-render.
function bindDesfazerBotoes(root, onDone) {
  root.querySelectorAll('.contato-desfazer').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();   // não deixa o clique "vazar" pro clique da linha/card por trás
      if (btn.dataset.armado !== '1') {
        btn.dataset.armado = '1'; btn.textContent = 'confirmar?';
        clearTimeout(btn._desfazerTimer);
        btn._desfazerTimer = setTimeout(() => { btn.dataset.armado = '0'; btn.textContent = 'desfazer'; }, 4000);
        return;
      }
      clearTimeout(btn._desfazerTimer);
      btn.disabled = true;
      removerContato(btn.dataset.cid, btn.dataset.uid || null).then((j) => {
        if (j && j.ok) { onDone(); return; }
        btn.disabled = false; btn.dataset.armado = '0'; btn.textContent = 'desfazer'; flash(btn, false);
      });
    });
  });
}

/* Aviso da ficha modal: "✅ Você já chamou" quando o LOGADO está na lista; destaque
   "⚠️ Já chamado por <Nome>" quando é OUTRO vendedor — é o aviso que evita os dois
   chamarem a mesma pessoa. `window.__USER.name` já é injetado por nav_script()
   (inc/guard.php) em toda página de Gestão — não precisou de variável nova.
   Plano 238: `clienteId` habilita o botão "desfazer" — sempre no contato do PRÓPRIO
   logado; admin ganha um desfazer por vendedor também nos "outros" (pode desfazer
   qualquer um). */
function contatoStatusHtml(arr, clienteId) {
  if (!arr || !arr.length) return '';
  const meuNome = (window.__USER && window.__USER.name) || '';
  const isAdmin = temPapel('admin') || temPapel('gestor') || temPapel('vendedor');   // Plano 258: admin/gestor/vendedor desfazem o registro de QUALQUER vendedor (decisão do operador, 01/09)
  const minha = arr.find((s) => s.vendedor_nome === meuNome);
  const outros = arr.filter((s) => s.vendedor_nome !== meuNome);
  const partes = [];
  if (minha) partes.push(`<p class="text-[12px] text-emerald-400 mt-2 flex flex-wrap items-center gap-1">✅ Você já chamou (${dmy(minha.primeiro_em)})${botaoDesfazerHtml(clienteId, minha.vendedor_uid)}</p>`);
  if (outros.length) {
    const nomes = outros.map((s) => `${esc(vendCurto(s.vendedor_nome))} em ${dmy(s.primeiro_em)}${isAdmin ? botaoDesfazerHtml(clienteId, s.vendedor_uid) : ''}`).join(', ');
    partes.push(`<p class="text-[12px] text-amber-300 font-semibold bg-amber-500/10 border border-amber-500/30 rounded-lg px-2.5 py-1.5 mt-2 flex flex-wrap items-center gap-1">⚠️ Já chamado por ${nomes}</p>`);
  }
  return partes.join('');
}

let CLI_FICHA_ESC_HANDLER = null;   // listener de Esc do modal aberto — precisa ser removido ao fechar
function fechaFichaCliente() {
  const el = $('cli-ficha-modal');
  if (el) el.remove();
  if (CLI_FICHA_ESC_HANDLER) { document.removeEventListener('keydown', CLI_FICHA_ESC_HANDLER); CLI_FICHA_ESC_HANDLER = null; }
}

function fichaClienteHtml(c) {
  const endereco = [c.endereco, c.bairro].filter(Boolean).join(', ');
  const localidade = [c.cidade, c.estado].filter(Boolean).join(' / ');
  const wa = waLink(c.telefone);
  const campo = (rot, val) => `<div><div class="text-[10px] uppercase tracking-wide text-slate-500">${rot}</div><div class="text-slate-200 break-words">${val}</div></div>`;
  return `
    <div class="flex items-start justify-between gap-3 mb-3">
      <div class="min-w-0">
        <h2 class="text-lg font-semibold text-white break-words">${esc(c.nome || '—')}</h2>
        <div class="mt-1">${tipoTag(c)}</div>
      </div>
      <button type="button" id="cli-ficha-fechar" class="shrink-0 p-1 rounded hover:bg-ink-700/60" aria-label="Fechar ficha"><i data-lucide="x" class="w-5 h-5 text-slate-400"></i></button>
    </div>
    <div class="grid grid-cols-2 gap-x-3 gap-y-3 text-sm">
      ${campo('E-mail', esc(c.email || '—'))}
      ${campo('Telefone', esc(c.telefone || '—'))}
      ${campo('Endereço', esc(endereco || '—'))}
      ${campo('Cidade/UF', esc(localidade || '—'))}
      ${campo('CEP', esc(c.cep || '—'))}
      ${c.cpf ? campo('CPF', esc(c.cpf)) : ''}
      ${c.cnpj ? campo('CNPJ', esc(c.cnpj)) : ''}
      ${c.razao_social ? campo('Razão social', esc(c.razao_social)) : ''}
      ${campo('Cliente desde', dmy(c.cliente_desde))}
      ${campo('Pedidos', nf(c.total_pedidos))}
      ${campo('Total gasto', brl(c.total_gasto))}
      ${campo('Última compra', dmy(c.ultima_compra))}
      ${campo('Sem comprar', diasTxt(c))}
    </div>
    <!-- min-h-11 (Rodada 7, achado 6 da auditoria): px-3 py-2 sozinho dava ~38px de
         altura, abaixo do alvo de toque de 44px do resto do app. Os 4 botões desta
         fileira compartilham o mesmo padrão de classe — corrigir só 2 deixaria a
         fileira com alturas inconsistentes entre si. -->
    <div class="flex flex-wrap gap-2 mt-4 pt-3 border-t border-line">
      ${wa
        ? `<a href="${wa}" id="cli-ficha-wa" target="_blank" rel="noopener" class="inline-flex items-center gap-1.5 min-h-11 px-3 py-2 rounded-lg bg-emerald-600/20 text-emerald-400 border border-emerald-600/40 hover:bg-emerald-600/30 text-sm"><i data-lucide="message-circle" class="w-4 h-4"></i> WhatsApp</a>`
        : `<span class="inline-flex items-center gap-1.5 min-h-11 px-3 py-2 rounded-lg bg-ink-700/40 text-slate-500 border border-line text-sm cursor-not-allowed" title="sem telefone cadastrado"><i data-lucide="message-circle" class="w-4 h-4"></i> WhatsApp indisponível</span>`}
      ${/* Plano 228: o botão "E-mail" (mailto:) saiu a pedido do operador — ninguém
            atende cliente por e-mail aqui, o canal é WhatsApp. O endereço continua
            LEGÍVEL no campo "E-mail" logo acima, então nada de informação se perdeu. */ ''}
      ${c.telefone
        ? `<button type="button" id="cli-ficha-copiar" data-tel="${esc(c.telefone)}" class="inline-flex items-center gap-1.5 min-h-11 px-3 py-2 rounded-lg bg-ink-700/60 text-slate-200 border border-line hover:border-brand-cyan text-sm"><i data-lucide="copy" class="w-4 h-4"></i> Copiar telefone</button>`
        : ''}
      ${!PODE_ACOES_BLING ? '' : Number(c.cliente_id) > 900000000
        ? `<button type="button" id="cli-ficha-editar" class="inline-flex items-center gap-1.5 min-h-11 px-3 py-2 rounded-lg bg-ink-700/60 text-slate-200 border border-line hover:border-brand-cyan text-sm"><i data-lucide="pencil" class="w-4 h-4"></i> Editar cadastro</button>`
        /* Plano 292 (T6, decisão do Loponte 24/09): antes o botão SUMIA para cliente do
           site (parecia bug de papel — não era). Agora ele fica visível, DESABILITADO,
           com o motivo em texto ao lado (não só `title`, que ninguém lê no toque). */
        : `<span class="inline-flex items-center gap-1.5 flex-wrap"><button type="button" id="cli-ficha-editar" disabled aria-describedby="cli-ficha-editar-motivo" class="inline-flex items-center gap-1.5 min-h-11 px-3 py-2 rounded-lg bg-ink-700/40 text-slate-500 border border-line text-sm cursor-not-allowed opacity-60"><i data-lucide="pencil" class="w-4 h-4"></i> Editar cadastro</button><span id="cli-ficha-editar-motivo" class="text-[11px] text-slate-500">Cliente do site: o cadastro vem da Loja Integrada — edite por lá.</span></span>`}
    </div>
    <div id="cli-ficha-contato-status"></div>`;
}

/* Plano 272 — editar o cadastro do cliente do Bling (nome, telefone, e-mail, CPF/CNPJ) direto
   da ficha. Cliente do Bling = id acima de 900000000 (BLING_ID_CLIENTE_OFFSET em
   inc/clientes_db.php); os da loja online continuam sendo editados na LI. O PUT no Bling
   sobrescreve o cadastro inteiro, então a confirmação sim/não vem antes de enviar. */
function fichaEditarHtml(c) {
  const f = (id, rot, val, tipo = 'text') => `<label class="block"><span class="text-[10px] uppercase tracking-wide text-slate-500">${rot}</span>
    <input id="fe-${id}" type="${tipo}" value="${esc(val || '')}" class="mt-1 w-full px-3 py-2 rounded-lg bg-ink-900 border border-line text-sm text-slate-100"></label>`;
  return `<form id="cli-ficha-form" class="space-y-3 text-sm">
    <h2 class="text-lg font-semibold text-white">Editar cadastro no Bling</h2>
    ${f('nome', 'Nome', c.nome)}${f('telefone', 'Telefone / WhatsApp', c.telefone, 'tel')}${f('email', 'E-mail', c.email, 'email')}${f('cpf', 'CPF / CNPJ', c.cpf || c.cnpj)}
    <p id="fe-erro" class="text-xs text-brand-red" role="alert"></p>
    <div class="flex gap-2 pt-1"><button type="submit" class="px-3 py-2 rounded-lg bg-brand-blue text-white text-sm font-semibold">Salvar no Bling</button>
    <button type="button" id="fe-cancelar" class="px-3 py-2 rounded-lg bg-ink-700/60 text-slate-200 border border-line text-sm">Cancelar</button></div></form>`;
}
function abreEdicaoFicha(c, tela) {
  const box = $('cli-ficha-box'); if (!box) return;
  box.innerHTML = fichaEditarHtml(c);
  $('fe-cancelar').onclick = () => abreFichaCliente(c.cliente_id, tela);
  $('cli-ficha-form').onsubmit = async (e) => {
    e.preventDefault();
    const body = { action: 'editar_cliente', cliente_id: c.cliente_id, nome: $('fe-nome').value.trim(), telefone: $('fe-telefone').value.trim(),
                   email: $('fe-email').value.trim(), cpf: $('fe-cpf').value.trim(), csrf: window.__CSRF };
    if (!await confirmarAcao({ titulo: 'Salvar cliente no Bling?', texto: `Salva as alterações de “${body.nome}” no cadastro do Bling.` })) return;
    const erro = $('fe-erro'); erro.textContent = '';
    try {
      const r = await fetch('api/pedido_acoes.php', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
      const j = await r.json().catch(() => ({}));
      if (r.status === 401) return location.href = 'login.php';
      if (!r.ok || !j.ok) throw new Error(j.message || 'O Bling recusou a alteração.');
      CLI_FICHA_CACHE[c.cliente_id] = { ...c, ...j.cliente };
      abreFichaCliente(c.cliente_id, tela);
      if (document.querySelector('.cli-row')) fetchClientes(); else if (document.querySelector('.cont-row')) fetchContato();   // a linha da tabela mostra o nome novo
    } catch (err) { erro.textContent = err.message; }
  };
}

/* Abre a ficha do cliente `id` num modal (fecha com ✕, clique no fundo ou Esc —
   nunca diálogos nativos). Chamada pelo ícone da tabela (Passo 4) e, nos
   próximos planos, pelas abas de Sugestões/Leads. */
async function abreFichaCliente(id, tela) {
  const cid = Number(id);
  if (!cid) return;
  tela = CONTATOS_TELAS.includes(tela) ? tela : 'clientes';   // qual tela pediu a ficha (Plano 236, registro do clique de WhatsApp)
  fechaFichaCliente();   // não empilha modal se já tinha um aberto
  const shell = document.createElement('div');
  shell.id = 'cli-ficha-modal';
  shell.className = 'fixed inset-0 z-50 flex items-center justify-center bg-black/60 px-4';
  shell.setAttribute('role', 'dialog');
  shell.setAttribute('aria-modal', 'true');
  shell.innerHTML = `<div id="cli-ficha-box" class="bg-ink-800 border border-line rounded-xl p-4 w-full max-w-md max-h-[85vh] overflow-y-auto"><p class="text-sm text-slate-400 py-6 text-center">Carregando…</p></div>`;
  document.body.appendChild(shell);
  shell.addEventListener('click', (e) => { if (e.target === shell) fechaFichaCliente(); });
  CLI_FICHA_ESC_HANDLER = (e) => { if (e.key === 'Escape') fechaFichaCliente(); };
  document.addEventListener('keydown', CLI_FICHA_ESC_HANDLER);

  let c = CLI_FICHA_CACHE[cid];
  if (!c) {
    const j = await fetch('api/clientes.php?ficha=' + cid, { cache: 'no-store' }).then((r) => r.json()).catch(() => null);
    if (!$('cli-ficha-modal')) return;   // fechado enquanto a busca corria
    if (!j || j.ok === false) {
      const box = $('cli-ficha-box');
      if (box) box.innerHTML = '<p class="text-sm text-brand-red py-6 text-center">Não consegui carregar a ficha deste cliente agora.</p>';
      return;
    }
    c = j.cliente;
    CLI_FICHA_CACHE[cid] = c;
  }
  const box = $('cli-ficha-box');
  if (!box) return;   // modal fechado enquanto a busca corria
  box.innerHTML = fichaClienteHtml(c);
  lucide.createIcons();
  const fechar = $('cli-ficha-fechar');
  if (fechar) { fechar.addEventListener('click', fechaFichaCliente); fechar.focus(); }
  const editar = $('cli-ficha-editar');
  if (editar) editar.addEventListener('click', () => abreEdicaoFicha(c, tela));
  const copiar = $('cli-ficha-copiar');
  if (copiar) copiar.addEventListener('click', () => {
    (navigator.clipboard?.writeText(copiar.dataset.tel) || Promise.reject()).then(() => flash(copiar, true)).catch(() => {});
  });
  // Plano 236: grava o contato ao clicar no WhatsApp da ficha — sem preventDefault, o link abre normal.
  const waBtn = $('cli-ficha-wa');
  if (waBtn) waBtn.addEventListener('click', () => {
    registrarContatoWhatsapp({ cliente_id: cid, cliente_nome: c.nome, telefone: c.telefone, tela });
  });
  // Estado de quem já chamou — busca à parte, não atrasa a ficha em si.
  atualizaFichaContatoStatus(cid);
}

// Busca+desenha o aviso de contato da ficha modal, e religa os botões "desfazer" —
// mesma função chamada na abertura da ficha e de novo depois de um desfazer com sucesso.
function atualizaFichaContatoStatus(cid) {
  carregarStatusContato([cid]).then((status) => {
    const st = $('cli-ficha-contato-status');
    if (!st) return;   // modal fechado (ou trocado) enquanto a busca corria
    st.innerHTML = contatoStatusHtml(status[String(cid)] || [], cid);
    bindDesfazerBotoes(st, () => atualizaFichaContatoStatus(cid));
  });
}

/* ---------- helpers ---------- */
// gesTag foi para app-shared.js no plano 159: passou a ser usado por duas telas
// (Gestão e a nova página Metas), e helper com dois donos não mora em nenhum deles.
// nome "CAMISETA X Tamanho:P" → "CAMISETA X" (nome do pai)
function baseName(nome) { return String(nome || '').replace(/\s*Tamanho:.*$/i, '').trim(); }
// nome utilizável (lista vem com nome vazio em variações)
function prodNome(o) {
  const n = baseName(o.nome);
  if (n) return n;
  const ap = (o.apelido || '').replace(/^\//, '').replace(/-/g, ' ').trim();
  return ap || o.sku || ('produto ' + o.id);
}
// SKU base: tira o sufixo de grade (-p, -m, -gg, -xg, -pp…)
function baseSku(sku) { return String(sku || '').replace(/-[a-z0-9]{1,3}$/i, ''); }
// rótulo de tamanho da variação (do nome "Tamanho:X" ou do sufixo do sku)
function sizeLabel(o) {
  const m = String(o.nome || '').match(/Tamanho:\s*(.+)$/i);
  if (m) return m[1].trim();
  const s = String(o.sku || ''); const i = s.lastIndexOf('-');
  return i >= 0 ? s.slice(i + 1).toUpperCase() : '—';
}
function qtdDe(o) { const q = o.quantidade_disponivel != null ? o.quantidade_disponivel : (o.estoque_quantidade != null ? o.estoque_quantidade : o.quantidade); return q != null ? q : null; }

function postWrite(body) {
  // funil único de escrita — todo write da página passa por aqui (guard num lugar só; Plano 032 refina a UI)
  if (GES_RO) {
    // Plano 258: "admin/loja" não existe mais (255) — o painel é espelho da Loja Integrada.
    alert('Seu papel é somente leitura — alterações de produto são feitas na própria Loja Integrada.');
    return Promise.resolve({ ok: false, error: 'somente leitura', status: 403 });
  }
  return fetch('api/loja_write.php', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...body, csrf: window.__CSRF }) })
    .then((r) => r.json()).catch(() => null);
}
async function lojaProxy(path) {
  const r = await fetch('api/loja_proxy.php?path=' + encodeURIComponent(path), { cache: 'no-store' });
  return r.json();
}
function flash(node, ok) {
  node.style.transition = 'background .4s';
  node.style.background = ok ? 'rgba(16,185,129,.18)' : 'rgba(239,68,68,.18)';
  setTimeout(() => { node.style.background = ''; }, 1200);
}
// busca um produto pelo SKU exato (a LI não filtra por nome)
async function produtoPorSku(sku) {
  const j = await lojaProxy('produto/?sku=' + encodeURIComponent(sku) + '&limit=1');
  return (j && j.data && j.data.objects && j.data.objects[0]) || null;
}
function idxToEstoqueParent(e) {
  return { baseSku: baseSku(e.sku) || e.sku, nome: e.nome, sku: e.sku, filhosSnap: [{ produto_id: String(e.id), sku: e.sku, nome: e.nome, estoque: null }] };
}
/* Ícone de link do produto (pedido do operador, 27/07): ATIVO abre a página no SITE,
   INATIVO abre o cadastro na LI. Quem DECIDE é o servidor (`produto_link()` em inc/util.php)
   e manda pronto em `link`; sem ele cai no cadastro da LI, como era antes.
   Ícone SEPARADO em vez de linkar o nome de propósito: o nome é o botão que EXPANDE o estoque
   por tamanho, e transformá-lo em link mataria essa função. Mesmo idioma do link de cliente. */
function prodLinkIcone(p) {
  const href = (p && p.link) || (/^\d+$/.test(String(p && p.produto_id || ''))
    ? `${LI_BASE}/catalogo/produto/${p.produto_id}/editar` : null);
  if (!href) return '';
  const titulo = p.ativo ? 'Abrir no site' : 'Abrir cadastro na Loja Integrada';
  return `<a href="${href}" target="_blank" rel="noopener noreferrer" title="${titulo}"
    class="shrink-0 p-1 rounded hover:bg-ink-700/40" aria-label="${titulo}"
    ><i data-lucide="external-link" class="w-3.5 h-3.5 text-slate-500 hover:text-brand-cyan"></i></a>`;
}

/* Índice de produtos: prefere a tabela do host (Webhook Produtos, tempo real) ao
   `produtos_index` do snapshot, que o próprio comentário acima descreve como velho.
   Formato é drop-in: as linhas trazem {id, nome, sku, ativo} com os mesmos nomes.
   `incluir_inativo=1` porque esta aba MOSTRA o status — filtrar inativo aqui esconderia
   produto da busca. Falha = fica com o snapshot, sem quebrar a aba. (Plano 152) */
let INDICE_VIVO = false;
async function sobreporIndiceVivo() {
  try {
    // ?indice=1 = modo enxuto (4 campos, só produto principal, mesma faxina do
    // produtos_index). Sem ele o endpoint devolvia 15.294 linhas × 14 campos = 4,36 MB
    // por carregamento de página; com ele são 260 KB.
    const r = await fetch('api/produtos.php?indice=1&incluir_inativo=1', { cache: 'no-store' });
    if (!r.ok) return;
    const j = await r.json();
    if (!j || !j.ok || !Array.isArray(j.produtos) || !j.produtos.length) return;
    if (!LOJA) LOJA = { status: 'ok' };
    LOJA.produtos_index = j.produtos;
    LOJA.produtos_index_fonte = { fonte: j.fonte, generated_at: j.generated_at };
    INDICE_VIVO = true;
    /* O selo de frescor tem que medir a fonte QUE ESTÁ EM USO. Deixar o LOJA_MTIME do
       snapshot aqui faria o painel anunciar "catálogo de 3d atrás" com índice de tempo
       real na tela — mentira na direção pior (o operador desconfia de dado bom). */
    const t = j.generated_at ? Date.parse(j.generated_at) : 0;
    if (t) LOJA_MTIME = t;
  } catch (_) { /* fica com o snapshot */ }
}
/* Variações (filhos) de um produto-pai. Plano 225: as duas leituras de cada filho saem
   JUNTAS. Elas nunca dependeram uma da outra — o id do estoque vem da própria URI do
   filho, não da resposta do produto — mas o código esperava TODOS os `produto/` voltarem
   para só então pedir os `produto_estoque/`. Com 7 tamanhos, o filho mais lento da 1ª
   camada segurava as 7 chamadas da 2ª. Nada muda em quantidade de requisições nem na
   fonte do número: `produto_estoque` continua mandando, e `qtdDe(o)` segue como fallback
   de quando ele falha. */
async function fetchVariacoes(parentObj) {
  const uris = (parentObj && parentObj.filhos) || [];
  const res = await Promise.all(uris.map((uri) => {
    const id = String(uri).split('/').filter(Boolean).pop();
    const pProduto = lojaProxy('produto/' + id).then((j) => (j && j.data) || null).catch(() => null);
    const pEstoque = lojaProxy('produto_estoque/' + id).then((j) => (j && j.data) || null).catch(() => null);
    return Promise.all([pProduto, pEstoque]).then(([o, e]) => (o ? { ...o, _qtd: e ? qtdDe(e) : qtdDe(o) } : null));
  }));
  return res.filter(Boolean);
}

async function boot() {
  // Plano 255: página de UMA aba (clientes.php) é link direto no menu — a chave ativa é a
  // da PÁGINA, sem ':aba' (mesma regra do nav_script em inc/guard.php).
  // Plano 257: a chave é SEMPRE `pagina:aba` — nav_script agora usa a mesma forma
  // também no item colapsado (página de uma aba só). Antes as duas formas divergiam
  // e o item de clientes.php nunca acendia como ativo.
  buildTopNav(GES_PAGINA + ':' + GES_TAB);
  bindShellControls();
  applyTheme(currentTheme(), false);
  loadIdentity();
  try {
    const r = await fetch('api/data.php?f=loja', { cache: 'no-store' });
    if (r.ok) { LOJA = await r.json(); LOJA_MTIME = Number(r.headers.get('X-Snapshot-Mtime') || 0) * 1000; }
  } catch (_) {}
  await sobreporIndiceVivo();
  scaffold();
  renderTab();
  lucide.createIcons();
}

// Plano 117: a aba ativa agora é marcada na SIDEBAR (buildTopNav), não em botões do topo.
function setGesTab(k) {
  GES_TAB = k;
  renderTab();
}

function scaffold() {
  $('content').innerHTML = `<div id="ges-body" class="mt-2"></div>`;
}
function renderTab() {
  if (GES_TAB === 'clientes') return renderClientes();
  // Planos 223/224: as duas listas de contato dividem o mesmo render — a diferença
  // entre elas é a coluna e o chip, não a estrutura.
  if (GES_TAB === 'sugestoes') return renderContato('sugestoes');
  if (GES_TAB === 'leads') return renderContato('leads');
  if (GES_TAB === 'trafego') return renderTrafego();
  if (GES_TAB === 'produtos') return renderProdutos();
  if (GES_TAB === 'financeiro') return renderFinanceiro();
  if (GES_TAB === 'processos') return renderProcessos();
}

/* METAS saiu daqui no plano 159 (2026-08-03): virou a página metas.php +
   app-metas.js, no estilo do Processos. Cupons foi junto, porque era sub-aba de
   Metas. NÃO recrie aqui — seriam duas telas com o mesmo localStorage de meta
   anual (`emaus-meta-anual`), divergindo sem ninguém perceber. */

/* ====================== SUGESTÃO POR CORRELAÇÃO (Plano 189) — api/correlacao.php.
   Usada em DOIS pontos de entrada (o operador descreveu os dois na reunião de
   2026-08-06): a aba Produtos ("quem comprou este também levou", 4a) e o
   drilldown de cliente na aba Clientes ("sugestões para este cliente", 4b).
   Sem IA: a associação sai de SQL (lift = P(Y|X)/P(Y), com piso duplo). ====================== */
const CORRELACAO_NOTA = 'Sugestão por correlação de compra: quem levou esta peça levou aquela com mais frequência que a média. Não considera preço nem estampa.';

/* ====================== CLIENTES & VENDAS (Plano 062) — banco local (api/clientes.php), ao vivo, com drilldown ======================
   Fusão de Clientes+Vendas (reunião 2026-07-08): clique no cliente expande os pedidos dele
   (número+data); clique num pedido expande os itens. Nada filtra localmente — cada mudança de
   filtro/página/ordenação chama fetchClientes() no servidor (banco local SQLite, Plano 060/061). */
/* Plano 185: era um booleano só de atacado. Virou público de 3 valores porque o
   operador pediu "top 20 de varejo" e "inativos de varejo, não de atacado" —
   varejo deixou de ser "o que sobra" e virou recorte de primeira classe. */
let CLI_PUBLICO = 'todos';        // 'todos' | 'varejo' | 'atacado'
let CLI_TOTAIS = null;            // agregados do recorte, vindos do endpoint (plano 160)
let CLI_INATIVO = false;          // filtro independente — compõe com qualquer recorte
let CLI_BUSCA = '';               // nome, e-mail OU número de pedido (reunião 2026-07-08)
let CLI_JAN = '';                 // preset ativo (plano 155). '' = nenhum = período COMPLETO,
                                  // que é o estado inicial certo: a lista de clientes é histórica.
let CLI_DE = null;                // 'YYYY-MM-DD' ou null (null = usa o mínimo disponível)
let CLI_ATE = null;               // idem, teto
let CLI_SORT = { key: 'ultima_compra', dir: -1 };   // default: mais recente primeiro (Plano 066); reusa a FORMA do helper de app-shared.js
/* Plano 292 (T2) — ordenação LOCAL da tabela interna de pedidos (pedidosDoClienteHtml):
   a lista já está inteira no CLI_PEDIDOS_CACHE (sem refetch), então um clique no th só
   reordena em memória e redesenha. Estado GLOBAL (não um por cliente aberto): só existe
   UM cliente expandido por vez no app inteiro — CLI_EXPANDED/CONT_EXPANDED e
   CLI_PED_EXPANDED/CONT_PED_EXPANDED já são valores únicos, nunca um Set/Map — um
   estado por tabela seguiria a mesma forma sem ganhar nada, e ainda precisaria ser
   limpo toda vez que o cliente aberto trocasse. Compartilhado entre Clientes & Vendas
   e Sugestões/Leads (drawContato) de propósito: as duas telas usam a MESMA função
   pedidosDoClienteHtml e o mesmo cache. */
let PED_HIST_SORT = { key: 'data', dir: -1 };
/** chave numérica (ms) da data, normalizando os 4 formatos que `data_criacao` mistura
    (ver o comentário do SQL em api/clientes.php `pedidos_de`): corta microssegundos e
    trata "YYYY-MM-DD" sem hora como meia-noite daquele dia. NUNCA usa Date.parse direto
    no valor cru — alguns motores rejeitam o formato com microssegundos. */
function pedHistDataChave(iso) {
  let s = String(iso || '').slice(0, 19);
  if (s.length === 10) s += 'T00:00:00';
  const t = Date.parse(s);
  return Number.isNaN(t) ? 0 : t;
}
/** parte numérica do número do pedido, SÓ para ordenar (separa o prefixo "B" do OFF) —
    o valor exibido nunca passa por isto. `numero` é TEXTO; nunca `Number(numero)` direto
    (pedido do site sem prefixo já é número puro, mas "B60592" viraria NaN). */
function pedHistNumeroChave(numero) {
  const m = String(numero || '').match(/^[A-Za-z]?(\d+)$/);
  return m ? Number(m[1]) : 0;
}
/** ordena uma cópia de `pedidos` pela chave de PED_HIST_SORT; nunca muta o array/cache.
    key===null (3º clique, "limpa") devolve a ordem que chegou — a do servidor, já por
    data real (T1). */
function ordenarPedidosHist(pedidos, sort) {
  const key = sort && sort.key;
  if (!key) return pedidos;
  const dir = sort.dir === 1 ? 1 : -1;
  const CHAVES = {
    data: (p) => pedHistDataChave(p.data_criacao),
    numero: (p) => pedHistNumeroChave(p.numero),
    situacao: (p) => String(p.situacao || ''),
    total: (p) => Number(p.valor_total) || 0,
  };
  const chave = CHAVES[key];
  if (!chave) return pedidos;
  const out = pedidos.slice();
  out.sort((a, b) => {
    if (key === 'situacao') return dir * chave(a).localeCompare(chave(b), 'pt-BR');
    const va = chave(a); const vb = chave(b);
    return dir * (va < vb ? -1 : va > vb ? 1 : 0);
  });
  return out;
}

/* Plano 294 — "Vendas OFF": a linha do cliente já mostra só o balcão (correção
   Todos+OFF, #146), mas os títulos não avisavam. Com CLI_CANAL==='off' os rótulos de
   "Última compra"/"Sem comprar" ganham "no balcão", e uma nota abaixo da data avisa
   quando a compra do SITE (api/clientes.php manda `ultima_compra_site` só nesse canal)
   é mais recente que a do balcão. */
function rotUltimaCompra() { return CLI_CANAL === 'off' ? 'Última compra no balcão' : 'Última compra'; }
function rotSemComprar() { return CLI_CANAL === 'off' ? 'Sem comprar no balcão' : 'Sem comprar'; }
/** "DD/MM" (ou "DD/MM/AAAA" se o ano não for o corrente) — mais curto que dmy() de
    propósito: é uma NOTA, não o dado principal da coluna. */
function dmCurto(iso) {
  const m = String(iso || '').slice(0, 10).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return '—';
  return Number(m[1]) === new Date().getFullYear() ? `${m[3]}/${m[2]}` : `${m[3]}/${m[2]}/${m[1]}`;
}
/** nota "última no site: DD/MM" — só em OFF, só quando o site é de fato MAIS RECENTE que
    o balcão (comparação por data normalizada, nunca string crua — pedHistDataChave() é
    o mesmo normalizador do Plano 292 T1/T2, corta microssegundos e trata data sem hora
    como meia-noite). Sem `ultima_compra_site` (site nunca comprou, ou canal !== 'off'):
    nada. */
function notaUltimaSiteHtml(c) {
  if (CLI_CANAL !== 'off' || !c.ultima_compra_site) return '';
  if (pedHistDataChave(c.ultima_compra_site) <= pedHistDataChave(c.ultima_compra)) return '';
  return `<span class="block text-[11px] text-slate-500">última no site: ${dmCurto(c.ultima_compra_site)}</span>`;
}

let CLI_PER = 25;
let CLI_PAGE = 1;
let CLI_RANGE = { min: null, max: null };   // preenchido pelo 1º fetch (limites reais do banco)
let CLI_ROWS = [];
let CLI_TOTAL = 0;
let CLI_LOADING = false;
let CLI_FETCH_SEQ = 0;            // descarta resposta desatualizada (2 fetches em voo, o mais novo vence)
let CLI_EXPANDED = null;          // cliente_id com os pedidos abertos (só 1 por vez)
let CLI_PED_EXPANDED = null;      // número do pedido aberto DENTRO do cliente expandido (só 1 por vez)
const CLI_PEDIDOS_CACHE = new Map();   // cliente_id -> pedidos[] já buscados (evita refetch ao reabrir)
const CLI_SUG_CACHE = new Map();  // cliente_id -> resposta de api/correlacao.php?cliente= (Plano 189, mesmo idioma do cache acima)
/* Plano 207: quem falhou na ÚLTIMA tentativa. Separado dos caches acima de propósito —
   o cache guarda resposta BOA (e por isso nunca mais é buscada), este Set guarda o
   fracasso (e é limpo a cada nova tentativa, por isso reabrir a linha tenta de novo).
   Sem ele, "não cachear o erro" faria a tela ficar em "Carregando…" para sempre, que é
   só uma mentira diferente. */
const CLI_PEDIDOS_ERRO = new Set();   // cliente_id cuja última busca de pedidos falhou
const CLI_SUG_ERRO = new Set();       // idem, sugestões
let CLI_WEBHOOK = null;           // { ultimo, total } do webhook — frescor ao vivo (Plano 096)
let _cliBuscaTimer = null;

/* Plano 186 — entrada por geografia (reunião 2026-08-06: "quem são os clientes
   do estado/cidade", não vive só na página Metas). */
let LOC_ROWS = [];          // linhas do nível corrente (estados ou cidades)
let LOC_UF_ABERTA = null;   // UF expandida — só uma por vez, idioma de CLI_EXPANDED
let LOC_CIDADES = [];       // cidades da UF aberta
let LOC_SEQ = 0;            // Plano 207: descarta resposta desatualizada — mesmo idioma de CLI_FETCH_SEQ (linha 246)
/* Plano 221: a seção "Filtros por localização" nasce FECHADA e só busca quando abre.
   `LOC_CARREGADO` evita refazer a consulta a cada abre/fecha; a troca de período o
   invalida, para não mostrar número velho sob rótulo novo.
   `LOC_ABERTO` guarda o estado do <details> porque `open` é estado do DOM e
   renderClientes() reescreve o innerHTML — sem isso a seção fecharia sozinha ao
   redesenhar (foi exatamente o defeito que o plano 217 pegou na aba Tráfego). */
let LOC_CARREGADO = false;
let LOC_ABERTO = false;
let CLI_UF = null;          // filtro geográfico aplicado À LISTA
let CLI_CIDADE = null;

/* Plano 236 — "Vendas OFF" (loja física, Bling): canal é dimensão INDEPENDENTE de
   Público/Inativo, mesmo idioma do backend (api/clientes.php). Com canal='off',
   `CLI_VENDEDOR` filtra por quem vendeu — nomes fixos porque o endpoint de lista
   não devolve um catálogo de vendedores (só os dois hoje: Alan e Larissa).
   Correção Todos+OFF (22/09/2026) — o Plano 253 tinha tornado site/loja física
   EXCLUSIVOS aqui ('todos' nunca aparecia), e isso escondia cliente só-OFF da lista
   e apagava os pedidos OFF do histórico de cliente misto (site+loja física): o
   chip desligado mostrava só o site, nunca os dois juntos. Chip desligado agora é
   'todos' (site + loja física juntos); ligado continua sendo só a loja física. */
let CLI_CANAL = 'todos';    // 'todos' | 'off' — 'site' sozinho não é mais alcançável desta aba
let CLI_VENDEDOR = null;    // nome exato do Bling — só tem efeito com canal='off'
let CLI_OFF_TIPO = '';      // '' | 'fisica' | 'link' — Plano 272, só tem efeito com canal='off'
const VENDEDORES_OFF = ['Larissa Cardozo', 'Alan Vinicius Pereira Silva'];
let CLI_LETRA = null;       // 'A'..'Z' — faixa alfabética acima da tabela
let CLI_STATUS = {};        // cliente_id (string) -> [{vendedor_nome,primeiro_em}], batch por página (Plano 236)

async function fetchClientes() {
  const seq = ++CLI_FETCH_SEQ;
  CLI_LOADING = true;
  CLI_EXPANDED = null; CLI_PED_EXPANDED = null;   // toda busca/filtro novo fecha qualquer drilldown aberto
  drawClientesTable();
  const qs = new URLSearchParams({
    recorte: 'lista',
    publico: CLI_PUBLICO,
    sort: CLI_SORT.key || 'ultima_compra',
    dir: CLI_SORT.dir === 1 ? 'asc' : 'desc',
    per: String(CLI_PER),
    page: String(CLI_PAGE),
  });
  if (CLI_INATIVO) qs.set('inativo', '1');
  if (CLI_BUSCA) qs.set('busca', CLI_BUSCA);
  if (CLI_DE) qs.set('de', CLI_DE);
  if (CLI_ATE) qs.set('ate', CLI_ATE);
  if (CLI_UF) qs.set('uf', CLI_UF);
  if (CLI_CIDADE) qs.set('cidade', CLI_CIDADE);
  qs.set('canal', CLI_CANAL);                                      // Correção Todos+OFF: sempre todos ou off
  if (CLI_CANAL === 'off' && CLI_VENDEDOR) qs.set('vendedor', CLI_VENDEDOR);
  if (CLI_CANAL === 'off' && CLI_OFF_TIPO) qs.set('off_tipo', CLI_OFF_TIPO);
  if (CLI_LETRA) qs.set('letra', CLI_LETRA);
  let j = null;
  try {
    const r = await fetch('api/clientes.php?' + qs.toString(), { cache: 'no-store' });
    j = await r.json();
  } catch (_) { j = null; }
  if (seq !== CLI_FETCH_SEQ) return;   // uma busca mais nova já foi disparada — descarta esta resposta
  CLI_LOADING = false;
  if (!j || j.ok === false) {
    CLI_ROWS = []; CLI_TOTAL = 0;
    drawClientesTable(j && j.status === 'awaiting' ? 'awaiting' : 'erro');
    return;
  }
  CLI_ROWS = j.rows || [];
  CLI_TOTAL = j.total || 0;
  // Plano 206: webhook/range só vêm calculados na página 1 (api/clientes.php evita
  // varrer 70 mil linhas em toda request) — nas páginas seguintes a chave existe mas
  // vem zerada; só sobrescreve CLI_WEBHOOK quando a resposta trouxer dado de verdade.
  if (j.webhook && j.webhook.ultimo != null) CLI_WEBHOOK = j.webhook;
  CLI_TOTAIS = j.totais || null;
  const whBadge = $('cli-webhook-badge');
  if (whBadge) {
    whBadge.innerHTML = (CLI_WEBHOOK && CLI_WEBHOOK.total === 0)
      ? '<span class="text-amber-400">pedidos ao vivo via webhook · webhook ainda sem pedidos gravados</span>'
      : `pedidos ao vivo via webhook · último ${frescorBadge(CLI_WEBHOOK ? Date.parse(CLI_WEBHOOK.ultimo + 'Z') : 0, 'pedido')}`;
  }
  // Os limites reais do banco chegam no 1º fetch e viram o valor inicial do
  // Personalizado — sem eles o calendário abriria em branco.
  if (CLI_RANGE.min == null && j.range) { CLI_RANGE = j.range; desenhaCliPeriodo(); }
  // Busca por número de pedido (reunião 2026-07-08): aceita B ou só dígitos; se
  // achou exatamente 1 cliente, abre ele direto e mira no pedido que bateu —
  // "buscar o número do pedido, o nome da pessoa, porque aí vai juntar".
  if (/^[Bb]?\d+$/.test(CLI_BUSCA) && CLI_ROWS.length === 1) {
    const cid = CLI_ROWS[0].cliente_id;
    /* Número do pedido continua STRING: a coluna pedidos.numero é TEXT PRIMARY KEY.
       O termo sem B também acha o pedido OFF com B, e o destaque usa o número real. */
    const numeroAlvo = CLI_BUSCA.toUpperCase();
    CLI_EXPANDED = cid;
    fetchPedidosDeCliente(cid, CLI_CANAL).then((pedidos) => {
      const achado = pedidos.find((p) => String(p.numero).toUpperCase() === numeroAlvo
        || (/^\d+$/.test(numeroAlvo) && String(p.numero).toUpperCase() === 'B' + numeroAlvo));
      if (achado) CLI_PED_EXPANDED = String(achado.numero);
      drawClientesTable();
    });
    fetchSugestoesDeCliente(cid).then(() => drawClientesTable());   // Plano 189
  }
  drawClientesTable();
  // Plano 236: 1 chamada batch de "quem já chamou" pra página inteira — nunca 1 por linha.
  carregarStatusContato(CLI_ROWS.map((c) => c.cliente_id)).then((status) => { CLI_STATUS = status; drawClientesTable(); });
  dispararReparoEnvio();   // Plano 276 — classifica balcão × link em segundo plano
}

/* Plano 276 — a fila de "envio desconhecido" (linhas gravadas pelo webhook magro, que não
   traz `transporte`) é esvaziada AQUI, pela própria tela: sem cron e sem job no Mac, quem
   paga os GETs do Bling é quem abriu "Vendas OFF" e quer o número certo.
   UMA vez por carregamento de página (`ENVIO_REPARO_DISPARADO`), em até 8 rodadas curtas —
   o backend tem lock e orçamento de tempo próprios (clientes_db_reparar_envio). Só para
   quem já pode agir no Bling (PODE_ACOES_BLING): mídia/anúncios não dispara escrita.
   `em_andamento` = outra aba está na fila; para e deixa com ela. */
let ENVIO_REPARO_DISPARADO = false;
async function dispararReparoEnvio() {
  if (ENVIO_REPARO_DISPARADO || CLI_CANAL !== 'off' || !PODE_ACOES_BLING) return;
  ENVIO_REPARO_DISPARADO = true;
  const diz = (t) => { const el = $('cli-envio-status'); if (el) el.textContent = t; };
  diz('classificando pedidos…');
  let feitos = 0;
  for (let rodada = 0; rodada < 8; rodada++) {
    let j = null;
    try {
      const r = await fetch('api/pedido_acoes.php', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'reparar_envio', csrf: window.__CSRF }),
      });
      j = await r.json();
    } catch (_) { j = null; }
    if (!j || j.ok === false || j.em_andamento) break;
    feitos += Number(j.feitos || 0);
    const restantes = Number(j.restantes || 0);
    if (restantes <= 0) break;
    diz(`classificando pedidos… ${restantes} restantes`);
  }
  diz('');
  if (feitos > 0) fetchClientes();   // a lista da tela foi montada com o dado velho
}

// Busca (e cacheia) os pedidos+itens de UM cliente — só quando o vendedor abre a linha.
// `canal` ('todos'|'off') restringe ao canal da aba Clientes & Vendas, para o
// drilldown falar do mesmo recorte que a linha; Sugestões/Leads não passam (histórico
// completo). O cache é por cid, NÃO por canal — é ESVAZIADO ao trocar de canal ou de
// aba (ver os `CLI_PEDIDOS_CACHE.clear()`), senão o histórico ficaria preso no canal
// anterior (ex.: só site) até fechar e reabrir a linha do cliente.
async function fetchPedidosDeCliente(cid, canal = null) {
  if (CLI_PEDIDOS_CACHE.has(cid)) return CLI_PEDIDOS_CACHE.get(cid);
  CLI_PEDIDOS_ERRO.delete(cid);   // tentativa nova começa limpa
  const j = await fetch('api/clientes.php?pedidos_de=' + encodeURIComponent(cid) + (canal ? '&canal=' + encodeURIComponent(canal) : ''), { cache: 'no-store' })
    .then((r) => r.json()).catch(() => null);
  /* Plano 207: só cacheia RESPOSTA BOA. Antes, uma falha de rede gravava [] num cache
     que nunca expira, e pedidosDoClienteHtml() (linha ~756) lê `!pedidos.length` como
     "Sem pedidos registrados." — ou seja, a tela afirmava com confiança que um cliente
     de 40 pedidos não tinha nenhum, e continuava afirmando ao reabrir a linha, até o F5. */
  if (!j || !j.ok) { CLI_PEDIDOS_ERRO.add(cid); return []; }
  const pedidos = j.pedidos || [];
  CLI_PEDIDOS_CACHE.set(cid, pedidos);
  return pedidos;
}

// Busca (e cacheia) as sugestões por correlação de UM cliente (Plano 189) — mesmo
// idioma de fetchPedidosDeCliente, disparada junto no mesmo clique de abertura.
async function fetchSugestoesDeCliente(cid) {
  if (CLI_SUG_CACHE.has(cid)) return CLI_SUG_CACHE.get(cid);
  CLI_SUG_ERRO.delete(cid);
  const j = await fetch('api/correlacao.php?cliente=' + encodeURIComponent(cid), { cache: 'no-store' })
    .then((r) => r.json()).catch(() => null);
  if (!j || !j.ok) { CLI_SUG_ERRO.add(cid); return null; }   // Plano 207: erro não vira cache eterno
  CLI_SUG_CACHE.set(cid, j);
  return j;
}

// Shell da aba: calendário EM DESTAQUE + recortes (Varejo/Atacado)
// + Inativos (filtro independente) + busca única (nome/e-mail/nº pedido) +
// export. Monta uma vez; toda interação chama fetchClientes() (nunca filtra
// localmente).
function renderClientes() {
  // Plano 236: filtros novos somem/resetam ao trocar de aba — mesmo idioma do
  // CONT_FILTRO em renderContato(). Trocar de aba e voltar não deve carregar
  // "Vendas OFF" ligado escondido atrás de um filtro que ninguém está vendo.
  // Correção Todos+OFF: volta para 'todos' (o padrão desligado, site+loja física juntos);
  // o cache do drilldown é por canal.
  CLI_CANAL = 'todos'; CLI_VENDEDOR = null; CLI_OFF_TIPO = ''; CLI_LETRA = null; CLI_PEDIDOS_CACHE.clear();
  chamReset('clientes');
  $('ges-body').innerHTML = `
    <div class="card rounded-2xl p-4 mb-3">
      <div class="flex items-center gap-2 mb-2.5">
        <i data-lucide="calendar" class="w-4 h-4 text-brand-blue"></i>
        <h3 class="font-display font-semibold text-white text-sm">Período</h3>
        <span id="cli-range-hint" class="text-[12px] text-slate-500"></span>
      </div>
      <div id="cli-periodo"></div>
    </div>
    <div id="cli-totais" class="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-3"></div>
    <p id="cli-criterio" class="text-[12px] text-slate-500 -mt-1 mb-3"></p>
    <!-- Plano 221: nasce ENCOLHIDA. Ocupava a tela inteira entre os totais e a tabela
         de Clientes & Vendas, que é a que o operador usa. E a consulta que a alimenta é
         a mais lenta desta aba (ver a nota do plano 207 no onChange do período): fechada,
         ela só roda quando alguém abre — uma requisição pesada a menos no carregamento
         e a cada troca de filtro. -->
    <details id="cli-locais-det" ${LOC_ABERTO ? 'open' : ''} class="card rounded-2xl p-4 mb-3">
      <summary class="cursor-pointer flex items-center gap-2 text-sm font-display font-semibold text-white select-none">
        <i data-lucide="map-pin" class="w-4 h-4 text-brand-blue"></i>Filtros por localização
        <span class="text-[11px] text-slate-500 font-normal ml-1">clique num estado para ver as cidades, e numa cidade para filtrar os clientes abaixo</span>
      </summary>
      <div id="cli-locais" class="mt-3"></div>
    </details>
    ${chamadosBlocoHtml('clientes')}
    <div class="card rounded-2xl p-4">
      <div class="flex items-center gap-2 mb-3">
        <i data-lucide="users" class="w-4 h-4 text-brand-blue"></i>
        <h3 class="font-display font-semibold text-white text-sm">Clientes & Vendas</h3>
        <span id="cli-count" class="text-[12px] text-slate-500"></span>
      </div>
      <p class="text-[12px] text-slate-500 mb-3">Quem já comprou ao menos uma vez. Quem nunca comprou está em Leads.</p>
      <div class="flex flex-wrap gap-2 items-center mb-2">
        ${/* Plano 291: quatro filtros em duas colunas no celular. O último botão
              ficava parcialmente cortado a 390px, sem indicação de rolagem. */ ''}
        <div class="glass grid grid-cols-2 sm:inline-flex w-full sm:w-auto max-w-full p-1 rounded-xl gap-1" role="group" aria-label="Filtros">
          <button type="button" data-fil="todos"   class="cli-fil min-h-11 min-w-0 px-2 sm:px-3.5 text-sm rounded-lg cursor-pointer sm:shrink-0">Todos</button>
          <button type="button" data-fil="varejo"  class="cli-fil min-h-11 min-w-0 px-2 sm:px-3.5 text-sm rounded-lg cursor-pointer sm:shrink-0">Varejo</button>
          <button type="button" data-fil="atacado" class="cli-fil min-h-11 min-w-0 px-2 sm:px-3.5 text-sm rounded-lg cursor-pointer sm:shrink-0">Atacado</button>
          <button type="button" data-fil="inativo" class="cli-fil min-h-11 min-w-0 px-2 sm:px-3.5 text-sm rounded-lg cursor-pointer sm:shrink-0">Sem comprar há tempo</button>
        </div>
        ${/* Plano 236 — canal é dimensão INDEPENDENTE do grupo Público acima, mesmo
              padrão visual (glass + chips), mesmo idioma do backend (?canal=).
              Plano 238b — virou um chip SÓ ("Vendas OFF" liga/desliga): não tem botão
              próprio de "Todos"/"Site" nesta fileira, é o mesmo chip único.
              Correção Todos+OFF: desligado = canal='todos' (site + loja física juntos,
              não mais só o site). O backend continua aceitando canal=site
              (api/clientes.php intocado) — só não tem mais NENHUM botão desta aba que
              chegue lá; quem ainda manda 'site' é Sugestões/Leads. */ ''}
        <div class="glass inline-flex max-w-full overflow-x-auto p-1 rounded-xl gap-1" role="group" aria-label="Canal">
          <button type="button" class="cli-canal min-h-11 px-3.5 text-sm rounded-lg cursor-pointer shrink-0 whitespace-nowrap">Vendas OFF</button>
        </div>
        <input id="cli-busca" placeholder="buscar por nome, e-mail ou nº do pedido" class="flex-1 min-w-[240px] min-h-11 bg-ink-700/60 border border-line rounded-lg px-3 text-sm text-white outline-none focus:border-brand-blue">
        <button id="cli-export" class="min-h-11 cursor-pointer px-3.5 rounded-lg bg-brand-blue text-white hover:bg-brand-blue/90 text-sm">Exportar (CSV)</button>
      </div>
      <div id="cli-vendedor-row" class="flex flex-wrap gap-1.5 mb-2 hidden"></div>
      <div id="cli-letras" class="flex flex-nowrap overflow-x-auto max-w-full gap-1 mb-2" aria-label="Filtrar pela inicial do cliente"></div>
      <p id="cli-legenda" class="text-[12px] text-slate-500 mb-3"></p>
      <span id="cli-envio-status" class="text-[11px] text-slate-500"></span>
      <p id="cli-webhook-badge" class="text-[11px] text-slate-500 mb-2"></p>
      <div id="cli-local-chip" class="mb-2"></div>
      <div class="overflow-x-auto"><div id="cli-table"></div></div>
      <div id="cli-pager" class="flex flex-wrap items-center gap-1 mt-3"></div>
    </div>`;
  /* Plano 228: a seção "Top 100 — quem mais gastou" foi REMOVIDA a pedido do operador.
     A lista acima já responde a mesma pergunta e melhor: filtra por varejo/atacado e
     ordena por total gasto clicando no cabeçalho. Manter as duas era manter dois
     números para a mesma coisa — o Top ignorava os filtros de propósito e precisava de
     um aviso amarelo justamente para explicar por que discordava da lista logo acima.
     Saíram junto: fetchTop20(), pintaTop20Btns(), CLI_TOP_PUBLICO e os 4 pontos que
     chamavam o fetch. O recorte `recorte=top` do backend continua existindo e servido
     por api/clientes.php — nada mais no front o consome. */

  /* Atacado e "Sem comprar há tempo" COMPÕEM (o backend já trata `inativo` como
     filtro independente). "Todos" desliga os dois. Antes eram dois idiomas
     diferentes — um botão-interruptor sem estado "off" visível e um checkbox. */
  document.querySelectorAll('.cli-fil').forEach((b) => b.addEventListener('click', () => {
    const f = b.dataset.fil;
    if (f === 'inativo') CLI_INATIVO = !CLI_INATIVO;
    else if (f === 'todos') {
      /* Plano 207: "Todos" limpa TUDO, inclusive o chip de cidade. Antes o botão
         acendia e continuava devolvendo só a cidade filtrada — um botão escrito
         "Todos" que não devolve todos.
         Correção Todos+OFF: o botão PRINCIPAL "Todos" também é o botão que reabre
         TODOS OS CANAIS — sem isto, clicar em "Todos" limpava público/geografia mas
         deixava o operador preso dentro de "Vendas OFF" sem jeito de sair clicando
         aqui. Reset é idempotente quando o canal já era 'todos'. */
      CLI_PUBLICO = 'todos'; CLI_INATIVO = false; CLI_UF = null; CLI_CIDADE = null;
      CLI_CANAL = 'todos'; CLI_VENDEDOR = null; CLI_OFF_TIPO = ''; CLI_PEDIDOS_CACHE.clear();
    }
    else CLI_PUBLICO = (CLI_PUBLICO === f) ? 'todos' : f;   // reclicar desliga
    CLI_PAGE = 1; pintaCliCanal(); drawCliVendedor(); fetchClientes();
  }));
  pintaCliFiltros();

  // Plano 238b — chip único "Vendas OFF": clica liga (canal=off), clica de novo desliga.
  // Correção Todos+OFF: desligado volta pra 'todos' (site + loja física juntos), não mais
  // 'site' sozinho — 'todos' é o padrão real da aba agora, 'off' é o único recorte restrito.
  // Desligar sempre limpa o sub-filtro de vendedor (só faz sentido com OFF ligado); o
  // cache do drilldown esvazia porque a lista de pedidos de cada cliente muda com o canal.
  document.querySelectorAll('.cli-canal').forEach((b) => b.addEventListener('click', () => {
    CLI_CANAL = (CLI_CANAL === 'off') ? 'todos' : 'off';
    CLI_VENDEDOR = null; CLI_OFF_TIPO = ''; CLI_PEDIDOS_CACHE.clear();
    CLI_PAGE = 1; pintaCliCanal(); drawCliVendedor(); fetchClientes();
  }));
  pintaCliCanal();
  drawCliVendedor();
  drawCliLetras();

  const busca = $('cli-busca');
  busca.addEventListener('input', () => {
    clearTimeout(_cliBuscaTimer);
    _cliBuscaTimer = setTimeout(() => {
      CLI_BUSCA = busca.value.trim();
      /* Plano 207: buscar limpa o recorte geográfico. A nota da tela (linha ~493)
         promete "a busca ignora o período e acha qualquer cliente" — e o backend de
         fato isenta a BUSCA do período ($filtraLista, api/clientes.php:250), mas NÃO
         do recorte de cidade (o EXISTS de :227-232). Com "Campinas" no chip, procurar
         alguém de Porto Alegre devolvia "Nenhum cliente no filtro" embaixo de uma nota
         garantindo o contrário. Limpar aqui cumpre a promessa E dá feedback: o chip
         some da tela. */
      if (CLI_BUSCA) { CLI_UF = null; CLI_CIDADE = null; }
      CLI_PAGE = 1; fetchClientes();
    }, 300);
  });

  desenhaCliPeriodo();

  $('cli-export').addEventListener('click', exportClientesCSV);

  lucide.createIcons();
  fetchClientes();   // 1ª busca: período completo (CLI_DE/CLI_ATE ainda null)
  /* Plano 221: a busca de locais SAIU do boot. Ela é a mais lenta desta aba e rodava
     sempre, mesmo com ninguém olhando a seção — que agora nasce fechada. Passa a rodar
     no `toggle` do <details>, na primeira abertura. A guarda LOC_SEQ do plano 207
     continua valendo dentro de carregaLocaisSeAberto(). */
  { const det = $('cli-locais-det'); if (det) det.addEventListener('toggle', carregaLocaisSeAberto); }
  bindChamadosToggle('clientes');   // Plano 236
}


/* Pinta os chips e ESCREVE a legenda a partir do estado (plano 160).
   A legenda é derivada, nunca texto fixo: filtro ligado sem explicação na tela era
   metade da confusão desta aba. O critério de "Atacado" só existia num title= de
   tooltip, e "inativo" não era explicado em lugar nenhum. */
function pintaCliFiltros() {
  const ativo = {
    todos: CLI_PUBLICO === 'todos' && !CLI_INATIVO,
    varejo: CLI_PUBLICO === 'varejo', atacado: CLI_PUBLICO === 'atacado',
    inativo: CLI_INATIVO,
  };
  document.querySelectorAll('.cli-fil').forEach((b) => {
    const on = !!ativo[b.dataset.fil];
    b.classList.toggle('bg-brand-blue', on); b.classList.toggle('text-white', on);
    b.classList.toggle('font-medium', on);   b.classList.toggle('text-slate-400', !on);
    b.setAttribute('aria-pressed', String(on));
  });
  const partes = [];
  if (CLI_PUBLICO === 'atacado') partes.push('<b>Atacado</b> = levou 10 peças ou mais em um único pedido');
  if (CLI_PUBLICO === 'varejo')  partes.push('<b>Varejo</b> = nunca levou 10 peças num único pedido');
  if (CLI_INATIVO) partes.push('<b>Sem comprar há tempo</b> = 60 dias ou mais sem nenhuma compra (ignora o período escolhido, porque "inativo" é justamente a ausência de compra)');
  // Correção Todos+OFF: a legenda diz sempre em qual canal a lista está. 'todos' é o
  // padrão (site + loja física juntos); dentro de OFF, a legenda diz QUAL recorte está
  // na tela — Geral, balcão ou link de pagamento (Plano 276) — porque a regra ("houve
  // envio?") não é óbvia olhando a lista.
  if (CLI_CANAL === 'off') {
    const porVend = CLI_VENDEDOR ? `, vendido por <b>${esc(vendCurto(CLI_VENDEDOR))}</b>` : '';
    const rot = CLI_OFF_TIPO === 'fisica' ? '<b>Vendas OFF</b> = só quem comprou na loja física, fechadas no balcão'
              : CLI_OFF_TIPO === 'link'   ? '<b>Vendas OFF</b> = só quem comprou com algum vendedor, fechadas por link de pagamento'
              : '<b>Vendas OFF</b> = Geral';
    partes.push(rot + porVend);
  }
  if (CLI_CANAL === 'todos') partes.push('<b>Todos os canais</b> = site (Loja Integrada), Bling e loja física juntos · ligue o <b>Vendas OFF</b> para ver somente vendas de balcão ou links de pagamento');
  const el = $('cli-legenda');
  if (el) el.innerHTML = partes.length ? partes.join(' · ')
    : 'Clique num cliente para abrir os pedidos dele, e num pedido para ver os produtos.';
}

/* Plano 276 — o recorte por local NÃO é mais só a forma de pagamento (plano 272): é
   EVIDÊNCIA DE ENVIO no detalhe do Bling (volumes com serviço/rastreio, transportadora ou
   frete > 0) OU forma "… Link de Pagamento …". Sem nenhuma das duas = balcão. O critério
   mora inteiro no backend (api/clientes.php + bling_pedido_envio()); esta tela só rotula.
   `legendaTipo()` do 272 morreu: a legenda agora é uma frase só, montada em pintaCliFiltros(). */

// Plano 236 — chip do canal (mesmo idioma visual/pintura de pintaCliFiltros).
function pintaCliCanal() {
  document.querySelectorAll('.cli-canal').forEach((b) => {
    const on = CLI_CANAL === 'off';   // Plano 238b: chip único, só existe ligado/desligado
    b.classList.toggle('bg-brand-blue', on); b.classList.toggle('text-white', on);
    b.classList.toggle('font-medium', on);   b.classList.toggle('text-slate-400', !on);
    b.setAttribute('aria-pressed', String(on));
  });
  pintaCliFiltros();   // a legenda depende de CLI_CANAL/CLI_VENDEDOR também
}

// Segundo nível de "Vendas OFF": Todos | <vendedor> | <vendedor> — só aparece com canal='off'.
function drawCliVendedor() {
  const wrap = $('cli-vendedor-row'); if (!wrap) return;
  wrap.classList.toggle('hidden', CLI_CANAL !== 'off');
  if (CLI_CANAL !== 'off') { wrap.innerHTML = ''; return; }
  const chip = (v, rot, on) => `<button type="button" data-vend="${esc(v)}" class="cli-vend min-h-9 px-3 text-[13px] rounded-lg cursor-pointer ${on ? 'bg-brand-blue text-white font-medium' : 'text-slate-400 border border-line'}">${esc(rot)}</button>`;
  wrap.innerHTML = chip('', 'Todos', !CLI_VENDEDOR)
    + VENDEDORES_OFF.map((v) => chip(v, vendCurto(v), CLI_VENDEDOR === v)).join('')
    + `<span class="w-3"></span>` + tipoChips('cli-tipo', CLI_OFF_TIPO);
  wrap.querySelectorAll('.cli-vend').forEach((b) => b.addEventListener('click', () => {
    CLI_VENDEDOR = b.dataset.vend || null;
    CLI_PAGE = 1; drawCliVendedor(); pintaCliFiltros(); fetchClientes();
  }));
  wrap.querySelectorAll('.cli-tipo').forEach((b) => b.addEventListener('click', () => {
    CLI_OFF_TIPO = b.dataset.tipo || '';
    CLI_PAGE = 1; drawCliVendedor(); pintaCliFiltros(); fetchClientes();
  }));
}

/* Plano 272 — sub-filtro de "Vendas OFF": onde a venda foi fechada. O Bling não tem campo
   de canal; quem separa é a forma de pagamento (as "C6 Link de Pagamento …" contra todas
   as outras). Mesmo componente nos dois lados (Clientes & Vendas e Contatos) para as duas
   telas não divergirem. `cls` é a classe do listener de cada lado. */
const OFF_TIPOS = [['', 'Todos os locais'], ['fisica', 'Loja física'], ['link', 'Link de pagamento']];
function tipoChips(cls, atual) {
  return OFF_TIPOS.map(([v, rot]) => {
    const on = (atual || '') === v;
    return `<button type="button" data-tipo="${v}" class="${cls} min-h-9 px-3 text-[13px] rounded-lg cursor-pointer ${on ? 'bg-brand-violet text-white font-medium' : 'text-slate-400 border border-line'}">${esc(rot)}</button>`;
  }).join('');
}

// Faixa alfabética A–Z + "Todas", acima da tabela — combina com qualquer outro filtro/busca.
const LETRAS_AZ = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');
function drawCliLetras() {
  const el = $('cli-letras'); if (!el) return;
  // A faixa horizontal preserva os alvos de 44px sem gastar cinco linhas no celular.
  const chip = (letra, rot) => `<button type="button" data-letra="${letra}" class="cli-letra shrink-0 min-h-11 px-2.5 text-[12px] rounded-md cursor-pointer ${CLI_LETRA === letra ? 'bg-brand-blue text-white font-medium' : 'text-slate-400 hover:text-white'}">${rot}</button>`;
  el.innerHTML = chip('', 'Todas') + LETRAS_AZ.map((l) => chip(l, l)).join('');
  el.querySelectorAll('.cli-letra').forEach((b) => b.addEventListener('click', () => {
    CLI_LETRA = b.dataset.letra || null;
    CLI_PAGE = 1; drawCliLetras(); fetchClientes();
  }));
}

/* Faixa de totais do recorte (plano 160). A aba se chama "Clientes & Vendas" e o
   único agregado era "· N no filtro" — nenhum número de venda. */
function drawCliTotais() {
  const box = $('cli-totais'); if (!box) return;
  const t = CLI_TOTAIS;
  if (!t) { box.innerHTML = ''; return; }
  // Plano 240: min-w-0 no card (filho do grid grid-cols-2) + break-words no valor —
  // sem isso "R$ 12.052.612,00" vazava/cortava no celular (card RECEITA).
  const kpi = (rot, val, extra) => `<div class="card rounded-2xl p-4 min-w-0">
    <div class="text-[11px] uppercase tracking-wide text-slate-500">${esc(rot)}</div>
    <div class="text-2xl font-display font-semibold text-white tnum mt-0.5 break-words">${val}</div>
    ${extra ? `<div class="text-[12px] text-slate-500 mt-0.5">${extra}</div>` : ''}
  </div>`;
  /* A diferença entre os dois critérios só aparece quando EXISTE. Mostrar
     "R$ 0,00 aguardando" em todo carregamento seria ruído; mostrar nada quando há
     R$ 15 mil de diferença é o que confundia quem comparava com a página Metas. */
  /* Plano 241 — a diferença era rotulada INTEIRA como "aguardando pagamento", e medida no
     banco em 2026-08-18 ela é 94% dinheiro DEVOLVIDO ao cliente (R$ 93.553 de estorno em
     437 pedidos) contra R$ 6.379 realmente aguardando em 9. Dinheiro que voltou não é
     dinheiro a receber — quebrar as duas partes é o conserto do TEXTO; os números
     `receita`/`receita_paga` seguem exatamente os mesmos. */
  const dif  = (t.receita || 0) - (t.receita_paga || 0);
  const dev  = t.receita_devolvida || 0;
  const esp  = dif - dev;                       // o que sobra é o aguardando de verdade
  const parte = [];
  if (dev > 0.005) parte.push(`${brl(dev)} devolvido/estornado`);
  if (esp > 0.005) parte.push(`${brl(esp)} aguardando`);
  const notaPago = dif > 0.005
    ? [`${brl(t.receita_paga)} pagos`].concat(parte).join(' · ')
    : 'tudo pago';
  /* Plano 228 — `pedidos` agora vem sem filtro nenhum (conta cancelado e reembolsado).
     Quando há diferença, o card diz quantos desses viraram venda, senão o número
     grande sozinho responderia "quantos pedidos" e "quantas vendas" ao mesmo tempo. */
  const cancel = (t.pedidos || 0) - (t.pedidos_validos || 0);
  const notaPed = cancel > 0
    ? `${nf(t.pedidos_validos)} não cancelados · ${nf(cancel)} cancelados ou devolvidos`
    : '';
  box.innerHTML = kpi('Clientes no filtro', nf(t.clientes))
    + kpi('Pedidos', nf(t.pedidos), notaPed)
    + (VER_RECEITA ? kpi('Receita', brl(t.receita), notaPago) : '')
    + kpi('Ticket médio', brl(t.ticket));
  /* Plano 257: sem receita a nota muda junto — falar de "receita" embaixo de uma tela
     que não a mostra só confundiria quem lê. */
  const crit = $('cli-criterio');
  if (crit) crit.innerHTML = VER_RECEITA
    ? '<b>Pedidos</b> conta tudo que entrou, inclusive cancelado e devolvido. '
      + '<b>Receita</b> e <b>ticket médio</b> não: contam todo pedido não cancelado, inclusive o que ainda aguarda pagamento — '
      + 'por isso o ticket não é a receita dividida pelo número de pedidos acima. '
      + 'A página <b>Metas</b> é mais estrita ainda, conta só o que já foi pago.'
    : '<b>Pedidos</b> conta tudo que entrou, inclusive cancelado e devolvido. O <b>ticket médio</b> não: '
      + 'conta todo pedido não cancelado, inclusive o que ainda aguarda pagamento — por isso ele não é '
      + 'o total dividido pelo número de pedidos acima.';
}

/* Seletor de período (plano 155). Esta tela é a única com `limpavel`: as outras
   têm um preset natural (30 dias), esta não — a base de clientes é histórica e o
   estado inicial correto é "tudo". O ✕ é a saída depois de escolher um preset. */
function desenhaCliPeriodo() {
  const box = $('cli-periodo'); if (!box) return;
  /* Plano 160, decidido pelo operador: o período FILTRA a lista (quem comprou na
     janela), com duas exceções que o endpoint trata — busca e "sem comprar há
     tempo" ignoram o período. Ver a nota longa em api/clientes.php. */
  box.innerHTML = periodoControl({ id: 'cli', valor: CLI_JAN, limpavel: true, modo: 'exato',
    de: CLI_DE || CLI_RANGE.min, ate: CLI_ATE || CLI_RANGE.max,
    nota: CLI_JAN
      ? 'mostrando quem comprou no período · a busca ignora o período e acha qualquer cliente'
      : 'mostrando o período completo' });
  periodoBind(box, { id: 'cli', de: CLI_DE, ate: CLI_ATE, onChange: (v, r) => {
    CLI_JAN = v;
    if (!v)                  { CLI_DE = null; CLI_ATE = null; }              // ✕ -> período completo
    else if (v === 'custom') { if (!r.de || !r.ate) { desenhaCliPeriodo(); return; } CLI_DE = r.de; CLI_ATE = r.ate; }
    else                     { const [d1, d2] = ultimosNDias(parseInt(v, 10)); CLI_DE = d1; CLI_ATE = d2; }
    CLI_PAGE = 1; desenhaCliPeriodo(); fetchClientes();
    /* Plano 207: trocar o período dispara um fetchLocais novo antes do anterior voltar.
       Sem guarda, a resposta antiga podia chegar por último e deixar a tabela mostrando
       os números de 7 dias enquanto o cartão de período, a lista e os totais mostram 30 —
       e sem erro nenhum na tela. A janela é larga justamente porque esta query é lenta.
       Plano 221: com a seção FECHADA nem busca — marca como suja e a próxima abertura
       busca já com o período novo. Zerar LOC_ROWS e LOC_UF_ABERTA é o que impede a
       seção de reabrir mostrando os estados do período anterior com a cidade antiga
       ainda expandida. */
    LOC_CARREGADO = false; LOC_ROWS = []; LOC_CIDADES = []; LOC_UF_ABERTA = null;
    { const det = $('cli-locais-det');
      if (det && det.open) { const s = ++LOC_SEQ;
        fetchLocais().then((r) => { if (s === LOC_SEQ) { LOC_CARREGADO = true; LOC_ROWS = r; drawLocais(); } }); } }
  } });
  if (window.lucide) lucide.createIcons();
}


/* Plano 186. Duas chamadas rasas em vez de uma árvore inteira: a base tem 2.602
   cidades e mandar todas de uma vez seria payload maior que a página. O PERÍODO entra
   (as duas linhas de qs.set abaixo, e api/clientes.php:76-77 — deploy/test-clientes-locais.sh
   prova). O PÚBLICO não entra de propósito — esta tabela é o mapa da base, e precisa
   continuar mostrando um estado mesmo quando o filtro atual deixou a lista vazia.
   Corrigido no plano 207: a versão anterior dizia que o período NÃO entrava, o que era
   o oposto do código três linhas abaixo — e é o comentário que quem for mexer no
   recorte geográfico lê primeiro. */
async function fetchLocais(uf) {
  const qs = new URLSearchParams({ locais: '1' });
  if (uf) qs.set('estado', uf);
  if (CLI_DE) qs.set('de', CLI_DE);
  if (CLI_ATE) qs.set('ate', CLI_ATE);
  const j = await fetch('api/clientes.php?' + qs.toString(), { cache: 'no-store' })
    .then((r) => r.json()).catch(() => null);
  return (j && j.ok) ? j.linhas : [];
}

/* Plano 221: busca os locais na PRIMEIRA abertura da seção, e só nela. Chamada pelo
   evento `toggle` do <details>, que dispara ao abrir E ao fechar — daí a guarda do
   `.open`. `LOC_ABERTO` sobrevive ao redesenho; `LOC_CARREGADO` evita rebuscar a cada
   abre/fecha. A guarda LOC_SEQ (plano 207) fica: sem ela a resposta antiga pode chegar
   depois da nova e deixar números de 7 dias sob o rótulo de 30, sem erro na tela. */
function carregaLocaisSeAberto() {
  const det = $('cli-locais-det');
  if (!det) return;
  LOC_ABERTO = det.open;
  if (!det.open || LOC_CARREGADO) return;
  LOC_CARREGADO = true;
  const el = $('cli-locais');
  if (el && !LOC_ROWS.length) el.innerHTML = '<p class="text-sm text-slate-500 py-2">Carregando…</p>';
  const s = ++LOC_SEQ;
  fetchLocais().then((r) => { if (s === LOC_SEQ) { LOC_ROWS = r; drawLocais(); } });
}

/* Tabela "Por localização": nível 1 são os ESTADOS (LOC_ROWS); clicar expande as
   CIDADES daquele estado (LOC_CIDADES) numa linha inline — mesmo idioma visual
   do drilldown cliente→pedidos que já existe nesta aba
   (`<tr class="bg-ink-700/20"><td colspan="…">`). Clicar numa cidade seta o
   filtro geográfico da lista de clientes abaixo e rola até ela. */
// Plano 257: sem faturamento a tabela tem 3 colunas, não 4 — o colspan tem de saber.
const LOC_COLS = VER_RECEITA ? 4 : 3;

function drawLocais() {
  const el = $('cli-locais'); if (!el) return;
  if (!LOC_ROWS.length) { el.innerHTML = '<p class="text-sm text-slate-500 py-2">Sem dados de localização no período.</p>'; return; }
  const chevron = (aberto) => `<i data-lucide="chevron-right" class="w-3.5 h-3.5 inline text-slate-500 transition-transform ${aberto ? 'rotate-90 text-brand-blue' : ''}"></i>`;
  const linha = (r, nivel) => {
    const attrs = nivel === 'estado' ? `data-uf="${esc(r.chave)}"` : `data-uf="${esc(r.estado)}" data-cidade="${esc(r.chave)}"`;
    const cls = nivel === 'estado' ? 'loc-estado' : 'loc-cidade';
    const aberto = nivel === 'estado' && LOC_UF_ABERTA === r.chave;
    return `<tr class="${cls} border-t border-line cursor-pointer hover:bg-ink-700/30" ${attrs}>
      <td class="py-2 pr-4 text-white">${nivel === 'estado' ? chevron(aberto) + ' ' : ''}${esc(r.chave)}</td>
      <td class="py-2 pr-4 text-slate-300 tnum">${nf(r.clientes)}</td>
      <td class="py-2 pr-4 text-slate-300 tnum">${nf(r.pedidos)}</td>
      ${VER_RECEITA ? `<td class="py-2 text-slate-300 tnum whitespace-nowrap">${brl(r.receita)}</td>` : ''}</tr>`;
  };
  const body = LOC_ROWS.map((r) => {
    const row = linha(r, 'estado');
    if (LOC_UF_ABERTA !== r.chave) return row;
    const cidadesBody = LOC_CIDADES.length
      ? LOC_CIDADES.map((c) => linha(c, 'cidade')).join('')
      : `<tr><td colspan="${LOC_COLS}" class="py-2 text-slate-500 text-sm">Carregando…</td></tr>`;
    return row + `<tr class="bg-ink-700/20"><td colspan="${LOC_COLS}" class="px-3 pb-2 pt-1">
      <table class="w-full text-sm"><tbody>${cidadesBody}</tbody></table>
    </td></tr>`;
  }).join('');
  el.innerHTML = `<div class="overflow-x-auto"><table class="w-full text-sm">
    <thead><tr class="text-left text-[11px] uppercase tracking-wide text-slate-500">
      <th class="pb-2 pr-4 font-medium">Estado</th><th class="pb-2 pr-4 font-medium">Clientes</th>
      <th class="pb-2 pr-4 font-medium">Pedidos</th>${VER_RECEITA ? '<th class="pb-2 font-medium">Faturamento</th>' : ''}</tr></thead>
    <tbody>${body}</tbody></table></div>`;
  el.querySelectorAll('.loc-estado').forEach((tr) => tr.addEventListener('click', () => {
    const uf = tr.dataset.uf;
    if (LOC_UF_ABERTA === uf) { LOC_UF_ABERTA = null; LOC_CIDADES = []; drawLocais(); return; }
    LOC_UF_ABERTA = uf; LOC_CIDADES = []; drawLocais();
    fetchLocais(uf).then((rows) => { if (LOC_UF_ABERTA === uf) { LOC_CIDADES = rows; drawLocais(); } });
  }));
  el.querySelectorAll('.loc-cidade').forEach((tr) => tr.addEventListener('click', (e) => {
    e.stopPropagation();
    CLI_UF = tr.dataset.uf; CLI_CIDADE = tr.dataset.cidade;
    CLI_PAGE = 1; fetchClientes();
    const tbl = $('cli-table'); if (tbl) tbl.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }));
  lucide.createIcons();
}

// Chip removível do filtro geográfico aplicado à lista (Plano 186) — acima da
// tabela de clientes, derivado do estado, nunca texto fixo.
function drawCliLocalChip() {
  const el = $('cli-local-chip'); if (!el) return;
  /* Sem esc() aqui: gesTag() já escapa o texto internamente (app-shared.js).
     Escapar duas vezes fazia "Santa Bárbara D'Oeste" — 88 pedidos na base —
     aparecer como "Santa Bárbara D&#39;Oeste" na tela. */
  const chipLocal = (CLI_UF || CLI_CIDADE)
    ? `<button id="cli-local-limpar" class="cursor-pointer" title="Remover o filtro de local">
         ${gesTag(`${CLI_CIDADE || CLI_UF} ✕`, C.blue)}</button>`
    : '';
  el.innerHTML = chipLocal;
  const btn = $('cli-local-limpar');
  if (btn) btn.addEventListener('click', () => {
    CLI_UF = null; CLI_CIDADE = null; CLI_PAGE = 1; fetchClientes();
  });
}

// Redesenha SÓ tabela+pager+contagem (o shell/calendário/botões já estão montados).
// `estado`: undefined (normal) | 'awaiting' | 'erro'.
function drawClientesTable(estado) {
  const hint = $('cli-range-hint');
  if (hint && CLI_RANGE.min) hint.textContent = `· dados de ${dmy(CLI_RANGE.min)} até ${dmy(CLI_RANGE.max)}`;
  if ($('cli-count')) $('cli-count').textContent = CLI_LOADING ? '· carregando…' : `· ${nf(CLI_TOTAL)} no filtro`;

  drawCliTotais();
  drawCliLocalChip();

  const tbl = $('cli-table');
  /* Plano 207: todo render começa limpo. Sem isto, o esmaecimento aplicado no render
     anterior sobrevive nos caminhos que dão `return` antes de chegar na atribuição lá
     embaixo — "Nenhum cliente no filtro.", "Carregando…" e a mensagem de erro ficariam
     a 45% de opacidade para sempre. Só o caminho "tem linhas antigas E está carregando"
     esmaece de verdade. */
  tbl.style.opacity = '';
  tbl.style.pointerEvents = '';
  if (estado === 'awaiting') { tbl.innerHTML = '<p class="text-sm text-slate-500 py-3">Banco de clientes ainda não publicado no servidor.</p>'; if ($('cli-pager')) $('cli-pager').innerHTML = ''; return; }
  if (estado === 'erro')     { tbl.innerHTML = '<p class="text-sm text-brand-red py-3">Não consegui carregar os clientes agora.</p>'; if ($('cli-pager')) $('cli-pager').innerHTML = ''; return; }
  if (CLI_LOADING && !CLI_ROWS.length) { tbl.innerHTML = '<p class="text-sm text-slate-500 py-3">Carregando…</p>'; return; }
  if (!CLI_ROWS.length) { tbl.innerHTML = '<p class="text-sm text-slate-500 py-3">Nenhum cliente no filtro.</p>'; if ($('cli-pager')) $('cli-pager').innerHTML = ''; return; }

  const podeVerFicha = (temPapel('admin') || temPapel('gestor') || temPapel('vendedor'));   // Plano 236/255: vendedor precisa da ficha p/ chamar no WhatsApp — backend (api/clientes.php?ficha=) libera os mesmos papéis
  // tipoTag/diasTxt agora são módulo (Plano 220) — mesma cópia usada pelo ranking "quem mais gastou".
  // chevron de disclosure (Plano 066): gira 90° quando a linha está aberta.
  const chevron = (aberto) => `<i data-lucide="chevron-right" class="w-3.5 h-3.5 inline text-slate-500 transition-transform ${aberto ? 'rotate-90 text-brand-blue' : ''}"></i>`;
  /* Plano 222: este ícone abria o cliente no admin da Loja Integrada. Agora abre a
     ficha AQUI — os dados (telefone, endereço) já estão no nosso banco, e sair do
     painel para ver um telefone era o pedido do operador em 2026-08-12.
     A regra de papel é a mesma de antes (admin/loja) e o backend também a checa. */
  /* Plano 228 — o e-mail saiu de baixo do nome e deu lugar a este atalho. Motivos:
     o e-mail é PII exposta em toda linha da listagem e não era clicável para nada;
     o crachá sozinho era um alvo de 14px sem rótulo, que ninguém adivinhava. Agora
     ícone e texto são UM alvo só, e o e-mail continua disponível dentro da ficha.
     Para quem não pode ver ficha (nem admin nem loja) não sobra nada — é o certo:
     esse papel nunca deveria estar lendo PII na listagem. */
  const fichaDe = (c) => podeVerFicha
    ? `<button type="button" class="cli-ficha inline-flex items-center gap-1 py-0.5 text-[11px] text-slate-500 hover:text-brand-cyan cursor-pointer" data-cid="${c.cliente_id}" aria-label="Ver informações de ${esc(c.nome || 'cliente')}" title="Ver informações do cliente"><i data-lucide="id-card" class="w-3.5 h-3.5 shrink-0"></i> informações do cliente</button>`
    : '';
  // desktop: tabela (hidden md:table) — 1 linha por cliente, drilldown em <tr> extra
  /* Plano 204: LOCAL vem da ENTREGA mais recente da janela (local_cidade/local_estado),
     não do cadastro (c.cidade). O filtro por cidade casa `pedidos.cidade`; mostrar o
     cadastro fazia 15% das linhas exibirem outra cidade sob o chip do filtro — medido:
     23 de 151 em São Paulo/90d, e o operador leu isso como "o filtro está quebrado".
     Com a entrega, a divergência medida é ZERO. */
  const body = CLI_ROWS.map((c) => {
    const aberto = CLI_EXPANDED === c.cliente_id;
    const li = fichaDe(c);
    const chip = chipsContatoHtml(CLI_STATUS, c.cliente_id);   // Plano 236: quem já chamou
    const main = `<tr class="cli-row border-t border-line cursor-pointer hover:bg-ink-700/30" data-cid="${c.cliente_id}">
      <td class="py-2 pr-4 text-white"><div class="min-w-0">${chevron(aberto)} ${esc(c.nome || '—')}${chip ? ` ${chip}` : ''}${li ? `<br>${li}` : ''}</div></td>
      <td class="py-2 pr-4">${tipoTag(c)}</td>
      <td class="py-2 pr-4 text-slate-400">${esc([c.local_cidade, c.local_estado].filter(Boolean).join(' / ') || '—')}</td>
      <td class="py-2 pr-4 text-slate-300 tnum">${diasTxt(c)}</td>
      <td class="py-2 pr-4 text-slate-400 whitespace-nowrap">${dmy(c.ultima_compra)}${notaUltimaSiteHtml(c)}</td>
      <td class="py-2 pr-4 text-slate-300 tnum">${nf(c.total_pedidos)}</td>
      ${VER_RECEITA ? `<td class="py-2 text-slate-300 tnum">${brl(c.total_gasto)}</td>` : ''}</tr>`;
    if (!aberto) return main;
    return main + `<tr class="bg-ink-700/20"><td colspan="${VER_RECEITA ? 7 : 6}" class="px-3 pb-3 pt-1">${pedidosDoClienteHtml(c.cliente_id, undefined, CLI_CANAL)}${sugestoesClienteHtml(c.cliente_id)}</td></tr>`;
  }).join('');
  // mobile: cards (md:hidden) — mesma fonte (CLI_ROWS), pares rótulo→valor em grid 2 col.
  /* FrontEnd 295 (passada do 294): em OFF os rótulos "Sem comprar no balcão"/"Última compra no
     balcão" quebram em 2 linhas no cartão e "Local"/"Pedidos" não — os valores da mesma linha
     do grid saíam em alturas diferentes. Em OFF todo rótulo reserva 2 linhas, colado ao valor. */
  const rotCls = CLI_CANAL === 'off' ? ' min-h-[2lh] flex items-end' : '';
  const par = (rot, val) => `<div class="min-w-0"><div class="text-[10px] uppercase tracking-wide text-slate-500${rotCls}">${rot}</div><div class="text-slate-300 break-words">${val}</div></div>`;
  const cards = CLI_ROWS.map((c) => {
    const aberto = CLI_EXPANDED === c.cliente_id;
    const li = fichaDe(c);
    const chip = chipsContatoHtml(CLI_STATUS, c.cliente_id);   // Plano 236: quem já chamou
    const card = `<div class="cli-row cursor-pointer rounded-xl border p-3 ${aberto ? 'border-brand-blue/40 bg-ink-700/20 rounded-b-none' : 'border-line'}" data-cid="${c.cliente_id}">
      <div class="flex items-start gap-2">
        <i data-lucide="chevron-right" class="w-3.5 h-3.5 mt-0.5 shrink-0 text-slate-500 transition-transform ${aberto ? 'rotate-90 text-brand-blue' : ''}"></i>
        <div class="min-w-0 flex-1">
          <div class="text-white break-words">${esc(c.nome || '—')}${chip ? ` ${chip}` : ''}</div>
          ${li}
          <div class="mt-1">${tipoTag(c)}</div>
        </div>
      </div>
      <div class="grid grid-cols-2 gap-x-3 gap-y-2 mt-3">
        ${par('Local', esc([c.local_cidade, c.local_estado].filter(Boolean).join(' / ') || '—'))}
        ${par(rotSemComprar(), diasTxt(c))}
        ${par(rotUltimaCompra(), dmy(c.ultima_compra) + notaUltimaSiteHtml(c))}
        ${par('Pedidos', nf(c.total_pedidos))}
        ${VER_RECEITA ? par('Total gasto', brl(c.total_gasto)) : ''}
      </div>
    </div>`;
    const drill = aberto ? `<div class="rounded-b-xl border border-t-0 border-brand-blue/40 bg-ink-700/20 px-3 pb-3 pt-1">${pedidosDoClienteHtml(c.cliente_id, undefined, CLI_CANAL)}${sugestoesClienteHtml(c.cliente_id)}</div>` : '';
    return `<div class="mb-2">${card}${drill}</div>`;
  }).join('');
  /* Plano 207: enquanto carrega, as linhas na tela são as do filtro ANTERIOR, mas o
     chip acima (drawCliLocalChip, chamado na linha ~628) já mostra o filtro NOVO. Foi
     assim que a tela exibiu clientes de "Jardim / MS" e "Belmonte / BA" embaixo de um
     chip "São Paulo". Trocar por "Carregando…" daria flash em toda paginação; esmaecer
     e travar o clique diz a verdade sem piscar. */
  tbl.style.opacity = CLI_LOADING ? '0.45' : '';
  tbl.style.pointerEvents = CLI_LOADING ? 'none' : '';
  tbl.innerHTML = `<div class="md:hidden">${cards}</div>${dicaOrdenarHtml(true)}
    <table class="hidden md:table w-full text-sm min-w-[720px]">
    <thead class="cli-thead-ext"><tr class="text-left text-[11px] uppercase tracking-wide text-slate-500">
      <th class="pb-2 pr-4 font-medium">Cliente</th><th class="pb-2 pr-4 font-medium">Tipo</th>
      <th class="pb-2 pr-4 font-medium">Local</th>${sortableTh(rotSemComprar(), 'dias_sem_comprar', CLI_SORT)}
      ${sortableTh(rotUltimaCompra(), 'ultima_compra', CLI_SORT)}${sortableTh('Pedidos', 'total_pedidos', CLI_SORT)}
      ${VER_RECEITA ? sortableTh('Total gasto', 'total_gasto', CLI_SORT) : ''}</tr></thead><tbody>${body}</tbody></table>`;

  // Clique na linha do cliente expande/recolhe os pedidos dele (Plano 062 —
  // reunião 2026-07-08: clicar no NOME abre o espelho local, nunca a Loja
  // Integrada). Mesmo idioma de `e.target.closest('a')` que o Plano 030 já
  // usava pra não interceptar o link quando existe.
  /* Plano 222: o ícone da ficha vive DENTRO da linha do cliente, e a linha expande o
     drilldown no clique. Sem stopPropagation o clique faria as duas coisas: abriria a
     ficha E expandiria a linha. Mesmo idioma do `.ped-row` logo abaixo. */
  tbl.querySelectorAll('.cli-ficha').forEach((b) => b.addEventListener('click', (e) => {
    e.stopPropagation();
    abreFichaCliente(b.dataset.cid);
  }));
  tbl.querySelectorAll('.cli-row').forEach((tr) => tr.addEventListener('click', (e) => {
    if (e.target.closest('a') || e.target.closest('.cli-ficha')) return;
    const cid = Number(tr.dataset.cid);
    const abrindo = CLI_EXPANDED !== cid;
    CLI_EXPANDED = abrindo ? cid : null;
    CLI_PED_EXPANDED = null;   // fecha qualquer pedido aberto do cliente anterior
    drawClientesTable();
    if (abrindo) {
      fetchPedidosDeCliente(cid, CLI_CANAL).then(() => drawClientesTable());   // Plano 253: só o canal da aba
      fetchSugestoesDeCliente(cid).then(() => drawClientesTable());   // Plano 189
    }
  }));
  tbl.querySelectorAll('.ped-row').forEach((tr) => tr.addEventListener('click', (e) => {
    e.stopPropagation();   // não fecha o cliente pai (a linha do pedido está DENTRO da linha do cliente)
    if (selecaoDentroDaLinha(tr)) return; // seleção nesta linha não alterna a ficha
    /* String, NÃO Number: pedido do Bling tem número TEXTO com prefixo "B" ("B60592",
       ver collector/clientes_db.py:53-63 — a numeração do Bling colide com a da LI).
       Number("B60592") é NaN, e a comparação de `pedidosDoClienteHtml` (String(pedAberto)
       === String(p.numero)) nunca batia: os itens de TODA venda OFF nunca abriam. A aba
       Sugestões/Leads sempre funcionou porque não faz este cast (ver ~linha 1966). */
    const num = tr.dataset.num;
    const abrindo = String(CLI_PED_EXPANDED) !== String(num);
    if (abrindo && window.pedidoDetalheTentarNovamente) window.pedidoDetalheTentarNovamente(num);
    CLI_PED_EXPANDED = abrindo ? num : null;
    drawClientesTable();
  }));
  vincularCopiaNumeroPedido(tbl);
  // bindSort chama onChange a cada clique — redireciona pra buscar no SERVIDOR
  // (não reordena localmente).
  /* Plano 292 (T2) — BUG achado no navegador pelo Planejador: `bindSort(tbl, ...)` com
     `tbl` (o container INTEIRO) fazia `tbl.querySelectorAll('th[data-sort]')` pegar
     TAMBÉM os th da `.ped-hist-table` aninhada dentro da linha expandida — o clique num
     th do histórico disparava as DUAS ordenações: a externa mudava CLI_SORT e chamava
     fetchClientes() com sort=data/numero (chaves que nem existem no servidor), e
     fetchClientes() ZERA CLI_EXPANDED/CLI_PED_EXPANDED (linha ~686, "toda busca/filtro
     novo fecha qualquer drilldown aberto") — o cliente fechava na hora. Escopar o bind
     externo à PRÓPRIA `<thead>` (`.cli-thead-ext`, direto filho da tabela externa)
     resolve sem mexer em bindSort()/sortableTh() (Plano 293 mexe nelas em paralelo): a
     `.ped-hist-table` vive dentro do `<tbody>`, fora dessa thead. */
  bindSort(tbl.querySelector('.cli-thead-ext'), CLI_SORT, () => { CLI_PAGE = 1; fetchClientes(); });
  // Tabela interna do histórico: ordenação LOCAL, sem refetch (a lista já está no
  // CLI_PEDIDOS_CACHE). Pode haver DUAS instâncias ao mesmo tempo (desktop + card
  // mobile do MESMO cliente expandido — só um CSS `md:hidden` separa as duas).
  tbl.querySelectorAll('.ped-hist-table').forEach((t) => {
    bindSort(t, PED_HIST_SORT, () => drawClientesTable());
    // stopPropagation por cima do bindSort: mesmo já resolvido pelo escopo acima, um th
    // aninhado nunca pode deixar o clique subir até o handler de `.cli-row` (pedido
    // explícito do Planejador) — defesa que sobrevive a qualquer reorganização futura da
    // marcação, sem depender só do escopo do bind externo.
    t.querySelectorAll('th[data-sort]').forEach((th) => th.addEventListener('click', (e) => e.stopPropagation()));
  });
  drawCliPager();
  /* Plano 206: fetchTop20() SAIU daqui. drawClientesTable() é chamada 3× por clique de
     cliente (linhas ~713, ~715 e ~716) — eram 3 requests `recorte=top` completos para
     redesenhar um ranking que não mudou. O aviso de "ignora os filtros" depende de
     CLI_DE/CLI_ATE/CLI_PUBLICO/CLI_INATIVO, não das linhas da tabela; então a busca do
     ranking passou para os pontos onde ESSE estado muda (ver as chamadas abaixo). */
  lucide.createIcons();
}

// Cor por situação (reunião 2026-07-08: a tag de pedido em Vendas era sempre
// cinza — não diferenciava pago/cancelado/pendente). Heurística por nome —
// mesma lista de valores já observada em `loja_analyze.py`/export.
/* Plano 160: a cor do chip agora ESPELHA o `PEDIDO_PAGO_SQL` de inc/clientes_db.php,
   que é a definição de venda paga do painel inteiro:
     cancelado = 0 AND situacao NOT LIKE '%ancelad%' AND situacao NOT LIKE '%agamento%'
   Antes, verde exigia casar /pago|aprovad|conclu/ — então "Pedido Entregue",
   "Pedido Enviado" e "Faturado", que CONTAM como pagos nos totais, apareciam em
   âmbar, a cor de "aguardando". A tela contradizia o próprio número que exibia.
   Se o predicado mudar em clientes_db.php, mude aqui junto. */
function sitColor(situacao, cancelado) {
  if (cancelado) return C.red;
  const s = String(situacao || '').toLowerCase();
  if (s.includes('ancelad')) return C.red;
  // Plano 273 — Troca/devolução/estorno em âmbar; o predicado de pago não muda.
  if (['troca', 'devolu', 'estorn'].some((trecho) => s.includes(trecho))) return C.amber;
  if (s.includes('agamento')) return C.amber;   // "Aguardando pagamento", "Pagamento devolvido/em análise"
  return C.green;                                // o que sobra é o conjunto que o painel conta como pago
}

// Nível 2: pedidos (número + data) de UM cliente — lê do cache (síncrono);
// `fetchPedidosDeCliente` já populou (ou está populando) o cache no clique.
const PED_COPIA_TIMER = new WeakMap();
function selecaoDentroDaLinha(linha) {
  const selecao = window.getSelection?.();
  return !!(selecao?.toString() && selecao.anchorNode && selecao.focusNode
    && linha.contains(selecao.anchorNode) && linha.contains(selecao.focusNode));
}
async function copiarNumeroPedido(numero) {
  const valor = String(numero);
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try { await navigator.clipboard.writeText(valor); return true; } catch (_) { /* usa o fallback */ }
  }
  const ta = document.createElement('textarea');
  ta.value = valor; ta.style.position = 'fixed'; ta.style.opacity = '0'; ta.setAttribute('readonly', '');
  document.body.appendChild(ta);
  try { ta.select(); return !!document.execCommand('copy'); }
  catch (_) { return false; }
  finally { ta.remove(); }
}
function vincularCopiaNumeroPedido(root) {
  root.querySelectorAll('[data-ped-numero]').forEach((span) => span.addEventListener('click', (e) => e.stopPropagation()));
  root.querySelectorAll('[data-ped-copiar]').forEach((botao) => botao.addEventListener('click', async (e) => {
    e.stopPropagation();
    const ok = await copiarNumeroPedido(botao.dataset.pedCopiar);
    const feedback = botao.closest('[data-ped-copia-grupo]')?.querySelector('[data-ped-feedback]');
    if (!feedback) return;
    if (PED_COPIA_TIMER.has(feedback)) clearTimeout(PED_COPIA_TIMER.get(feedback));
    feedback.textContent = ok ? 'Copiado' : 'Não foi possível copiar'; feedback.classList.remove('hidden');
    PED_COPIA_TIMER.set(feedback, setTimeout(() => { feedback.textContent = ''; feedback.classList.add('hidden'); }, 1500));
  }));
}
/* Plano 228 — `pedExpandido` entra como PARÂMETRO (padrão: o estado de Clientes &
   Vendas, para as chamadas antigas seguirem idênticas). Sugestões de WhatsApp e Leads
   passam o estado delas: as três telas vivem no mesmo arquivo e, lendo CLI_PED_EXPANDED
   direto, abrir um pedido em Leads abriria o de mesmo número na linha de Clientes. */
function pedidosDoClienteHtml(cid, pedExpandido, canal = null) {
  const pedAberto = (pedExpandido === undefined) ? CLI_PED_EXPANDED : pedExpandido;
  // Plano 207: erro tem texto próprio. Sem isto, o cliente que falhou ficaria em
  // "Carregando pedidos…" para sempre, já que a chave nunca entra no cache.
  if (CLI_PEDIDOS_ERRO.has(cid)) return '<p class="text-xs text-brand-red py-2">Não consegui carregar os pedidos deste cliente agora. Feche e abra a linha para tentar de novo.</p>';
  if (!CLI_PEDIDOS_CACHE.has(cid)) return '<p class="text-xs text-slate-500 py-2">Carregando pedidos…</p>';
  const pedidos = CLI_PEDIDOS_CACHE.get(cid);
  if (!pedidos.length) return '<p class="text-xs text-slate-500 py-2">Sem pedidos registrados.</p>';
  /* Plano 160: o endpoint `?pedidos_de=` NÃO recebe de/ate, então esta lista é o
     histórico COMPLETO do cliente — enquanto a linha da tabela mostra o período
     filtrado. Dois números diferentes sem explicação é mais um motivo de confusão,
     então a frase diz qual é qual.
     Correção Todos+OFF: em Clientes & Vendas a lista é do CANAL da aba (todos os
     canais, ou só a loja física dentro de OFF) — ainda sem período. canal='todos'
     cai no rótulo genérico de baixo (é literalmente o histórico completo); só o
     recorte de OFF precisa de rótulo próprio. Sugestões/Leads não passam `canal`
     e caem no mesmo genérico. */
  const naoCancelados = pedidos.filter((p) => !p.cancelado);
  const rotulo = canal === 'off' ? 'Pedidos deste cliente na loja física (OFF), sem período:'
               : 'Histórico completo deste cliente:';
  const cabecalho = `<p class="text-[12px] text-slate-400 mb-1.5">${rotulo}
     ${nf(pedidos.length)} pedido${pedidos.length === 1 ? '' : 's'}
     · ${nf(naoCancelados.length)} não cancelado${naoCancelados.length === 1 ? '' : 's'}${
     VER_RECEITA ? ` · ${brl(naoCancelados.reduce((acc, p) => acc + (p.valor_total || 0), 0))}` : ''}</p>`;
  // Plano 292 (T2) — ordenação local pelo th clicado; default Data ↓ (PED_HIST_SORT).
  const rows = ordenarPedidosHist(pedidos, PED_HIST_SORT).map((p) => {
    // Plano 273 — venda de balcão sem vendedor mostra apenas OFF.
    const vendedor = String(p.vendedor || '').trim();
    const aberto = String(pedAberto) === String(p.numero);
    const main = `<tr class="ped-row border-t border-line/60 cursor-pointer hover:bg-ink-700/40" data-num="${esc(p.numero)}">
      <td class="py-1.5 pr-4 text-white tnum whitespace-nowrap"><i data-lucide="chevron-right" class="w-3.5 h-3.5 inline text-slate-500 transition-transform ${aberto ? 'rotate-90 text-brand-blue' : ''}"></i>
        <span data-ped-copia-grupo class="inline-flex items-center gap-1 align-middle">
          <span data-ped-numero class="select-text cursor-text">${esc(p.numero)}</span>
          <button type="button" data-ped-copiar="${esc(p.numero)}" class="inline-flex items-center justify-center min-w-11 min-h-11 md:min-w-8 md:min-h-8 rounded-lg hover:bg-ink-700/70" aria-label="Copiar número do pedido" title="Copiar número do pedido"><i data-lucide="copy" class="w-4 h-4"></i></button>
          <span data-ped-feedback role="status" class="hidden text-[11px] text-emerald-400"></span>
        </span></td>
      <td class="py-1.5 pr-4 text-slate-400 whitespace-nowrap">${dmy(p.data_criacao)}</td>
      <td class="py-1.5 pr-4">${gesTag(p.situacao || '—', sitColor(p.situacao, p.cancelado))}${p.origem === 'bling' ? ' ' + gesTag(vendedor ? 'OFF · ' + vendCurto(vendedor) : 'OFF', C.violet) : ''}</td>
      ${VER_RECEITA ? `<td class="py-1.5 text-slate-300 tnum whitespace-nowrap">${brl(p.valor_total)}</td>` : ''}</tr>`;
    if (!aberto) return main;
    return main + `<tr class="bg-ink-800/40"><td colspan="${VER_RECEITA ? 4 : 3}" class="px-3 pb-2 pt-1">${itensDoPedidoHtml(p)}</td></tr>`;
  }).join('');
  // Plano 240: esta tabela também é usada no card mobile de Clientes & Vendas (fora de
  // qualquer table hidden-md), então precisa do próprio wrapper — não pode contar com o
  // scroll de um ancestral que só existe na versão desktop.
  // Plano 292 (T2) — `ped-hist-table` identifica esta tabela para o bindSort() de fora
  // (drawClientesTable/drawContato), sem confundir com a tabela EXTERNA que já tem o
  // próprio bindSort(tbl, CLI_SORT/CONT_SORT, ...) no mesmo container.
  /* Plano 293 (passada mobile): no cartão de 360–390 as 4 colunas não cabem (só Pedido,
     com o copiar de 44px, ocupa ~115px) — a tabela rola dentro do cartão, e sem aviso
     Situação/Total simplesmente não existiam para quem não arrastasse. Mesmo aviso do
     Financeiro e do popup do Tráfego. */
  const avisoRolar = `<p class="md:hidden text-[11px] text-slate-500 mb-1.5">Role a tabela pro lado para ver ${VER_RECEITA ? 'Situação e Total' : 'a Situação'}.</p>`;
  return cabecalho + dicaOrdenarHtml() + avisoRolar + `<div class="overflow-x-auto"><table class="w-full text-sm ped-hist-table">
    <thead><tr class="text-left text-[11px] uppercase tracking-wide text-slate-500">
      ${sortableTh('Pedido', 'numero', PED_HIST_SORT)}${sortableTh('Data', 'data', PED_HIST_SORT)}
      ${sortableTh('Situação', 'situacao', PED_HIST_SORT)}${VER_RECEITA ? sortableTh('Total', 'total', PED_HIST_SORT) : ''}</tr></thead>
    <tbody>${rows}</tbody></table></div>`;
  // Bind do clique em .ped-row e do bindSort() dos th acontece em drawClientesTable/
  // drawContato via delegação — ver nota logo abaixo desta função sobre por que isso
  // não pode ser feito aqui dentro (o HTML ainda não está no DOM neste ponto).
}

/* "Sugestões para este cliente" (Plano 189, 4b) — bloco fixo dentro do drilldown do
   cliente, ao lado dos pedidos. Lê do cache (síncrono), mesmo idioma de
   pedidosDoClienteHtml: fetchSugestoesDeCliente já populou (ou está populando) o
   cache no clique de abertura da linha. Os 4 estados obrigatórios (não são enfeite —
   são o que impede a tela de mentir): sem cache ainda / erro de rede / cliente sem
   nenhuma compra / sem sugestão forte o bastante. */
function sugestoesClienteHtml(cid) {
  if (CLI_SUG_ERRO.has(cid)) return '<p class="text-xs text-brand-red py-2">Não consegui carregar as sugestões agora. Feche e abra a linha para tentar de novo.</p>';
  if (!CLI_SUG_CACHE.has(cid)) return '<p class="text-xs text-slate-500 py-2">Carregando sugestões…</p>';
  const j = CLI_SUG_CACHE.get(cid);
  if (!j || j.ok === false) return '<p class="text-xs text-brand-red py-2">Não consegui carregar as sugestões agora.</p>';
  if (!j.ja_tem || !j.ja_tem.length) return '<p class="text-xs text-slate-500 py-2">Este cliente ainda não comprou nada.</p>';
  if (!j.sugestoes || !j.sugestoes.length) {
    return `<p class="text-[13px] font-semibold text-white mt-3 mb-1">Sugestões para este cliente</p>
      <p class="text-xs text-slate-500 py-1">Nenhuma combinação forte o bastante apareceu.</p>`;
  }
  // Copy derivada do dado, nunca fixa — mesma regra do resto desta aba (ver
  // o comentário de pintaCliFiltros, app-gestao.js:373-376).
  const razao = (s) => `${nf(s.juntos)} de quem levou ${esc(s.porque)} também levou esta · ${s.lift.toFixed(1)}× mais provável que a média`;
  const linhas = j.sugestoes.map((s) => `<li class="py-1.5 border-t border-line/40 first:border-0">
      <span class="text-slate-200">${esc(s.produto)}</span>
      <span class="block text-[11px] text-slate-500">${razao(s)}</span></li>`).join('');
  return `<p class="text-[13px] font-semibold text-white mt-3 mb-1">Sugestões para este cliente</p>
    <ul>${linhas}</ul>
    <p class="text-[11px] text-slate-500 mt-2">${CORRELACAO_NOTA}</p>`;
}

// Nível 3: itens de UM pedido (qtd × produto + metadados). Modelo portado de
// `detalhePedido()` do Plano 030 — mesma ideia, sem preço por item (o banco
// novo/Plano 060 não guarda isso; ver Current state).
function itensDoPedidoHtml(p) {
  const itens = p.itens || [];
  const linhas = itens.length
    ? itens.map((i) => `<div class="flex items-center gap-2 py-1 border-b border-line/40 last:border-0">
        <span class="text-slate-400 tnum w-10 shrink-0">${nf(i.quantidade)}×</span>
        <span class="text-slate-200 flex-1 min-w-0 break-words">${esc(i.nome_produto || i.sku || '—')}</span>
        <span class="text-[11px] text-slate-500 shrink-0">${esc(i.sku || '')}</span>
      </div>`).join('')
    : '<p class="text-xs text-slate-500">Sem itens registrados.</p>';
  const meta = [];
  const local = [p.cidade, p.estado].filter(Boolean).join(' / ');
  if (local) meta.push(['Destino', local]);
  if (p.forma_pagamento) meta.push(['Pagamento', p.forma_pagamento]);
  if (p.forma_envio) meta.push(['Envio', p.forma_envio]);
  if (p.rastreamento) meta.push(['Rastreamento', p.rastreamento]);
  if (p.cupom) meta.push(['Cupom', p.cupom]);
  const metaHtml = meta.map(([k, v]) => `<span class="text-[11px] text-slate-500 mr-3"><span class="text-slate-600">${k}:</span> ${esc(v)}</span>`).join('');
  /* Plano 275 — o espelho é só o ESTADO INICIAL: app-pedido-detalhe.js busca a ficha ao vivo
     (LI ou Bling) e troca o conteúdo de [data-ped-detalhe] pela ficha completa quando ela
     chega. Sem o arquivo carregado (página que não o inclui), fica o espelho de sempre. */
  const inicial = `<div class="mb-2">${linhas}</div>${metaHtml ? `<div class="flex flex-wrap">${metaHtml}</div>` : ''}`;
  const corpo = window.pedidoDetalheHtml ? window.pedidoDetalheHtml(p, inicial) : inicial;
  if (window.carregarDetalhe) window.carregarDetalhe(p);
  return `<div class="rounded-xl bg-ink-700/40 p-3" data-ped-detalhe="${esc(p.numero)}">
    ${corpo}
    ${acoesBlingHtml(p)}
  </div>`;
}

/* Plano 272 (frente 3) — ações do Bling num pedido OFF: gerar NF-e/NFC-e, estornar estoque
   e mudar situação (api/pedido_acoes.php). Só para pedido origem='bling' e papéis
   admin/gestor/vendedor (o backend também gate). Confirmação simples sim/não (decisão do
   operador, 08/09/2026). O clique é tratado por UM listener delegado no document (abaixo):
   este HTML aparece em Clientes & Vendas (tabela e card mobile), Sugestões e Leads, e
   amarrar em cada draw*() seria repetir o mesmo bind quatro vezes. */
const PODE_ACOES_BLING = !!(window.temPapel && (temPapel('admin') || temPapel('gestor') || temPapel('vendedor')));
let BLING_SITUACOES = null;   // [{id,nome}] de api/pedido_acoes.php?ref=1 — buscado uma vez, ao abrir o 1º pedido OFF
/* Plano 278 — a barra vale para os DOIS canais: no OFF ela age no próprio pedido do Bling;
   no site, na CÓPIA que a Loja Integrada empurrou para lá. Aqui não dá para saber se a cópia
   já existe (só a ficha ao vivo sabe), então no pedido do site os controles NASCEM travados e
   app-pedido-detalhe.js os solta — ou troca a barra pelo aviso — quando a ficha chega. */
function acoesBlingHtml(p) {
  if (!PODE_ACOES_BLING) return '';
  if (BLING_SITUACOES === null) {
    BLING_SITUACOES = [];
    fetch('api/pedido_acoes.php?ref=1', { cache: 'no-store' }).then((r) => r.json()).then((j) => {
      BLING_SITUACOES = (j && j.situacoes) || [];
      document.querySelectorAll('select[data-ped-sit]').forEach((sel) => { sel.innerHTML = opcoesSituacao(); });
    }).catch(() => {});
  }
  const off = p.origem === 'bling';
  const espera = off ? '' : ' disabled title="Aguardando o pedido no Bling…"';
  const btn = (acao, rot) => `<button type="button" data-ped-acao="${acao}" data-num="${esc(p.numero)}"${espera} class="px-2.5 py-1 rounded-lg bg-ink-700/60 text-slate-200 border border-line hover:border-brand-cyan text-xs disabled:opacity-50">${rot}</button>`;
  return `<div class="flex flex-wrap items-center gap-2 mt-3 pt-2 border-t border-line/40" data-ped-acoes="${esc(p.numero)}"${off ? '' : ' data-ped-bling-espera="1"'}>
    <span class="text-[10px] uppercase tracking-wide text-slate-500 mr-1">Bling</span>
    ${btn('nfe', 'Gerar NF-e')}${btn('nfce', 'Gerar NFC-e')}${btn('estornar_estoque', 'Estornar estoque')}
    <select data-ped-sit="${esc(p.numero)}"${espera} class="px-2 py-1 rounded-lg bg-ink-800 text-slate-200 border border-line text-xs disabled:opacity-50">${opcoesSituacao()}</select>
    ${btn('situacao', 'Mudar situação')}
    ${window.pedidoEditarBtnHtml ? window.pedidoEditarBtnHtml(p) : ''}
    <span class="text-xs text-slate-400" data-ped-msg="${esc(p.numero)}" role="status"></span>
  </div>`;
}
function opcoesSituacao() {
  const lista = BLING_SITUACOES || [];
  return '<option value="">Situação…</option>' + lista.map((s) => `<option value="${s.id}">${esc(s.nome)}</option>`).join('');
}
const ACAO_BLING_PERGUNTA = {
  nfe: { titulo: 'Emitir NF-e?', texto: 'Emite a nota fiscal eletrônica (NF-e) do pedido %s no Bling e manda para a SEFAZ. Use em venda com entrega ou para CNPJ. Depois de emitida, o pedido não pode mais ser editado por aqui, e cancelar a nota só pelo Bling.', perigo: true },
  nfce: { titulo: 'Emitir NFC-e?', texto: 'Emite a nota do consumidor (NFC-e), a nota de balcão da loja física, para o pedido %s. Depois de emitida, o pedido não pode mais ser editado por aqui, e cancelar a nota só pelo Bling.', perigo: true },
  estornar_estoque: { titulo: 'Estornar estoque?', texto: 'Devolve ao estoque do Bling as peças do pedido %s. Use em troca, devolução ou cancelamento. Se o estoque já foi estornado antes, não repita.', perigo: true },
  situacao: { titulo: 'Mudar situação no Bling?', texto: 'Muda a situação do pedido %s no Bling para “%t”. Dependendo da configuração do Bling, isso pode lançar ou devolver estoque e contas.' },
  li_situacao: { titulo: 'Mudar situação na Loja Integrada?', texto: 'Muda a situação do pedido %s na Loja Integrada para “%t”. A Loja Integrada pode mandar e-mail para o cliente avisando.' },
  li_rastreio: { titulo: 'Salvar rastreio na Loja Integrada?', texto: 'Salva o código de rastreio “%t” no pedido %s da Loja Integrada. O cliente passa a ver esse código no acompanhamento do pedido.' },
};
document.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-ped-acao]');
  if (!b) return;
  e.stopPropagation();   // a barra vive DENTRO da linha do pedido: sem isto o clique fecha o pedido
  const acao = b.dataset.pedAcao, numero = b.dataset.num;
  const barra = b.closest('[data-ped-acoes]'); const msg = barra.querySelector('[data-ped-msg]');
  const body = { action: acao, numero, csrf: window.__CSRF };
  let rotuloSit = '';
  if (acao === 'situacao') {
    const sel = barra.querySelector('select[data-ped-sit]');
    if (!sel.value) { msg.textContent = 'Escolha a situação primeiro.'; return; }
    body.situacao_id = Number(sel.value); rotuloSit = sel.options[sel.selectedIndex].textContent;
  }
  if (acao === 'li_situacao') {   // Plano 275
    const sel = barra.querySelector('select[data-ped-li-sit]');
    if (!sel || !sel.value) { msg.textContent = 'Escolha a situação primeiro.'; return; }
    body.codigo = sel.value; rotuloSit = sel.options[sel.selectedIndex].textContent;
  }
  if (acao === 'li_rastreio') {   // Plano 275 — envio_id vem da ficha ao vivo; o backend confere de novo
    const inp = barra.querySelector('input[data-ped-li-rastreio]');
    if (!inp || !inp.value.trim()) { msg.textContent = 'Informe o código de rastreio.'; return; }
    body.envio_id = Number(barra.dataset.envioId || 0); body.objeto = inp.value.trim(); rotuloSit = body.objeto;
  }
  const rotuloServico = acao.startsWith('li_') ? 'Loja Integrada' : 'Bling';
  const pergunta = ACAO_BLING_PERGUNTA[acao];
  if (!pergunta) return;
  if (!await confirmarAcao({ titulo: pergunta.titulo, texto: pergunta.texto.replace('%s', numero).replace('%t', rotuloSit), perigo: !!pergunta.perigo })) return;
  barra.querySelectorAll('button,select').forEach((x) => { x.disabled = true; });
  msg.textContent = `Enviando à ${rotuloServico}…`;
  try {
    const r = await fetch('api/pedido_acoes.php', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    if (r.status === 401) return location.href = 'login.php';
    if (!r.ok || !j.ok) throw new Error(j.message || 'O Bling recusou a ação.');
    if (window.pedidoDetalheInvalidar) window.pedidoDetalheInvalidar(numero);   // Plano 275: a ficha ao vivo recarrega
    if (j.pedido) {   // situação nova no cache local → redesenha sem refetch
      for (const lista of CLI_PEDIDOS_CACHE.values()) for (const p of lista) if (String(p.numero) === String(j.pedido.numero)) {
        if ('situacao' in j.pedido) { p.situacao = j.pedido.situacao; p.cancelado = j.pedido.cancelado; }
        if ('rastreamento' in j.pedido) p.rastreamento = j.pedido.rastreamento;   // Plano 275
      }
      drawClientesTable(); if (typeof drawContato === 'function') drawContato();
    }
    const nota = j.nota && (j.nota.numero || j.nota.id) ? ` Nota ${j.nota.numero || j.nota.id}.` : '';
    // Plano 278: o pedido do site tem DUAS barras com o mesmo data-ped-msg (LI e Bling) —
    // a mensagem tem de cair na que foi clicada, e só se ela sobreviveu ao redesenho.
    const m = (msg && msg.isConnected) ? msg : document.querySelector(`[data-ped-msg="${CSS.escape(numero)}"]`);
    if (m) { m.textContent = 'Feito.' + nota + (j.espelho_atualizado ? '' : ' A tela pode levar um instante para refletir.'); m.className = 'text-xs text-emerald-400'; }
  } catch (err) {
    msg.textContent = err.message; msg.className = 'text-xs text-brand-red';
    barra.querySelectorAll('button,select').forEach((x) => { x.disabled = false; });
  }
});

function drawCliPager() {
  const wrap = $('cli-pager'); if (!wrap) return;
  const pages = Math.max(1, Math.ceil(CLI_TOTAL / CLI_PER));   // 'top20' saiu: nunca era atribuído (plano 066)
  if (pages <= 1) { wrap.innerHTML = ''; return; }
  const btn = (label, page, on, dis) =>
    `<button class="cli-page cursor-pointer min-h-11 sm:min-h-8 px-2.5 py-1 text-sm rounded-lg ${on ? 'bg-brand-blue text-white' : dis ? 'text-slate-600' : 'text-slate-400 hover:text-white'}" ${dis ? 'disabled' : `data-page="${page}"`}>${label}</button>`;
  const span = 9;
  let start = Math.max(1, CLI_PAGE - Math.floor(span / 2));
  let end = Math.min(pages, start + span);
  start = Math.max(1, end - span);
  let html = btn('‹', CLI_PAGE - 1, false, CLI_PAGE === 1);
  if (start > 1) html += btn('1', 1, CLI_PAGE === 1, false) + '<span class="text-slate-600 px-1">…</span>';
  for (let p = start; p <= end; p++) html += btn(String(p), p, p === CLI_PAGE, false);
  if (end < pages) html += '<span class="text-slate-600 px-1">…</span>' + btn(String(pages), pages, CLI_PAGE === pages, false);
  html += btn('›', CLI_PAGE + 1, false, CLI_PAGE === pages);
  const vizinhos = [CLI_PAGE - 1, CLI_PAGE, CLI_PAGE + 1].filter((p) => p >= 1 && p <= pages);
  const mobile = btn('‹', CLI_PAGE - 1, false, CLI_PAGE === 1)
    + vizinhos.map((p) => btn(String(p), p, p === CLI_PAGE, false)).join('')
    + btn('›', CLI_PAGE + 1, false, CLI_PAGE === pages);
  wrap.innerHTML = `<span class="flex sm:hidden flex-wrap items-center gap-1">${mobile}</span><span class="hidden sm:flex flex-wrap items-center gap-1">${html}</span>`;
  wrap.querySelectorAll('.cli-page[data-page]').forEach((b) =>
    b.addEventListener('click', () => { CLI_PAGE = parseInt(b.dataset.page, 10); fetchClientes(); }));
}

// Exporta TODOS os clientes do filtro atual (não só a página visível) —
// pagina por trás das cortinas em lotes de 200 (teto do endpoint, Plano 061).
// Pedidos/itens abertos NÃO entram no CSV (fora de escopo — ver Maintenance notes).
async function exportClientesCSV() {
  const btn = $('cli-export');
  const label = btn.textContent; btn.textContent = 'Exportando…'; btn.disabled = true;
  const rows = [];
  const per = 200;
  for (let page = 1; page <= 200; page++) {           // teto de segurança: 200×200 = 40.000 linhas
    const qs = new URLSearchParams({
      recorte: 'lista', publico: CLI_PUBLICO, sort: CLI_SORT.key || 'ultima_compra',
      dir: CLI_SORT.dir === 1 ? 'asc' : 'desc', per: String(per), page: String(page),
    });
    if (CLI_INATIVO) qs.set('inativo', '1');
    if (CLI_BUSCA) qs.set('busca', CLI_BUSCA);
    if (CLI_DE) qs.set('de', CLI_DE);
    if (CLI_ATE) qs.set('ate', CLI_ATE);
    if (CLI_UF) qs.set('uf', CLI_UF);
    if (CLI_CIDADE) qs.set('cidade', CLI_CIDADE);
    qs.set('canal', CLI_CANAL);                                    // Plano 253: o CSV é a lista que está na tela
    if (CLI_CANAL === 'off' && CLI_VENDEDOR) qs.set('vendedor', CLI_VENDEDOR);
  if (CLI_CANAL === 'off' && CLI_OFF_TIPO) qs.set('off_tipo', CLI_OFF_TIPO);
    if (CLI_LETRA) qs.set('letra', CLI_LETRA);
    const j = await fetch('api/clientes.php?' + qs.toString(), { cache: 'no-store' }).then((r) => r.json()).catch(() => null);
    if (!j || !j.ok || !j.rows.length) break;
    rows.push(...j.rows);
    if (rows.length >= j.total || j.rows.length < per) break;
  }
  const cols = [
    ['Cliente', (c) => c.nome || ''],
    ['E-mail', (c) => c.email || ''],
    ['Tipo', (c) => (c.pessoa_juridica ? 'PJ' : 'PF')],
    ['Atacado', (c) => (c.atacado ? 'Sim' : 'Não')],
    ['Cidade', (c) => c.cidade || ''],
    ['Estado', (c) => c.estado || ''],
    [CLI_CANAL === 'off' ? 'Dias sem comprar no balcão' : 'Dias sem comprar', (c) => (c.dias_sem_comprar ?? '')],
    [rotUltimaCompra(), (c) => dmy(c.ultima_compra)],
    ['Pedidos', (c) => (c.total_pedidos ?? '')],
  ];
  // Plano 257: o CSV é uma saída de dado como a tela — quem não vê receita não a exporta.
  if (VER_RECEITA) cols.push(['Total gasto (R$)', (c) => (c.total_gasto ?? 0).toFixed(2).replace('.', ',')]);
  const csvEsc = (v) => `"${String(v).replace(/"/g, '""')}"`;
  const head = cols.map((c) => csvEsc(c[0])).join(';');
  const bodyCsv = rows.map((c) => cols.map(([, f]) => csvEsc(f(c))).join(';')).join('\r\n');
  const csv = '﻿' + head + '\r\n' + bodyCsv;
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = `clientes-${CLI_PUBLICO}${CLI_INATIVO ? '-inativos' : ''}.csv`;
  document.body.appendChild(a); a.click(); a.remove();
  URL.revokeObjectURL(url);
  btn.textContent = label; btn.disabled = false;
}

/* ============ "JÁ CHAMADOS" (Planos 236/246) ============
   Sub-visão das 3 telas (Clientes & Vendas, Sugestões de WhatsApp, Leads): quem já
   foi chamado no WhatsApp, com filtro por vendedor — Total/Alan/Larissa, DINÂMICO a
   partir de `totais.por_vendedor` da resposta (nunca hardcode a lista de nomes).
   Plano 246: por decisão do operador (2026-08-28), a lista é a MESMA nas 3 telas —
   `api/contatos.php?lista=1` une todos os contatos, independente de onde ocorreram.
   O Map (`CHAM_STATE`) continua por tela só por ser estado de UI: aberto/fechado e
   filtro de vendedor não vazam entre abas, embora o dado seja global. Nasce FECHADA
   e só busca na primeira abertura — mesmo idioma de carregaLocaisSeAberto(). */
const CHAM_STATE = new Map();   // tela -> { aberto, carregado, filtro, dados, seq }
function chamGet(tela) {
  let s = CHAM_STATE.get(tela);
  if (!s) { s = { aberto: false, carregado: false, filtro: 'total', dados: null, seq: 0 }; CHAM_STATE.set(tela, s); }
  return s;
}
function chamReset(tela) { CHAM_STATE.set(tela, { aberto: false, carregado: false, filtro: 'total', dados: null, seq: 0 }); }

async function fetchChamados(tela, vendedor) {
  const qs = new URLSearchParams({ lista: '1' });
  if (vendedor && vendedor !== 'total') qs.set('vendedor', vendedor);
  const j = await fetch('api/contatos.php?' + qs.toString(), { cache: 'no-store' })
    .then((r) => r.json()).catch(() => null);
  return (j && j.ok) ? j : { clientes: [], totais: { total: 0, por_vendedor: {} } };
}

function carregaChamados(tela) {
  const st = chamGet(tela);
  const seq = ++st.seq;
  fetchChamados(tela, st.filtro).then((dados) => {
    if (seq !== st.seq) return;   // filtro mudou de novo antes desta resposta voltar
    st.carregado = true; st.dados = dados;
    drawChamados(tela);
  });
}

// abre/fecha a seção — busca só na PRIMEIRA abertura (LOC_ABERTO/LOC_CARREGADO já fazem isso pra locais)
function toggleChamados(tela) {
  const st = chamGet(tela);
  st.aberto = !st.aberto;
  drawChamados(tela);
  if (st.aberto && !st.carregado) carregaChamados(tela);
}

function drawChamados(tela) {
  const btn = $('cham-btn-' + tela), box = $('cham-body-' + tela), rot = $('cham-rot-' + tela);
  if (!btn || !box) return;
  const st = chamGet(tela);
  box.classList.toggle('hidden', !st.aberto);
  btn.querySelector('.cham-chevron')?.classList.toggle('rotate-90', st.aberto);
  if (rot) rot.textContent = st.dados ? `Já chamados (${nf(st.dados.totais.total)})` : 'Já chamados';
  if (!st.aberto) return;
  if (!st.dados) { box.innerHTML = '<p class="text-sm text-slate-500 py-2">Carregando…</p>'; return; }

  const porVend = st.dados.totais.por_vendedor || {};
  const chipsVend = [['total', `Total (${nf(st.dados.totais.total)})`]]
    .concat(Object.keys(porVend).sort().map((nome) => [nome, `${esc(vendCurto(nome))} (${nf(porVend[nome])})`]));
  const chipsHtml = chipsVend.map(([k, rotc]) => `<button type="button" data-cham-f="${esc(k)}"
      class="cham-fil min-h-9 px-3 text-[13px] rounded-lg cursor-pointer ${st.filtro === k ? 'bg-brand-blue text-white font-medium' : 'text-slate-400 border border-line'}">${rotc}</button>`).join('');

  // Plano 238: "desfazer" por linha — o LOGADO desfaz o próprio; admin desfaz qualquer um.
  const meuNome = (window.__USER && window.__USER.name) || '';
  const isAdmin = temPapel('admin') || temPapel('gestor') || temPapel('vendedor');   // Plano 258: admin/gestor/vendedor desfazem o registro de QUALQUER vendedor (decisão do operador, 01/09)
  const clientes = st.dados.clientes || [];
  const telaRotulo = { clientes: 'Clientes & Vendas', sugestoes: 'Sugestões', leads: 'Leads' };
  const linhas = clientes.map((c) => {
    const podeDesfazer = isAdmin || c.vendedor_nome === meuNome;
    return `
    <tr class="cham-row border-t border-line/60 cursor-pointer hover:bg-ink-700/30" data-cid="${esc(c.cliente_id)}">
      <td class="py-2 pr-4 text-white">${esc(c.cliente_nome || c.cliente_id)}</td>
      <td class="py-2 pr-4 text-slate-300">${esc(vendCurto(c.vendedor_nome))}</td>
      <td class="py-2 pr-4 text-slate-400 whitespace-nowrap">${esc(telaRotulo[c.tela] || c.tela || '—')}</td>
      <td class="py-2 pr-4 text-slate-400 whitespace-nowrap">${dmy(c.criado_em)}</td>
      <td class="py-2">${podeDesfazer ? botaoDesfazerHtml(c.cliente_id, isAdmin ? c.vendedor_uid : null) : ''}</td></tr>`;
  }).join('');
  const tabela = clientes.length
    ? `<div class="overflow-x-auto"><table class="w-full text-sm mt-2"><thead><tr class="text-left text-[11px] uppercase tracking-wide text-slate-500">
        <th class="pb-2 pr-4 font-medium">Cliente</th><th class="pb-2 pr-4 font-medium">Chamado por</th>
        <th class="pb-2 pr-4 font-medium">Onde</th><th class="pb-2 pr-4 font-medium">Quando</th>
        <th class="pb-2 font-medium"></th></tr></thead><tbody>${linhas}</tbody></table></div>`
    : '<p class="text-sm text-slate-500 py-2">Ninguém chamado ainda neste recorte.</p>';

  box.innerHTML = `<div class="flex flex-wrap gap-1.5 mb-1">${chipsHtml}</div>${tabela}`;
  box.querySelectorAll('.cham-fil').forEach((b) => b.addEventListener('click', () => {
    st.filtro = b.dataset.chamF; drawChamados(tela); carregaChamados(tela);
  }));
  box.querySelectorAll('.cham-row').forEach((tr) => tr.addEventListener('click', () => abreFichaCliente(tr.dataset.cid, tela)));
  bindDesfazerBotoes(box, () => carregaChamados(tela));   // Plano 238: refetch + re-render da lista
  lucide.createIcons();
}

// Botão + painel colapsável (evita depender do <details>/toggle nativo, que não
// dispara de forma confiável quando o `open` é setado via script).
function chamadosBlocoHtml(tela) {
  if (!VER_CHAMADOS) return '';   // Plano 257
  return `<div class="card rounded-2xl p-4 mb-3">
    <button type="button" id="cham-btn-${tela}" class="cursor-pointer inline-flex items-center gap-2 text-sm font-display font-semibold text-white select-none">
      <i data-lucide="check-check" class="w-4 h-4 text-brand-blue"></i>
      <span id="cham-rot-${tela}">Já chamados</span>
      <i data-lucide="chevron-right" class="cham-chevron w-4 h-4 text-slate-500 transition-transform"></i>
    </button>
    <div id="cham-body-${tela}" class="mt-3 hidden"></div>
  </div>`;
}
function bindChamadosToggle(tela) {
  const btn = $('cham-btn-' + tela);
  if (btn) btn.addEventListener('click', () => toggleChamados(tela));
}

/* ============ TRÁFEGO × VENDAS (GA4 × Loja/Bling — Planos 040/269) ============
   "Muito visto, pouco vendido" (revisar preço) e "converte bem, pouco visto"
   (jogar como anúncio). Conv% = vendas pagas do site por sessões; Bling entra nos
   totais de vendas/clientes, mas não na conversão do tráfego do site. */
function nBR(n) { return Number(n || 0).toLocaleString('pt-BR'); }

// estoque como texto curto: esgotado (vermelho) fecha a decisão — sem venda por falta de
// estoque (não é preço); >0 = disponível (aí sim é preço/foto, ou vale anunciar).
function estTxt(r) {
  if (r.estoque == null) return '';
  return r.estoque <= 0
    ? ' · <span class="text-brand-red font-medium">esgotado</span>'
    : ' · ' + nBR(r.estoque) + ' em estoque';
}
function trafItem(r, i, accent, metricRight) {
  const url = LOJA_URL + (r.page || '');
  return `<div class="py-2 border-b border-line/40 last:border-0">
    <div class="flex items-center flex-wrap gap-2 gap-y-1">
      <button class="gtraf-exp shrink-0 p-1 -ml-1 rounded hover:bg-ink-700/40 cursor-pointer" data-sku="${esc(r.sku)}" data-pid="${esc(r.produto_id)}" aria-label="Ver estoque por tamanho" aria-expanded="false"><i data-lucide="chevron-right" class="w-4 h-4 text-slate-500 transition-transform"></i></button>
      <span class="text-[11px] text-slate-500 w-5 text-right tnum">${i + 1}</span>
      <div class="min-w-0 flex-1">
        <a href="${esc(url)}" target="_blank" rel="noopener noreferrer" title="${esc(r.nome)}" class="text-sm text-slate-200 hover:text-brand-blue transition-colors break-words">${esc(r.nome)}</a>
        <p class="text-[11px] text-slate-500 tnum">${nBR(r.visitas)} visitas · ${nBR(r.sold)} ${r.sold === 1 ? 'venda' : 'vendas'}${r.balcao > 0 ? ` · ${nBR(r.balcao)} no balcão` : ''}${estTxt(r)}</p>
      </div>
      ${gesTag(metricRight, accent)}
    </div>
    <div class="gtraf-detail hidden mt-2 pl-6"></div>
  </div>`;
}

// canais (channels) seguem no ga4.json — insumo do Plano 045; a faixa saiu da UI (2026-07-06)

async function renderTrafego() {
  // Ir ao personalizado só abre os calendários; a busca começa quando as duas datas existem.
  if (GA4_WIN === 'custom' && (!GA4_DE || !GA4_ATE)) { drawTrafego(); return; }
  const chave = GA4_WIN === 'custom' ? `custom:${GA4_DE}:${GA4_ATE}` : GA4_WIN;
  if (GA4_CACHE[chave]) { GA4 = GA4_CACHE[chave]; drawTrafego(); return; }
  $('ges-body').innerHTML = '<p class="text-sm text-slate-500 p-3">Carregando tráfego…</p>';
  const qs = new URLSearchParams({ janela: GA4_WIN });
  if (GA4_WIN === 'custom') { qs.set('de', GA4_DE); qs.set('ate', GA4_ATE); }
  try {
    const r = await fetch('api/trafego.php?' + qs.toString(), { cache: 'no-store' });
    const j = await r.json().catch(() => null);
    GA4 = r.ok && j ? j : { status: 'error', reason: (j && (j.motivo || j.error)) || ('HTTP ' + r.status) };
  } catch (_) { GA4 = { status: 'error', reason: 'rede' }; }
  GA4_CACHE[chave] = GA4;
  drawTrafego();
}

// Sugestões automáticas do Tráfego×Vendas (regras, sem IA). Calibrável.
const SUGEST = { estoque_alto: 10, top: 12 };  // "estoque alto" = parado com >= 10 un

function sugestoesTrafego(rows) {
  const est = (r) => (r.estoque == null ? 0 : r.estoque);
  const mv = rows.filter((r) => r.quadrante === 'muito_visto_pouco_vendido');
  // 1) Repor (gap): esgotado + muita visita → a venda trava por falta de estoque
  const repor = rows.filter((r) => est(r) <= 0 && Number(r.vendas || 0) > 0)
    .sort((a, b) => (b.vendas - a.vendas) || (b.visitas - a.visitas)).slice(0, SUGEST.top);
  // 2) Promoção: muito visto/pouco vendido COM estoque alto parado → girar
  const promocao = mv.filter((r) => est(r) >= SUGEST.estoque_alto && Number(r.vendas || 0) === 0)
    .sort((a, b) => est(b) - est(a)).slice(0, SUGEST.top);
  // 3) Preço/página: muito visto/pouco vendido com estoque normal (baixo/médio)
  const preco = mv.filter((r) => est(r) > 0 && est(r) < SUGEST.estoque_alto)
    .sort((a, b) => (b.score_revisar || 0) - (a.score_revisar || 0)).slice(0, SUGEST.top);
  return { repor, promocao, preco };
}

function sugRow(r, i) {
  const url = LOJA_URL + (r.page || '');
  const est = (r.estoque == null) ? ''
    : (r.estoque <= 0 ? '<span class="text-brand-red font-medium">esgotado</span>'
                      : nBR(r.estoque) + ' em estoque');
  return `<div class="py-1.5 border-b border-line/40 last:border-0">
    <div class="flex items-center gap-2">
      <button class="gtraf-exp shrink-0 p-1 -ml-1 rounded hover:bg-ink-700/40 cursor-pointer" data-sku="${esc(r.sku)}" data-pid="${esc(r.produto_id)}" aria-label="Ver estoque por tamanho" aria-expanded="false"><i data-lucide="chevron-right" class="w-4 h-4 text-slate-500 transition-transform"></i></button>
      <span class="text-[11px] text-slate-500 w-5 text-right tnum shrink-0">${i + 1}</span>
      <a href="${esc(url)}" target="_blank" rel="noopener noreferrer" class="flex-1 min-w-0 text-sm text-slate-200 hover:text-brand-blue break-words">${esc(r.nome)}</a>
      <span class="text-[11px] text-slate-500 tnum shrink-0 text-right">${nBR(r.visitas)} visitas · ${nBR(r.vendas)} vendas${est ? ' · ' + est : ''}</span>
    </div>
    <div class="gtraf-detail hidden mt-2 pl-7"></div>
  </div>`;
}

function sugBloco(titulo, hint, icone, cor, rows) {
  return `<div class="mb-4 last:mb-0">
    <div class="flex items-center gap-2 mb-0.5"><i data-lucide="${icone}" class="w-4 h-4" style="color:${cor}"></i>
      <h4 class="font-display font-semibold text-white text-sm">${titulo} <span class="text-slate-500 font-normal">(${rows.length})</span></h4></div>
    <p class="text-[11px] text-slate-500 mb-1.5">${hint}</p>
    <div>${rows.length ? rows.map(sugRow).join('') : '<p class="text-sm text-slate-500 py-2">Nada nesta janela.</p>'}</div>
  </div>`;
}

function drawTrafego() {
  const d = GA4 || {};
  if (d.status !== 'ok') {
    $('ges-body').innerHTML = d.status === 'awaiting_credentials'
      ? awaitingCard({ title: 'Aguardando dados do GA4', message: 'As visitas ainda não foram publicadas no servidor.' })
      : `<div class="card rounded-2xl p-5"><p class="text-sm text-slate-400">Tráfego indisponível${d.reason ? ' — ' + esc(d.reason) : ''}.</p></div>`;
    return;
  }
  const w = d;   // Plano 269: o endpoint já devolve UMA janela recalculada no host.
  const arv = w.categorias_arvore || [];
  /* `cat_ids` (plano 157) traz o nó E os ancestrais, então filtrar por uma MÃE já
     inclui as filhas sem caminhar a árvore aqui. O fallback para `cats` existe
     porque o ga4.json e o front sobem por canais de deploy DIFERENTES: um front
     novo pode encontrar um JSON antigo. */
  const inCat = (r) => !GA4_CAT || (r.cat_ids || []).includes(GA4_CAT) || (r.cats || []).includes(GA4_CAT);
  const mv = (w.muito_visto_pouco_vendido || []).filter(inCat);
  const bc = (w.boa_conversao_pouca_visibilidade || []).filter(inCat);
  const cross = (w.cross || []).filter(inCat);
  const raizes = arv.filter((n) => !n.pai).slice(0, 8);
  const filhasDe = (id) => arv.filter((n) => n.pai === id).sort((a, b) => b.conv_rate - a.conv_rate);
  const nomeDe = (id) => (arv.find((n) => n.id === id) || {}).nome || id;

  const campeao = (n) => n.top_conversao ? `<p class="pl-3 pb-2 text-[12px] text-slate-500">
      melhor conversão aqui: <a href="${esc(LOJA_URL + n.top_conversao.page)}" target="_blank" rel="noopener noreferrer"
      class="text-slate-300 hover:text-brand-blue underline-offset-2 hover:underline">${esc(n.top_conversao.nome)}</a>
      · ${n.top_conversao.conv_rate}% (${nBR(n.top_conversao.sold)} ${n.top_conversao.sold === 1 ? 'venda' : 'vendas'} em ${nBR(n.top_conversao.views)} visitas)</p>` : '';

  const linhaFilha = (n) => `
    <button type="button" data-cat="${esc(n.id)}"
      class="gcat-btn w-full text-left min-h-11 flex items-center gap-3 px-3 py-2 rounded-lg hover:bg-ink-700/40 ${GA4_CAT === n.id ? 'bg-brand-blue/10 ring-1 ring-brand-blue' : ''}">
      <span class="flex-1 min-w-0 text-sm text-slate-200 truncate">${esc(n.nome)}</span>
      <span class="text-[12px] text-slate-500 tnum shrink-0">${nBR(n.produtos)} prod · ${nBR(n.views)} visitas · ${nBR(n.sold)} vendas</span>
      <span class="text-sm font-semibold tnum shrink-0 w-16 text-right ${n.conv_rate >= 1 ? 'text-brand-green' : 'text-slate-400'}">${n.conv_rate}%</span>
    </button>${campeao(n)}`;

  const blocoRaiz = (n) => {
    const kids = filhasDe(n.id);
    const aberta = GA4_CAT_ABERTA === n.id;
    return `<div class="card rounded-2xl overflow-hidden">
      <button type="button" data-abre="${esc(n.id)}"
        class="gcat-head w-full text-left min-h-11 flex items-center gap-3 px-4 py-3 hover:bg-ink-700/30 cursor-pointer">
        <i data-lucide="${aberta ? 'chevron-down' : 'chevron-right'}" class="w-4 h-4 text-slate-500 shrink-0"></i>
        <span class="flex-1 min-w-0 font-medium text-white truncate">${esc(n.nome)}</span>
        <span class="text-[12px] text-slate-500 tnum shrink-0">${nBR(n.produtos)} produtos · ${nBR(n.views)} visitas · ${nBR(n.sold)} vendas</span>
      </button>
      ${aberta ? `<div class="border-t border-line px-1 pb-1">
        ${kids.length ? kids.map(linhaFilha).join('')
                      : '<p class="px-3 py-2 text-sm text-slate-500">Sem subcategoria com tráfego nesta janela.</p>'}
        ${n.direto ? `<button type="button" data-cat="${esc(n.id)}"
           class="gcat-btn w-full text-left min-h-11 flex items-center gap-3 px-3 py-2 rounded-lg hover:bg-ink-700/40 border-t border-line/60 ${GA4_CAT === n.id ? 'bg-brand-blue/10 ring-1 ring-brand-blue' : ''}">
           <span class="flex-1 text-sm text-slate-400 italic">só em ${esc(n.nome)}, sem subcategoria</span>
           <span class="text-[12px] text-slate-500 tnum">${nBR(n.direto)} produto${n.direto === 1 ? '' : 's'}</span>
         </button>` : ''}
      </div>` : ''}
    </div>`;
  };
  const sug = sugestoesTrafego(cross);

  /* Plano 217: a tabela é a resposta ao clique numa subcategoria — `cross` já vem
     filtrado por `inCat` (linha 1087). Ela vivia num <details> FECHADO no rodapé, e
     era por isso que clicar em "Básicas" parecia "não mostrar nada": os dois cards
     acima são listas CURADAS e ficam vazios numa subcategoria pequena. */
  const crossOrd = sortRows(cross, GA4_SORT, {
    nome: (r) => String(r.nome || ''),
    visitas: (r) => Number(r.visitas) || 0,
    sold: (r) => Number(r.sold) || 0,
    balcao: (r) => Number(r.balcao) || 0,
    clientes: (r) => Number(r.clientes) || 0,
    conv_rate: (r) => Number(r.conv_rate) || 0,
    estoque: (r) => Number(r.estoque) || 0,
  });
  /* Plano 228 — 20 por página. O fatiamento vem DEPOIS do sortRows de propósito: a
     página 1 tem de ser o topo do ranking, não os 20 primeiros da ordem de chegada.
     A página é presa ao total porque trocar de categoria ou de janela encolhe a lista:
     sem isso, quem estava na página 7 de "tudo" e clicava numa subcategoria de 12 itens
     via uma tabela VAZIA e concluía que o filtro não achou nada. */
  const gtrafPaginas = Math.max(1, Math.ceil(crossOrd.length / GA4_TAB_PER));
  const gtrafPage    = Math.min(Math.max(1, GA4_TAB_PAGE), gtrafPaginas);
  GA4_TAB_PAGE       = gtrafPage;
  const gtrafPagina  = crossOrd.slice((gtrafPage - 1) * GA4_TAB_PER, gtrafPage * GA4_TAB_PER);

  $('ges-body').innerHTML = `
    <div class="mb-3">${periodoControl({
      id: 'ga4', valor: GA4_WIN, de: GA4_DE, ate: GA4_ATE, modo: 'exato',
      nota: 'visitas do site × vendas pagas × clientes, na janela',
      dicaCustom: GA4_DE && GA4_ATE
        ? `Vendas e clientes seguem exatamente o intervalo; as visitas usam ${d.visitas_janela || 'a janela disponível'} do GA4.`
        : 'Vendas e clientes seguirão exatamente o intervalo; as visitas usarão a menor janela disponível do GA4.',
    })}</div>
    <div class="card rounded-2xl px-4 py-3 mb-3 text-[12px] text-slate-500 leading-relaxed">
      <p><span class="text-slate-300">Visitas:</span> ${esc((w.match?.fonte || {}).visitas || 'GA4')} · snapshot de ${dmy(w.gerado_em)} · ${frescorBadge(Date.parse(w.gerado_em || ''), 'visitas')}</p>
      <p><span class="text-slate-300">Vendas:</span> ${esc((w.match?.fonte || {}).vendas || 'pedidos pagos')}</p>
      <p><span class="text-slate-300">Clientes:</span> ${esc((w.match?.fonte || {}).clientes || 'compradores únicos')}</p>
    </div>
    <!-- Plano 217: as categorias nascem ENCOLHIDAS. Elas ocupavam a tela inteira e
         empurravam a tabela de produtos para o rodapé, onde ninguém a via. Com o
         <details> fechado, o filtro ativo precisa aparecer no próprio <summary>:
         o botão "Limpar filtro" fica dentro e ficaria inalcançável sem esse aviso. -->
    ${raizes.length ? `
    <details id="gtraf-cats-det" ${GA4_CATS_ABERTO ? 'open' : ''} class="card rounded-2xl p-4 mb-3">
      <summary class="cursor-pointer flex items-center gap-2 text-sm font-display font-semibold text-white select-none">
        <i data-lucide="folder-tree" class="w-4 h-4 text-brand-blue"></i>Categorias
        <span class="text-[11px] text-slate-500 font-normal ml-1">${nBR(raizes.length)} categorias · clique para abrir as subcategorias</span>
        ${GA4_CAT ? `<span class="ml-auto text-[11px] text-brand-blue font-normal">filtrando: ${esc(nomeDe(GA4_CAT))}</span>` : ''}
      </summary>
      <div class="mt-3">
        ${GA4_CAT ? `<button id="gtraf-cat-clear" class="mb-2 min-h-11 px-3 text-sm rounded-lg text-slate-400 hover:text-white cursor-pointer">Limpar filtro: ${esc(nomeDe(GA4_CAT))}</button>` : ''}
        <div class="space-y-2 mb-2" id="gtraf-cats">${raizes.map(blocoRaiz).join('')}</div>
        <p class="text-[12px] text-slate-500">
          Um produto pode estar em várias categorias ao mesmo tempo — uma camiseta oversized masculina em promoção
          conta em Masculino, Camisetas e Outlet. Por isso a soma das categorias supera o total de
          <b>${nBR((w.soma_supera_total || {}).produtos_no_cross || cross.length)}</b> produtos com tráfego.
          A conversão aparece nas subcategorias, onde é comparável: a da categoria-mãe é a média de tudo que está dentro dela.
          Só entram produtos com pelo menos 30 visitas na janela.
        </p>
      </div>
    </details>` : ''}
    <!-- Plano 217: a tabela subiu do rodapé para cá e nasce ABERTA: é ela que responde ao
         clique numa subcategoria. Os dois cards de "Conversões" logo abaixo são listas
         CURADAS por regra e ficam vazios numa subcategoria pequena — era isso que fazia
         o clique em "Básicas" parecer não mostrar nada. -->
    ${/* Plano 228 — "Conversões" SUBIU para cá (antes vinha depois da tabela) e virou
          um <details> que nasce FECHADO. Motivo do operador: a tabela é longa e as duas
          listas curadas ficavam no fim da rolagem, onde ninguém as via. Fechada, ela
          fica visível como título logo no topo e abre quando interessa.
          "O que fazer" continua onde estava, depois da tabela — foi pedido explícito. */ ''}
    <details id="gtraf-conv-det" ${GA4_CONV_ABERTA ? 'open' : ''} class="card rounded-2xl p-4 mb-3">
      <summary class="cursor-pointer flex items-center gap-2 text-sm font-display font-semibold text-white select-none">
        <i data-lucide="repeat" class="w-4 h-4 text-brand-blue"></i>Conversões
        <span class="text-[11px] text-slate-500 font-normal ml-1">muito visto × pouco vendido, e o contrário · listas curadas</span>
      </summary>
      <div class="grid md:grid-cols-2 gap-3 mt-3">
        <div class="card rounded-2xl p-4 min-w-0">
          <div class="flex items-center gap-2 mb-1"><i data-lucide="alert-triangle" class="w-4 h-4 text-brand-amber"></i><h3 class="font-display font-semibold text-white text-sm">Muito visto, pouco vendido</h3></div>
          <p class="text-[11px] text-slate-500 mb-2">Tráfego alto e quase nenhuma venda → revisar preço, foto ou página. Talvez não valha anúncio.</p>
          <div>${mv.length ? mv.map((r, i) => trafItem(r, i, C.amber, r.sold ? ('conv ' + r.conv_rate + '%') : 'sem venda')).join('') : '<p class="text-sm text-slate-500 py-3">Nada nesta janela.</p>'}</div>
        </div>
        <div class="card rounded-2xl p-4 min-w-0">
          <div class="flex items-center gap-2 mb-1"><i data-lucide="rocket" class="w-4 h-4 text-brand-green"></i><h3 class="font-display font-semibold text-white text-sm">Converte bem, pouco visto</h3></div>
          <p class="text-[11px] text-slate-500 mb-2">Vende bem com pouca visita → dar palco / jogar como anúncio.</p>
          <div>${bc.length ? bc.map((r, i) => trafItem(r, i, C.green, 'conv ' + r.conv_rate + '%')).join('') : '<p class="text-sm text-slate-500 py-3">Nada nesta janela.</p>'}</div>
        </div>
      </div>
    </details>
    <details id="gtraf-tab-det" ${GA4_TAB_ABERTA ? 'open' : ''} class="card rounded-2xl p-4 mb-3">
      <summary class="cursor-pointer flex items-center gap-2 text-sm font-display font-semibold text-white select-none">
        <i data-lucide="table" class="w-4 h-4 text-brand-blue"></i>Todos os produtos com tráfego
        <span class="text-[11px] text-slate-500 font-normal ml-1">${nBR(crossOrd.length)}${GA4_CAT ? ' em ' + esc(nomeDe(GA4_CAT)) : ''} · a partir de 30 visitas na janela${gtrafPaginas > 1 ? ` · página ${gtrafPage} de ${gtrafPaginas}` : ''}</span>
      </summary>
      <div class="mt-3">${dicaOrdenarHtml()}<div class="overflow-x-auto"><table id="gtraf-tab" class="w-full text-sm min-w-[640px]">
        <thead><tr class="text-left text-[11px] uppercase tracking-wide text-slate-500">
          <th class="pb-2 pr-3 font-medium"></th>
          ${sortableTh('Produto', 'nome', GA4_SORT)}
          ${sortableTh('Visitas', 'visitas', GA4_SORT, 'text-right')}
          ${sortableTh('Vendas site', 'sold', GA4_SORT, 'text-right')}
          ${sortableTh('Balcão', 'balcao', GA4_SORT, 'text-right')}
          ${sortableTh('Clientes', 'clientes', GA4_SORT, 'text-right')}
          ${sortableTh('Conv%', 'conv_rate', GA4_SORT, 'text-right')}
          ${sortableTh('Estoque', 'estoque', GA4_SORT, 'text-right')}
        </tr></thead>
        <tbody>${gtrafPagina.map((r) => `<tr class="border-t border-line/40"><td class="py-1.5 pr-1"><button class="gtraf-exp p-1 rounded hover:bg-ink-700/40 cursor-pointer" data-sku="${esc(r.sku)}" data-pid="${esc(r.produto_id)}" aria-label="Ver estoque por tamanho" aria-expanded="false"><i data-lucide="chevron-right" class="w-4 h-4 text-slate-500 transition-transform"></i></button></td><td class="py-1.5 pr-3"><a href="${LOJA_URL}${esc(r.page)}" target="_blank" rel="noopener noreferrer" class="text-slate-200 hover:text-brand-blue">${esc(r.nome)}</a></td><td class="py-1.5 pr-3 text-right tnum text-slate-300" title="views: ${nBR(r.views)} · usuários: ${nBR(r.usuarios)}">${nBR(r.visitas)}</td><td class="py-1.5 pr-3 text-right tnum text-slate-300">${nBR(r.sold)}</td><td class="py-1.5 pr-3 text-right tnum text-slate-300">${nBR(r.balcao)}</td><td class="py-1.5 pr-3 text-right tnum text-slate-300">${nBR(r.clientes)}</td><td class="py-1.5 pr-3 text-right tnum text-slate-400">${r.conv_rate}</td><td class="py-1.5 pr-3 text-right tnum ${r.estoque <= 0 ? 'text-brand-red' : 'text-slate-400'}">${r.estoque <= 0 ? 'esgotado' : nBR(r.estoque)}</td></tr><tr><td colspan="8" class="gtraf-detail hidden px-3 pb-2"></td></tr>`).join('')}</tbody>
      </table></div></div>
      <div id="gtraf-pager" class="flex flex-wrap items-center gap-1 mt-3">${pagerHtml(gtrafPage, gtrafPaginas, 'gtraf-page')}</div>
    </details>
    <details open class="card rounded-2xl p-4 mt-3">
      <summary class="cursor-pointer flex items-center gap-2 text-sm font-display font-semibold text-white select-none">
        <i data-lucide="lightbulb" class="w-4 h-4 text-brand-amber"></i>O que fazer
        <span class="text-[11px] text-slate-500 font-normal ml-1">sugestões automáticas · tráfego × vendas × estoque, na janela</span>
      </summary>
      <div class="mt-3">
        ${sugBloco('Repor estoque', 'Muita procura e esgotado — a venda trava por falta de estoque, não por preço.', 'package', C.red, sug.repor)}
        ${sugBloco('Sugerir promoção', 'Estoque alto parado com muita visita e pouca saída — girar com promoção.', 'tag', C.amber, sug.promocao)}
        ${sugBloco('Revisar preço / página', 'Muito visto, pouco vendido, com estoque — provável preço, foto ou página.', 'pencil', C.blue, sug.preco)}
        <!-- espaço p/ crescer: novos blocos de sugestão entram aqui -->
      </div>
    </details>
    <p class="text-[11px] text-slate-600 mt-3">Conversão = vendas pagas do site por 100 visitas (sessões GA4; views no snapshot antigo). Vendas de balcão entram nos totais e sugestões, não na conversão do site.</p>`;

  periodoBind($('ges-body'), { id: 'ga4', de: GA4_DE, ate: GA4_ATE,
    onChange: (v, r) => { GA4_WIN = v; GA4_DE = r.de; GA4_ATE = r.ate; GA4_TAB_PAGE = 1; renderTrafego(); } });
  document.querySelectorAll('.gcat-head').forEach((b) => b.addEventListener('click', () => {
    GA4_CAT_ABERTA = (GA4_CAT_ABERTA === b.dataset.abre) ? null : b.dataset.abre;
    drawTrafego();
  }));
  document.querySelectorAll('.gcat-btn').forEach((b) => b.addEventListener('click', (e) => {
    if (e.target.closest('a')) return;   // o link do produto campeão abre o site, não filtra
    GA4_CAT = (GA4_CAT === b.dataset.cat) ? null : b.dataset.cat;
    drawTrafego();
  }));
  const catClear = $('gtraf-cat-clear');
  if (catClear) catClear.addEventListener('click', () => { GA4_CAT = null; drawTrafego(); });
  document.querySelectorAll('.gtraf-exp').forEach((b) => b.addEventListener('click', () => toggleTrafVariacoes(b)));
  // Ordenação local: só redesenha. Diferente de Clientes (bindSort mais acima nesta
  // mesma tela), que refaz a busca no servidor porque lá a lista é paginada.
  // Plano 228: reordenar VOLTA para a página 1 — sem isso, ordenar por "Vendas" estando
  // na página 5 mostraria o meio do ranking novo, e o topo (que é o motivo de ordenar)
  // ficaria escondido.
  bindSort($('gtraf-tab'), GA4_SORT, () => { GA4_TAB_PAGE = 1; drawTrafego(); });
  document.querySelectorAll('.gtraf-page[data-page]').forEach((b) =>
    b.addEventListener('click', () => { GA4_TAB_PAGE = parseInt(b.dataset.page, 10); drawTrafego(); }));
  // 'toggle' é o evento nativo do <details>: guarda aberto/fechado antes do próximo redraw.
  const dCats = $('gtraf-cats-det'); if (dCats) dCats.addEventListener('toggle', () => { GA4_CATS_ABERTO = dCats.open; });
  const dTab = $('gtraf-tab-det'); if (dTab) dTab.addEventListener('toggle', () => { GA4_TAB_ABERTA = dTab.open; });
  const dConv = $('gtraf-conv-det'); if (dConv) dConv.addEventListener('toggle', () => { GA4_CONV_ABERTA = dConv.open; });
  lucide.createIcons();
}

// Estoque por variação AO VIVO no Tráfego (Plano 050) — leitura pura; cache por produto na sessão da aba.
const TRAF_VARS = {};   // produto_id -> vars carregadas
async function toggleTrafVariacoes(btn) {
  const det = btn.closest('div, td').parentElement.querySelector('.gtraf-detail')
    || btn.closest('tr').nextElementSibling?.querySelector('.gtraf-detail');
  if (!det) return;
  const chev = btn.querySelector('svg, i');   // lucide.createIcons() troca <i data-lucide> por <svg>
  const open = det.classList.contains('hidden');
  det.classList.toggle('hidden', !open);
  chev.style.transform = open ? 'rotate(90deg)' : '';
  btn.setAttribute('aria-expanded', String(open));
  if (!open || det.dataset.loaded) return;
  det.innerHTML = '<p class="text-xs text-slate-500 py-2">Carregando estoque por tamanho…</p>';
  let vars = TRAF_VARS[btn.dataset.pid];
  if (!vars) {
    const pai = await produtoPorSku(btn.dataset.sku);
    if (pai && pai.filhos && pai.filhos.length) vars = await fetchVariacoes(pai);
    else if (pai) { const e = await lojaProxy('produto_estoque/' + pai.id).then((j) => (j && j.data) || null).catch(() => null); vars = [{ ...pai, _qtd: e ? qtdDe(e) : null }]; }
    TRAF_VARS[btn.dataset.pid] = vars || [];
  }
  det.innerHTML = (vars && vars.length)
    ? `${varTableRO(vars)}<p class="text-[11px] text-slate-600 mt-1">estoque ao vivo da Loja Integrada · somente leitura</p>`
    : '<p class="text-xs text-slate-500 py-2">Não achei as variações desse produto ao vivo.</p>';
  det.dataset.loaded = '1';
  lucide.createIcons();
}

function filtrarLocal(rows, q, draw) {
  q = (q || '').trim().toLowerCase();
  draw(q ? rows.filter((r) => ((r.nome || '') + ' ' + (r.sku || '')).toLowerCase().includes(q)) : rows);
}

/* ====================== PRODUTOS — espelho ao vivo, somente leitura (Plano 051) ======================
   Decisão do operador 2026-07-06: o painel NÃO altera produto/estoque — só mostra o que está
   na Loja Integrada. Sem criar/editar/excluir/ativar; o backend também recusa (loja_write.php). */
let PROD_FILTRO = 'todos';
let PROD_ROWS = [];
let PROD_OFFSET = 0;    // offset bruto na LI (conta objetos crus, antes do filtro local)
let PROD_TOTAL = null;  // meta.total_count da LI; null = a API não devolveu meta nesta consulta
// Plano 228 — paginação numerada no lugar do "Carregar mais".
let PROD_PER   = 20;    // itens por página (o seletor oferece 20/50/100)
let PROD_PAGE  = 1;
let PROD_VISTA = [];    // lista que está na tela: PROD_ROWS, ou o resultado de uma busca
let PROD_ULTIMO_CHEIO = true;   // último bloco da API veio cheio? (heurística do plano 051)
// Plano 295 (T3) — busca por nome/SKU passa a consultar o espelho do Bling, não mais o
// índice local da LI. PROD_BLING_SYNC guarda o frescor (bling_produtos_sync) pro selo.
let PROD_BLING_SYNC = null;
let PROD_BLING_BUSCA_SEQ = 0;   // descarta resposta velha se o operador digitar de novo antes dela voltar
let PROD_BUSCA_DEBOUNCE = null;
let PROD_MODO_BLING = false;    // true = a lista na tela é resultado de busca no Bling (sem paginação local)
let PROD_CARGA_SEQ = 0;   // Plano 295 — corrida achada pelo Planejador: a carga dos "principais
                           // ao vivo" (carregarProdutos) podia chegar DEPOIS de uma busca no Bling
                           // já ter desenhado a tela e sobrescrever o resultado da busca. Avança em
                           // toda carga nova E ao começar uma busca — resposta com seq velha, ou com
                           // busca já ativa, é descartada.

/* Plano 295 (T3) — frescor do ESPELHO do Bling (bling_produtos_sync), fonte da busca por
   nome/SKU agora. `sync` é o mesmo objeto de bling_produtos_estado() (api/cadastro.php já
   manda o idêntico): {concluido_em, total, em_andamento, erro, fresco}. Nunca sincronizou
   ainda: fica vazio (nada de "há muito tempo" mentindo sobre um catálogo que nem existe). */
function blingCatalogoIdade(sync) {
  if (!sync || !sync.concluido_em) return sync && sync.em_andamento ? '<span class="text-[11px] text-slate-500">catálogo do Bling: sincronizando…</span>' : '';
  const t = Date.parse(sync.concluido_em);
  if (!t) return '';
  const hhmm = new Date(t).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  const d = Math.floor((Date.now() - t) / 86_400_000);
  const quando = d < 1 ? `atualizado às ${hhmm}` : d === 1 ? 'atualizado ontem' : `atualizado há ${d} dias`;
  const cor = sync.fresco ? 'text-slate-500' : 'text-amber-400';
  return `<span class="text-[11px] ${cor}">catálogo do Bling ${quando}</span>`;
}

/* ============ SUGESTÕES DE WHATSAPP (223) e LEADS (224) ============
   Duas telas irmãs: "com quem falar". A fronteira entre elas é JÁ COMPROU —
   Sugestões é quem comprou e sumiu, Leads é quem nunca converteu. As duas
   listam sem PII e abrem a ficha do plano 222 no clique do nome, que é de onde
   sai o telefone. Compartilham este render porque a diferença entre elas é a
   coluna e o chip, não a estrutura. */
let CONT_TAB = null;      // 'sugestoes' | 'leads' — qual tela está montada
let CONT_ROWS = [];
let CONT_TOTAL = 0;
let CONT_PAGE = 1;
const CONT_PER = 50;      // decisão do operador (2026-08-12): 50 por página, sem teto
let CONT_FILTRO = null;   // faixa (sugestões) ou grupo (leads)
let CONT_LOADING = false;
/* Plano 228 — estas telas passaram a espelhar a tabela de Clientes & Vendas: seta que
   expande os pedidos, atalho "informações do cliente" e cabeçalho clicável.
   O estado é PRÓPRIO (CONT_*), não reaproveitado do CLI_*: os dois módulos ficam vivos
   ao mesmo tempo no mesmo arquivo e só suportam um cliente aberto por vez cada um —
   compartilhar a variável faria abrir alguém em Leads fechar a linha aberta em Clientes.
   O que É compartilhado são as FUNÇÕES (fetchPedidosDeCliente, pedidosDoClienteHtml,
   abreFichaCliente): o backend continua um só, este plano não duplicou endpoint nenhum. */
let CONT_EXPANDED = null;      // cliente_id da linha aberta
let CONT_PED_EXPANDED = null;  // número do pedido aberto dentro dela
let CONT_SORT = { key: null, dir: -1 };   // null = a ordem padrão que o backend já aplica
let CONT_SEQ = 0;         // descarta resposta velha — mesmo idioma de CLI_FETCH_SEQ
let CONT_STATUS = {};     // cliente_id (string) -> [{vendedor_nome,primeiro_em}] — Plano 236, batch por página
// Plano 239 — mesmo idioma de CLI_LETRA/CLI_CANAL/CLI_VENDEDOR (Clientes & Vendas), mas
// com estado PRÓPRIO: cada aba reseta ao trocar (ver renderContato), sem vazar pra outra.
let CONT_LETRA = null;      // 'A'..'Z' — faixa alfabética acima da tabela
let CONT_CANAL = 'site';    // 'site' | 'off' — Plano 253b: mesmo site↔off exclusivo de Clientes & Vendas
let CONT_VENDEDOR = null;   // nome exato do Bling — só tem efeito com CONT_CANAL='off'
let CONT_OFF_TIPO = '';     // '' | 'fisica' | 'link' — Plano 272, espelho do de Clientes & Vendas

/* Os recortes de cada tela. `todas`/`todos` primeiro no objeto mas NÃO é o padrão:
   Sugestões nasce em 'todas' (o ranking por valor já resolve a ordem) e Leads nasce
   em 'cancelados' — o operador disse que são prioridade, por serem mais fáceis de
   converter (escolheram produto, preencheram dados, e algo travou). */
const CONT_CHIPS = {
  sugestoes: [['todas', 'Todas'], ['90_180', '90–180 dias'], ['180_365', '6–12 meses'],
              ['1_2a', '1–2 anos'], ['2a_mais', '2+ anos']],
  leads:     [['cancelados', 'Clientes Cancelados'], ['cadastro', 'Apenas Cadastro'], ['todos', 'Todos']],
};

async function fetchContato() {
  const qs = new URLSearchParams({ recorte: CONT_TAB, page: String(CONT_PAGE), per: String(CONT_PER) });
  if (CONT_FILTRO) qs.set(CONT_TAB === 'sugestoes' ? 'faixa' : 'grupo', CONT_FILTRO);
  /* Plano 228 — ordenação no SERVIDOR, como em Clientes & Vendas: a lista é paginada,
     então ordenar só as 50 linhas da página daria um "ranking" do pedaço visível.
     Sem `sort` o backend aplica a ordem padrão dele (mais gasto / mais recente). */
  if (CONT_SORT.key) { qs.set('sort', CONT_SORT.key); qs.set('dir', CONT_SORT.dir === 1 ? 'asc' : 'desc'); }
  if (CONT_LETRA) qs.set('letra', CONT_LETRA);                          // Plano 239
  qs.set('canal', CONT_CANAL);                                          // Plano 239/253b: sempre site ou off
  if (CONT_CANAL === 'off' && CONT_VENDEDOR) qs.set('vendedor', CONT_VENDEDOR);
  if (CONT_CANAL === 'off' && CONT_OFF_TIPO) qs.set('off_tipo', CONT_OFF_TIPO);
  CONT_LOADING = true;
  const s = ++CONT_SEQ;
  const j = await fetch('api/clientes.php?' + qs.toString(), { cache: 'no-store' })
    .then((r) => r.json()).catch(() => null);
  if (s !== CONT_SEQ) return;   // chegou fora de ordem: a busca seguinte manda
  CONT_LOADING = false;
  CONT_ROWS = (j && j.ok) ? (j.rows || []) : [];
  CONT_TOTAL = (j && j.ok) ? (j.total || 0) : 0;
  drawContato();
  // Plano 236: 1 chamada batch de "quem já chamou" pra página inteira — nunca 1 por linha.
  carregarStatusContato(CONT_ROWS.map((c) => c.cliente_id)).then((status) => { CONT_STATUS = status; drawContato(); });
}

function drawContato() {
  const el = $('cont-body'); if (!el) return;
  if (CONT_LOADING && !CONT_ROWS.length) { el.innerHTML = '<p class="text-sm text-slate-500 py-3">Carregando…</p>'; return; }
  if (!CONT_ROWS.length) { el.innerHTML = '<p class="text-sm text-slate-500 py-3">Ninguém neste recorte.</p>'; if ($('cont-pager')) $('cont-pager').innerHTML = ''; return; }

  const ehSug = CONT_TAB === 'sugestoes';
  const local = (c) => esc([c.local_cidade, c.local_estado].filter(Boolean).join(' / ') || '—');
  const podeVerFicha = (temPapel('admin') || temPapel('gestor') || temPapel('vendedor'));   // Plano 236/255: mesma regra de drawClientesTable
  const chevron = (aberto) => `<i data-lucide="chevron-right" class="w-3.5 h-3.5 inline text-slate-500 transition-transform ${aberto ? 'rotate-90 text-brand-blue' : ''}"></i>`;

  /* Plano 228 — MESMO atalho de Clientes & Vendas, no lugar do e-mail: ícone de crachá
     e o texto "informações do cliente" como um alvo só. Antes o nome era o botão da
     ficha e o e-mail ficava embaixo, exposto em toda linha sem servir para nada. */
  const fichaDe = (c) => podeVerFicha
    ? `<button type="button" class="cont-ficha inline-flex items-center gap-1 py-0.5 text-[11px] text-slate-500 hover:text-brand-cyan cursor-pointer" data-cid="${c.cliente_id}" aria-label="Ver informações de ${esc(c.nome || 'cliente')}" title="Ver informações do cliente"><i data-lucide="id-card" class="w-3.5 h-3.5 shrink-0"></i> informações do cliente</button>`
    : '';
  const nomeCel = (c, aberto) => {
    const chip = chipsContatoHtml(CONT_STATUS, c.cliente_id);   // Plano 236: quem já chamou
    return `<div class="min-w-0">${chevron(aberto)} <span class="text-white">${esc(c.nome || '—')}</span>${chip ? ` ${chip}` : ''}${fichaDe(c) ? `<br>${fichaDe(c)}` : ''}</div>`;
  };

  const colspan = ehSug ? 7 : 6;
  const body = CONT_ROWS.map((c) => {
    const aberto = CONT_EXPANDED === Number(c.cliente_id);
    const main = ehSug
      ? `<tr class="cont-row border-t border-line cursor-pointer hover:bg-ink-700/30" data-cid="${c.cliente_id}">
          <td class="py-2 pr-4 min-w-0">${nomeCel(c, aberto)}</td>
          <td class="py-2 pr-4">${tipoTag(c)}</td>
          <td class="py-2 pr-4 text-slate-400">${local(c)}</td>
          <td class="py-2 pr-4 text-slate-300 tnum">${diasTxt(c)}</td>
          <td class="py-2 pr-4 text-slate-400 whitespace-nowrap">${dmy(c.ultima_compra)}</td>
          <td class="py-2 pr-4 text-slate-300 tnum">${nf(c.total_pedidos)}</td>
          <td class="py-2 text-slate-300 tnum whitespace-nowrap">${brl(c.total_gasto)}</td></tr>`
      : `<tr class="cont-row border-t border-line cursor-pointer hover:bg-ink-700/30" data-cid="${c.cliente_id}">
          <td class="py-2 pr-4 min-w-0">${nomeCel(c, aberto)}</td>
          <td class="py-2 pr-4">${c.grupo === 'cancelados' ? gesTag('Cancelado', C.amber) : gesTag('Só cadastro', C.slate)}</td>
          <td class="py-2 pr-4 text-slate-400">${local(c)}</td>
          <td class="py-2 pr-4 text-slate-400 whitespace-nowrap">${dmy(c.data_criacao)}</td>
          <td class="py-2 pr-4 text-slate-300 tnum">${c.grupo === 'cancelados' ? nf(c.pedidos_cancelados) : '—'}</td>
          <td class="py-2 text-slate-400 whitespace-nowrap">${c.ultima_tentativa ? dmy(c.ultima_tentativa) : '—'}</td></tr>`;
    if (!aberto) return main;
    /* pedidosDoClienteHtml() é a MESMA de Clientes & Vendas e já mostra pedido
       cancelado com a etiqueta certa — é justamente o que Leads precisa mostrar.
       Sem sugestão de produto aqui: em Sugestões o assunto é a pessoa que sumiu, e
       em Leads não há histórico de compra do qual correlacionar coisa alguma. */
    return main + `<tr class="bg-ink-700/20"><td colspan="${colspan}" class="px-3 pb-3 pt-1">${pedidosDoClienteHtml(c.cliente_id, CONT_PED_EXPANDED)}</td></tr>`;
  }).join('');

  // Cabeçalho no padrão de Clientes & Vendas — font-medium é obrigatório: sem ele o
  // <th> herda o bold do navegador (era o "está em bold" do plano 217).
  // Plano 228: as colunas de dado viraram sortableTh (clicáveis). "Local" fica de fora
  // porque o backend ordena por cidade e estado em colunas separadas — um clique só
  // não expressa isso, e um sort por cidade ignorando o estado agruparia "Campinas/SP"
  // com "Campinas/RJ".
  const th = (t) => `<th class="pb-2 pr-4 font-medium">${t}</th>`;
  const cabec = ehSug
    ? sortableTh('Cliente', 'nome', CONT_SORT) + th('Tipo') + th('Local')
      + sortableTh('Sem comprar', 'dias_sem_comprar', CONT_SORT)
      + sortableTh('Última compra', 'ultima_compra', CONT_SORT)
      + sortableTh('Pedidos', 'total_pedidos', CONT_SORT)
      + sortableTh('Total gasto', 'total_gasto', CONT_SORT)
    : sortableTh('Cliente', 'nome', CONT_SORT)
      + sortableTh('Grupo', 'grupo', CONT_SORT) + th('Local')
      + sortableTh('Cadastrado em', 'data_criacao', CONT_SORT)
      + sortableTh('Tentativas', 'pedidos_cancelados', CONT_SORT)
      + sortableTh('Última tentativa', 'ultima_tentativa', CONT_SORT);

  // Mesmo recorte da tabela, em cartões para que a lista de Vendas caiba no telefone.
  const par = (rot, val) => `<div class="min-w-0"><div class="text-[10px] uppercase tracking-wide text-slate-500">${rot}</div><div class="text-slate-300 break-words">${val}</div></div>`;
  const cards = CONT_ROWS.map((c) => {
    const aberto = CONT_EXPANDED === Number(c.cliente_id);
    const card = `<div class="cont-row cursor-pointer rounded-xl border p-3 ${aberto ? 'border-brand-blue/40 bg-ink-700/20 rounded-b-none' : 'border-line'}" data-cid="${c.cliente_id}">
      <div class="min-w-0">${nomeCel(c, aberto)}</div>
      <div class="mt-1">${ehSug ? tipoTag(c) : c.grupo === 'cancelados' ? gesTag('Cancelado', C.amber) : gesTag('Só cadastro', C.slate)}</div>
      <div class="grid grid-cols-2 gap-x-3 gap-y-2 mt-3">
        ${par('Local', local(c))}
        ${ehSug ? `${par('Sem comprar', diasTxt(c))}${par('Última compra', dmy(c.ultima_compra))}${par('Pedidos', nf(c.total_pedidos))}${par('Total gasto', brl(c.total_gasto))}`
          : `${par('Cadastrado em', dmy(c.data_criacao))}${par('Tentativas', c.grupo === 'cancelados' ? nf(c.pedidos_cancelados) : '—')}${par('Última tentativa', c.ultima_tentativa ? dmy(c.ultima_tentativa) : '—')}`}
      </div></div>`;
    const drill = aberto ? `<div class="rounded-b-xl border border-t-0 border-brand-blue/40 bg-ink-700/20 px-3 pb-3 pt-1">${pedidosDoClienteHtml(c.cliente_id, CONT_PED_EXPANDED)}</div>` : '';
    return `<div class="mb-2">${card}${drill}</div>`;
  }).join('');
  el.innerHTML = `<div class="md:hidden">${cards}</div>${dicaOrdenarHtml(true)}<div class="hidden md:block overflow-x-auto"><table id="cont-table" class="w-full text-sm min-w-[720px]">
    <thead class="cont-thead-ext"><tr class="text-left text-[11px] uppercase tracking-wide text-slate-500">${cabec}</tr></thead>
    <tbody>${body}</tbody></table></div>`;

  // stopPropagation: sem ele, clicar no atalho da ficha ALTERNARIA a linha atrás do modal.
  el.querySelectorAll('.cont-ficha').forEach((b) => b.addEventListener('click', (e) => {
    e.stopPropagation();
    abreFichaCliente(b.dataset.cid, CONT_TAB);
  }));
  el.querySelectorAll('.cont-row').forEach((tr) => tr.addEventListener('click', (e) => {
    if (e.target.closest('a') || e.target.closest('.cont-ficha')) return;
    /* Number(), não a string do dataset: CLI_PEDIDOS_CACHE é um Map chaveado pelo
       cliente_id NUMÉRICO que fetchPedidosDeCliente() grava. Com a string, `has()`
       nunca dava hit e a linha ficava em "Carregando pedidos…" para sempre — mesmo
       com a resposta já no cache. Foi assim no primeiro teste em navegador. */
    const cid = Number(tr.dataset.cid);
    const abrindo = CONT_EXPANDED !== cid;
    CONT_EXPANDED = abrindo ? cid : null;
    CONT_PED_EXPANDED = null;          // trocar de cliente fecha o pedido que estava aberto
    drawContato();
    if (abrindo) fetchPedidosDeCliente(cid).then(() => drawContato());
  }));
  el.querySelectorAll('tr.ped-row').forEach((tr) => tr.addEventListener('click', (e) => {
    e.stopPropagation();
    if (selecaoDentroDaLinha(tr)) return;
    const num = tr.dataset.num;
    const abrindo = String(CONT_PED_EXPANDED) !== String(num);
    if (abrindo && window.pedidoDetalheTentarNovamente) window.pedidoDetalheTentarNovamente(num);
    CONT_PED_EXPANDED = abrindo ? num : null;
    drawContato();
  }));
  vincularCopiaNumeroPedido(el);
  // Plano 292 (T2) — mesmo bug e mesmo conserto de drawClientesTable, achado pelo
  // Planejador no navegador: `$('cont-table')` é o `<table>` INTEIRO, que também contém
  // a `.ped-hist-table` aninhada na linha expandida; escopar à própria `<thead>`
  // (`.cont-thead-ext`) evita que o bind externo pegue os th do histórico.
  bindSort($('cont-table').querySelector('.cont-thead-ext'), CONT_SORT, () => { CONT_PAGE = 1; CONT_EXPANDED = null; fetchContato(); });
  // Mesma tabela interna do histórico, agora em Sugestões/Leads — ordenação LOCAL.
  el.querySelectorAll('.ped-hist-table').forEach((t) => {
    bindSort(t, PED_HIST_SORT, () => drawContato());
    t.querySelectorAll('th[data-sort]').forEach((th) => th.addEventListener('click', (e) => e.stopPropagation()));
  });
  if (window.lucide) lucide.createIcons();
  drawContPager();
}

function drawContPager() {
  const wrap = $('cont-pager'); if (!wrap) return;
  // Plano 228: o cálculo da janela foi para pagerHtml() (app-shared.js) — era o mesmo
  // que renderPedidosPager() já fazia em app-loja.js, e mais duas telas passaram a
  // precisar dele neste plano.
  wrap.innerHTML = pagerHtml(CONT_PAGE, Math.max(1, Math.ceil(CONT_TOTAL / CONT_PER)), 'cont-page', true);
  wrap.querySelectorAll('.cont-page[data-page]').forEach((b) =>
    b.addEventListener('click', () => { CONT_PAGE = parseInt(b.dataset.page, 10); fetchContato(); }));
}

function renderContato(tab) {
  CONT_TAB = tab;
  CONT_ROWS = []; CONT_TOTAL = 0; CONT_PAGE = 1; CONT_STATUS = {};
  CONT_LETRA = null; CONT_CANAL = 'site'; CONT_VENDEDOR = null; CONT_OFF_TIPO = '';   // Plano 239/253b: reseta ao trocar de aba
  CLI_PEDIDOS_CACHE.clear();   // Plano 253: o cache pode ter vindo filtrado pelo canal de Clientes & Vendas
  CONT_FILTRO = tab === 'leads' ? 'cancelados' : 'todas';   // Leads nasce em Cancelados (prioridade do operador)
  chamReset(tab);   // Plano 236: some/reseta ao trocar de aba, como os filtros acima
  const ehSug = tab === 'sugestoes';
  const titulo = ehSug ? 'Sugestões de WhatsApp' : 'Leads';
  /* A tela se explica sozinha: sem esta linha, ninguém sabe por que um cliente que
     teve pedido cancelado NÃO aparece em Leads (é porque ele comprou noutra vez). */
  const nota = ehSug
    ? 'Quem já comprou e parou de comprar, do maior gasto para o menor. Quem nunca comprou está em Leads.'
    : 'Leads são pessoas que nunca compraram. Quem teve pedido cancelado mas comprou em outra ocasião aparece em Clientes & Vendas.';

  $('ges-body').innerHTML = `
    ${chamadosBlocoHtml(tab)}
    <div class="card rounded-2xl p-4">
      <div class="flex items-center gap-2 mb-1">
        <i data-lucide="${ehSug ? 'message-circle' : 'user-plus'}" class="w-4 h-4 text-brand-blue"></i>
        <h3 class="font-display font-semibold text-white text-sm">${titulo}</h3>
        <span id="cont-count" class="text-[12px] text-slate-500"></span>
      </div>
      <p class="text-[12px] text-slate-500 mb-3">${nota}</p>
      <div class="flex flex-wrap gap-1.5 mb-2 items-center">
        ${/* Ajuste do operador (18/08): os chips ficam num grupo glass ÚNICO, sem borda
             individual — mesmo visual dos filtros de Clientes & Vendas (linha ~691). */ ''}
        <div class="glass inline-flex max-w-full overflow-x-auto p-1 rounded-xl gap-1" role="group" aria-label="Filtros">
          ${CONT_CHIPS[tab].map(([k, rot]) => `<button type="button" data-cont-f="${k}" class="cont-fil min-h-11 px-3.5 text-sm rounded-lg cursor-pointer shrink-0 whitespace-nowrap">${rot}</button>`).join('')}
        </div>
        ${/* Plano 239 — mesmo chip único "Vendas OFF" do plano 238b, mesmo idioma visual. */ ''}
        <div class="glass inline-flex max-w-full overflow-x-auto p-1 rounded-xl gap-1" role="group" aria-label="Canal">
          <button type="button" class="cont-canal min-h-11 px-3.5 text-sm rounded-lg cursor-pointer shrink-0 whitespace-nowrap">Vendas OFF</button>
        </div>
      </div>
      <div id="cont-vendedor-row" class="flex flex-wrap gap-1.5 mb-2 hidden"></div>
      <div id="cont-letras" class="flex flex-nowrap overflow-x-auto max-w-full gap-1 mb-3" aria-label="Filtrar pela inicial do contato"></div>
      <div id="cont-body"></div>
      <div id="cont-pager" class="flex flex-wrap gap-1 mt-3"></div>
    </div>`;

  document.querySelectorAll('.cont-fil').forEach((b) => b.addEventListener('click', () => {
    CONT_FILTRO = b.dataset.contF; CONT_PAGE = 1; pintaContChips(); fetchContato();
  }));
  pintaContChips();
  // Plano 239 — toggle único, mesmo padrão do 238b: clica liga (canal=off), clica de
  // novo desliga; desligar limpa o sub-filtro de vendedor.
  // Plano 253b: desligado = 'site' (não mais 'todos') — mesmo exclusivo de Clientes & Vendas.
  // Em Leads, site = quem NUNCA teve pedido da loja física (o cadastro-puro mora aqui).
  document.querySelectorAll('.cont-canal').forEach((b) => b.addEventListener('click', () => {
    CONT_CANAL = (CONT_CANAL === 'off') ? 'site' : 'off';
    CONT_VENDEDOR = null; CONT_OFF_TIPO = '';
    CONT_PAGE = 1; pintaContCanal(); drawContVendedor(); fetchContato();
  }));
  pintaContCanal();
  drawContVendedor();
  drawContLetras();
  bindChamadosToggle(tab);   // Plano 236
  lucide.createIcons();
  fetchContato();
}

// Plano 239 — mesmo idioma visual de pintaCliCanal/drawCliVendedor/drawCliLetras
// (Clientes & Vendas), com classes/estado PRÓPRIOS (cont-*/CONT_*): as duas telas não
// renderizam ao mesmo tempo, mas usar seletores compartilhados seria um acidente à espera
// de acontecer se isso mudar. Sem extrair um helper genérico — a versão de Clientes já
// está testada e mexer nela por uma reutilização não pedida não vale o risco (plano diz
// "extrair só se sair de graça"; aqui não sai).
function pintaContCanal() {
  document.querySelectorAll('.cont-canal').forEach((b) => {
    const on = CONT_CANAL === 'off';
    b.classList.toggle('bg-brand-blue', on); b.classList.toggle('text-white', on);
    b.classList.toggle('font-medium', on);   b.classList.toggle('text-slate-400', !on);
    b.setAttribute('aria-pressed', String(on));
  });
}
function drawContVendedor() {
  const wrap = $('cont-vendedor-row'); if (!wrap) return;
  wrap.classList.toggle('hidden', CONT_CANAL !== 'off');
  if (CONT_CANAL !== 'off') { wrap.innerHTML = ''; return; }
  const chip = (v, rot, on) => `<button type="button" data-vend="${esc(v)}" class="cont-vend min-h-9 px-3 text-[13px] rounded-lg cursor-pointer ${on ? 'bg-brand-blue text-white font-medium' : 'text-slate-400 border border-line'}">${esc(rot)}</button>`;
  wrap.innerHTML = chip('', 'Todos', !CONT_VENDEDOR)
    + VENDEDORES_OFF.map((v) => chip(v, vendCurto(v), CONT_VENDEDOR === v)).join('')
    + `<span class="w-3"></span>` + tipoChips('cont-tipo', CONT_OFF_TIPO);   // Plano 272
  wrap.querySelectorAll('.cont-vend').forEach((b) => b.addEventListener('click', () => {
    CONT_VENDEDOR = b.dataset.vend || null;
    CONT_PAGE = 1; drawContVendedor(); fetchContato();
  }));
  wrap.querySelectorAll('.cont-tipo').forEach((b) => b.addEventListener('click', () => {
    CONT_OFF_TIPO = b.dataset.tipo || '';
    CONT_PAGE = 1; drawContVendedor(); fetchContato();
  }));
}
function drawContLetras() {
  const el = $('cont-letras'); if (!el) return;
  const chip = (letra, rot) => `<button type="button" data-letra="${letra}" class="cont-letra shrink-0 min-h-11 px-2.5 text-[12px] rounded-md cursor-pointer ${CONT_LETRA === letra ? 'bg-brand-blue text-white font-medium' : 'text-slate-400 hover:text-white'}">${rot}</button>`;
  el.innerHTML = chip('', 'Todas') + LETRAS_AZ.map((l) => chip(l, l)).join('');
  el.querySelectorAll('.cont-letra').forEach((b) => b.addEventListener('click', () => {
    CONT_LETRA = b.dataset.letra || null;
    CONT_PAGE = 1; drawContLetras(); fetchContato();
  }));
}

function pintaContChips() {
  // Mesmas classes de pintaCliFiltros (C&V): sem borda individual — o contorno é do
  // grupo glass. Ajuste do operador, 18/08/2026.
  document.querySelectorAll('.cont-fil').forEach((x) => {
    const on = x.dataset.contF === CONT_FILTRO;
    x.classList.toggle('bg-brand-blue', on); x.classList.toggle('text-white', on);
    x.classList.toggle('font-medium', on);   x.classList.toggle('text-slate-400', !on);
    x.setAttribute('aria-pressed', String(on));
  });
}

/* Plano 251 — implementação isolada em app-financeiro.js. */
function renderFinanceiro() { return FinanceiroUI.render(); }

function renderProdutos() {
  $('ges-body').innerHTML = `
    <div class="card rounded-2xl p-4 space-y-3">
      <div class="flex flex-wrap gap-2 items-center">
        <div class="flex gap-1" id="prod-filtros">
          <button data-f="todos"    class="pf-btn cursor-pointer px-3 py-1.5 text-sm rounded-lg bg-brand-blue text-white">Todos</button>
          <button data-f="ativos"   class="pf-btn cursor-pointer px-3 py-1.5 text-sm rounded-lg text-slate-400">Ativos</button>
          <button data-f="inativos" class="pf-btn cursor-pointer px-3 py-1.5 text-sm rounded-lg text-slate-400">Inativos</button>
        </div>
        <input id="prod-busca" placeholder="buscar por nome ou SKU · Enter busca no catálogo" class="flex-1 min-w-[200px] bg-ink-700/60 border border-line rounded-lg px-3 py-2 text-sm text-white outline-none focus:border-brand-blue">
        <button id="prod-recarregar" class="cursor-pointer px-3 py-2 rounded-lg bg-brand-blue text-white hover:bg-brand-blue/90 text-sm">Recarregar</button>
        ${/* Plano 300: quem edita (EDICAO_PRODUTO) não é mais "somente leitura" */ ''}${window.__EDICAO_PRODUTO ? '' : gesTag('somente leitura', C.cyan)}
        <span id="prod-bling-selo">${blingCatalogoIdade(PROD_BLING_SYNC)}</span>
      </div>
      <!-- Plano 295 (T2) — revisão do Planejador (texto ainda misturava fontes: dizia
           "Espelho da Loja Integrada" logo de cara e trazia o selo de frescor da LI
           (catalogoIdade/LOJA_MTIME) ao lado do "somente leitura"). Fonte do estoque e
           da busca é o Bling; a LI só entra na listagem "sem busca" (principais ao
           vivo) — o parágrafo abaixo diz isso na ordem certa, e o selo que sobra é só
           o do Bling (blingCatalogoIdade, já existia). -->
      <p class="text-[11px] text-slate-500">Estoque ao vivo do Bling: físico e virtual por tamanho — a Loja Integrada recebe o virtual automaticamente. Sem busca: principais ao vivo da Loja Integrada (use <b>Ativos</b> p/ evitar rascunhos). Digitando: busca no catálogo do Bling. ${window.__EDICAO_PRODUTO ? 'Clique no produto para ver estoque e preço por tamanho; para mudar nome, preço, estoque ou fotos, abra o produto e clique em <b>Editar produto</b>.' : 'Clique no produto para ver estoque e preço por tamanho. Para alterar produto, use o painel do Bling.'}</p>
    </div>
    <div class="card rounded-2xl p-2 sm:p-4 mt-3 overflow-x-auto"><p id="prod-alinh-aviso" class="text-[11px] text-slate-500 px-2 pb-2 empty:hidden" role="status"></p><p id="prod-preco-frescor" class="text-[11px] text-slate-500 px-2 pb-2 empty:hidden"></p><div id="prod-list"><p class="text-sm text-slate-500 p-3">Carregando…</p></div></div>
    ${/* Plano 228: "Carregar mais" virou paginação numerada + itens por página, a pedido
          do operador ("fica melhor para visualização"). O seletor 20/50/100 é o mesmo
          componente que app-loja.js já usa em Pedidos e Clientes. */ ''}
    <div class="flex flex-wrap items-center gap-2 mt-3">
      <label class="text-xs text-slate-400">por página
        <select id="prod-per" class="ml-1 min-h-9 bg-ink-700/60 border border-line rounded-lg px-2 py-1 text-sm text-white cursor-pointer">
          ${[20, 50, 100].map((n) => `<option value="${n}"${n === PROD_PER ? ' selected' : ''}>${n}</option>`).join('')}
        </select>
      </label>
      <span id="prod-contagem" class="text-[11px] text-slate-500"></span>
      <div id="prod-pager" class="flex flex-wrap items-center gap-1 ml-auto"></div>
    </div>`;
  document.querySelectorAll('.pf-btn').forEach((b) => b.addEventListener('click', () => {
    PROD_FILTRO = b.dataset.f;
    document.querySelectorAll('.pf-btn').forEach((x) => { const on = x.dataset.f === PROD_FILTRO; x.classList.toggle('bg-brand-blue', on); x.classList.toggle('text-white', on); x.classList.toggle('text-slate-400', !on); });
    // filtro é do CATÁLOGO — sai do modo busca (senão carregarProdutos() descartaria a
    // própria resposta por achar que uma busca ainda está ativa).
    $('prod-busca').value = ''; PROD_MODO_BLING = false;
    mostrarAvisoAlinhamento();   // Plano 302: ocultos da aba escolhida
    carregarProdutos(true);
  }));
  $('prod-recarregar').addEventListener('click', () => { $('prod-busca').value = ''; PROD_MODO_BLING = false; carregarProdutos(true); });
  $('prod-per').addEventListener('change', (e) => {
    if (PROD_MODO_BLING) return;         // busca no Bling é lista curta, sem paginador local
    PROD_PER = parseInt(e.target.value, 10) || 20;
    PROD_PAGE = 1;                       // trocar o tamanho da página invalida o número dela
    drawProdutos(PROD_VISTA);
  });
  /* Plano 295 (T3) — a busca por nome/SKU passou a consultar o espelho do Bling
     (api/produtos_busca_bling.php), não mais o índice local da LI. Debounce de 250ms no
     "digitando" pra não disparar 1 request por tecla; Enter pula a espera. Campo vazio
     volta pro catálogo ao vivo da LI (PROD_ROWS), sem chamar o Bling à toa. */
  $('prod-busca').addEventListener('input', () => {
    const q = $('prod-busca').value.trim();
    PROD_PAGE = 1;
    clearTimeout(PROD_BUSCA_DEBOUNCE);
    if (!q) { voltarAoCatalogo(); return; }
    PROD_BUSCA_DEBOUNCE = setTimeout(() => buscarBlingEspelho(q), 250);
  });
  $('prod-busca').addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    clearTimeout(PROD_BUSCA_DEBOUNCE);
    const q = $('prod-busca').value.trim();
    if (!q) { voltarAoCatalogo(); return; }
    buscarBlingEspelho(q);
  });
  atualizarSeloBling();   // frescor do espelho, independente de o operador já ter buscado
  carregarAlinhamento();   // Plano 302: uma vez por carregamento, em paralelo com a 1ª carga da LI
  carregarProdutos(true);
}

/* Frescor do espelho do Bling, mostrado assim que a página abre — sem esperar a
   primeira busca (o operador pode querer saber se vale a pena buscar antes de digitar). */
async function atualizarSeloBling() {
  const j = await fetch('api/produtos_busca_bling.php?q=', { cache: 'no-store' }).then((r) => r.json()).catch(() => null);
  if (!j || !j.ok) return;
  PROD_BLING_SYNC = j.sync || null;
  const selo = $('prod-bling-selo');
  if (selo) selo.innerHTML = blingCatalogoIdade(PROD_BLING_SYNC);
}

/* Plano 295 (T3) — busca no ESPELHO do Bling (bling_produtos), agrupada por pai. Troca
   a antiga busca local (buscarIndice/idxToProdutoRow, índice da LI) — o catálogo de
   referência agora é o do Bling, mesma fonte do estoque físico/virtual do T1. */
/* Campo de busca esvaziado: sai do modo Bling e volta pro catálogo ao vivo da LI. Se
   PROD_ROWS já tem produto (carregarProdutos anterior terminou — ou não foi
   descartado pela corrida acima), só redesenha; vazio (a corrida descartou a ÚNICA
   carga que tinha rodado, ou a página nem chegou a carregar) busca de novo, em vez de
   mostrar "Nenhum produto no filtro" sem nunca ter tentado. */
function voltarAoCatalogo() {
  PROD_MODO_BLING = false;
  if (PROD_ROWS.length) drawProdutos(PROD_ROWS);
  else carregarProdutos(true);
}

async function buscarBlingEspelho(q) {
  const seq = ++PROD_BLING_BUSCA_SEQ;
  ++PROD_CARGA_SEQ;   // invalida qualquer carregarProdutos() em voo (a busca venceu a corrida)
  $('prod-list').innerHTML = '<p class="text-sm text-slate-500 p-3">Buscando no Bling…</p>';
  const j = await fetch('api/produtos_busca_bling.php?q=' + encodeURIComponent(q), { cache: 'no-store' })
    .then((r) => (r.ok ? r.json() : null)).catch(() => null);
  if (seq !== PROD_BLING_BUSCA_SEQ) return;   // o operador já digitou de novo — descarta esta resposta
  const selo = $('prod-bling-selo');
  if (!j || !j.ok) {
    $('prod-list').innerHTML = '<p class="text-sm text-brand-red p-3">Não consegui buscar no Bling agora.</p>';
    return;
  }
  PROD_BLING_SYNC = j.sync || null;
  if (selo) selo.innerHTML = blingCatalogoIdade(PROD_BLING_SYNC);
  PROD_MODO_BLING = true;
  drawProdutosBling(j.produtos || []);
}

/* Lista de resultados da busca no Bling: nome, preço, imagem e estoque VIRTUAL total do
   espelho (soma das variações, ou o próprio produto quando é simples). Sem paginador
   local — o servidor já limita (bling_produtos_buscar_agrupado, até 40). */
/* === Plano 300: preço no resumo === (deploy/test-produtos-preco-variacao.mjs extrai este bloco)
   Card fechado da busca: um valor quando todos os tamanhos custam o mesmo, FAIXA quando
   diferem, "promoção" quando algum tamanho está em promoção (a faixa usa o preço que o
   cliente paga). Fonte: espelhos locais (api/produtos_preco_bling.php) — catálogo da LI de
   até 1 dia —, por isso SEM alerta de balcão aqui (só na ficha aberta, ao vivo) e com o
   frescor à vista. Uma chamada por página (≤ 100 códigos por chamada). */
function precoResumoHtml(lista) {
  const efetivo = [], cheios = [];
  let promo = false;
  (lista || []).forEach((x) => {
    if (!x || x.site_cheio == null) return;
    const c = Number(x.site_cheio), pr = x.site_promocional != null ? Number(x.site_promocional) : null;
    const emPromo = pr != null && pr > 0 && pr < c;
    if (emPromo) promo = true;
    cheios.push(c); efetivo.push(emPromo ? pr : c);
  });
  if (!efetivo.length) return null;
  const min = Math.min(...efetivo), max = Math.max(...efetivo);
  const faixa = Math.abs(max - min) >= 0.0095 ? `${brl(min)} – ${brl(max)}` : brl(min);
  return ` · <span class="tnum ${promo ? 'preco-promo font-medium' : 'text-slate-300'}">${faixa}</span>${promo ? ' <span class="preco-promo text-[10px] font-semibold uppercase tracking-wide">promoção</span>' : ''}`;
}
async function carregarPrecosResumo(rows) {
  const codigos = [...new Set(rows.flatMap((p) => p.codigos_variacoes || []).filter(Boolean))];
  if (!codigos.length) return;
  const precos = {}; let maisAntigo = null;
  for (let i = 0; i < codigos.length; i += 100) {
    const j = await fetch('api/produtos_preco_bling.php?codigos=' + encodeURIComponent(codigos.slice(i, i + 100).join(',')), { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null)).catch(() => null);
    if (j && j.ok && j.precos) Object.assign(precos, j.precos);
  }
  // Corrida (mesma classe do PROD_BLING_BUSCA_SEQ, Plano 295): se outra busca ou a lista da LI
  // já foi desenhada enquanto o lote voltava, os slots por posição são de OUTRA lista — não toca.
  if (PROD_VISTA !== rows) return;
  rows.forEach((p, i) => {
    const lista = (p.codigos_variacoes || []).map((c) => precos[c]);
    lista.forEach((x) => { if (x && x.site_atualizado_em && (!maisAntigo || x.site_atualizado_em < maisAntigo)) maisAntigo = x.site_atualizado_em; });
    const html = precoResumoHtml(lista);
    const slot = document.querySelector(`[data-preco-resumo="${i}"]`);
    if (slot && html) slot.innerHTML = html;
  });
  const fr = $('prod-preco-frescor');
  if (fr && maisAntigo) {
    const d = new Date(maisAntigo);
    fr.textContent = `Preços da lista: catálogo do site de ${d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })} ${d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })} — o preço ao vivo aparece ao abrir o produto.`;
  }
}
/* === fim preço no resumo === */

function drawProdutosBling(rows) {
  PROD_VISTA = rows;
  PROD_MODO_BLING = true;
  const list = $('prod-list');
  const pager = $('prod-pager'); if (pager) pager.innerHTML = '';
  const cont = $('prod-contagem'); if (cont) cont.textContent = rows.length ? `${nf(rows.length)} no Bling` : '';
  if (!rows.length) { list.innerHTML = '<p class="text-sm text-slate-500 p-3">Nenhum produto no Bling com esse termo.</p>'; return; }
  list.innerHTML = rows.map((p, i) => `
    <div class="prod-parent-bling border-b border-line" data-i="${i}">
      <div class="flex items-center gap-2 sm:gap-3 py-3 px-2">
        <button class="prod-exp-bling flex items-center gap-2 sm:gap-3 flex-1 min-w-0 text-left cursor-pointer hover:opacity-80">
          <i data-lucide="chevron-right" class="prod-chev w-4 h-4 text-slate-400 transition-transform shrink-0"></i>
          ${/* Plano 299: a imagem ESTÁVEL da LI (achada pelo SKU) antes do link assinado do Bling */ ''}${prodThumbHtml(p.imagem_li || p.imagem)}
          <span class="flex-1 min-w-0"><span class="text-white">${esc(p.nome)}</span>
            <span class="block text-[11px] text-slate-500">${esc(p.sku)}${p.variacoes ? ` · ${nf(p.variacoes)} variações` : ''}<span data-preco-resumo="${i}">${p.preco != null ? ' · ' + brl(p.preco) : ''}</span></span></span>
        </button>
        ${prodBlingTotalHtml(p.estoque_virtual_total)}
      </div>
      <div class="prod-detail hidden pb-3 px-2"></div>
    </div>`).join('');
  list.querySelectorAll('.prod-parent-bling').forEach((node) => {
    const row = rows[+node.dataset.i];
    node.querySelector('.prod-exp-bling').addEventListener('click', () => toggleProdutoBling(node, row));
  });
  lucide.createIcons();
  carregarPrecosResumo(rows);   // Plano 300: valor/faixa por página, em lote
}

/* FrontEnd 295 — total VIRTUAL do espelho na linha da busca. Rotulado (é o virtual, não o
   físico) e negativo aparece como está: "esgotado" para -1 escondia justamente o caso que
   mais importa (já vendeu além do estoque). */
function prodBlingTotalHtml(v) {
  const n = Number(v) || 0;
  const cor = n < 0 ? 'text-brand-red font-semibold' : n === 0 ? 'text-brand-red' : 'text-slate-300';
  return `<span class="w-16 sm:w-20 text-right shrink-0 leading-tight"><span class="block text-[10px] uppercase tracking-wide text-slate-500">virtual</span><span class="text-[12px] tnum ${cor}">${n === 0 ? 'esgotado' : nf(n) + ' un'}</span></span>`;
}

/* Plano 295 (T3) — abrir um resultado da busca no Bling: 1) tenta a LI pelo SKU (a
   ficha vira a de SEMPRE — fetchVariacoes/varTableRO com físico/virtual do T1, sem
   marca nenhuma); 2) sem par na LI, mostra as variações do PRÓPRIO espelho do Bling
   (bling_produtos_variacoes, via ?pai=), com a marca "só no Bling" — e o físico/virtual
   AINDA vem do Bling (T1 não depende da LI, só do SKU). Nunca quebra "quem comprou
   este também levou": carregarCorrelacaoProduto() é a MESMA dos dois caminhos, e ela
   lê de pedido_itens — não tem nada a ver com LI nem Bling. */
async function toggleProdutoBling(node, row) {
  const det = node.querySelector('.prod-detail');
  const chev = node.querySelector('.prod-chev');
  if (!det.classList.contains('hidden')) { det.classList.add('hidden'); chev.style.transform = ''; return; }
  chev.style.transform = 'rotate(90deg)'; det.classList.remove('hidden');
  det.innerHTML = '<p class="text-xs text-slate-500 py-2">Carregando…</p>';

  const estoqueBlingDe = async (skus) => (skus.length
    ? fetch('api/produtos_estoque_bling.php?codigos=' + encodeURIComponent(skus.join(',')), { cache: 'no-store' })
        .then((r) => (r.ok ? r.json() : null)).then((j) => (j && j.ok ? j.estoques : null)).catch(() => null)
    : null);

  const pai = row.sku ? await produtoPorSku(row.sku).catch(() => null) : null;
  if (pai) {
    let vars = (pai.filhos && pai.filhos.length) ? await fetchVariacoes(pai) : [];
    if (!vars.length) {
      const e = await lojaProxy('produto_estoque/' + pai.id).then((j) => (j && j.data) || null).catch(() => null);
      vars = [{ ...pai, _qtd: e ? qtdDe(e) : null }];
    }
    if (vars.length) {
      vars = filtrarVarsAlinhadas(vars);   // Plano 302: só o tamanho alinhado na ficha e no modal
      if (!vars.length) { det.innerHTML = PROD_SEM_TAMANHO_ALINHADO; return; }
      const [estoqueBling, precosFicha] = await Promise.all([estoqueBlingDe(vars.map((o) => o.sku).filter(Boolean)), carregarPrecosFicha(vars)]);
      // Plano 296 (T2) — mesmo botão "Editar produto" de toggleProdutoParent; o "pai" aqui
      // vem de produtoPorSku (id, não produto_id) — normaliza pro shape que o modal espera.
      const rowLI = { produto_id: String(pai.id), nome: pai.nome || row.nome };
      det.innerHTML = produtoEditarBtnHtml() + varTableRO(vars, estoqueBling, precosFicha) + '<div class="prod-correl"></div>';
      peLigarBotaoEditar(det, rowLI, vars, estoqueBling, () => { toggleProdutoBling(node, row); toggleProdutoBling(node, row); });
      carregarCorrelacaoProduto(pai.nome || row.nome, det.querySelector('.prod-correl'));
      return;
    }
  }

  /* Plano 302: a busca já não devolve produto "só no Bling" (bling_produtos_buscar_agrupado
     filtra no servidor), então este ramo deixou de ser o caminho normal. Fica como rede de
     segurança: se produtoPorSku falhar (LI fora do ar) a ficha ainda mostra o estoque do Bling,
     em vez de "Produto não encontrado". */
  const j = await fetch('api/produtos_busca_bling.php?pai=' + encodeURIComponent(row.id), { cache: 'no-store' }).then((r) => r.json()).catch(() => null);
  const variacoes = (j && j.ok && j.variacoes) || [];
  // Plano 299 (d): só no Bling — o ramo ?pai= traz o link FRESCO; a miniatura da linha usa ele
  if (j && j.imagem && !row.imagem_li) {
    const slot = node.querySelector('.prod-exp-bling .prod-thumb');
    if (slot) slot.outerHTML = prodThumbHtml(j.imagem);
  }
  if (!variacoes.length) { det.innerHTML = '<p class="text-xs text-slate-500 py-2">Produto não encontrado.</p>'; return; }
  // só no Bling: sem id na LI, carregarPrecosFicha traz só o balcão ao vivo (a célula diz "balcão")
  const varsPreco = variacoes.map((v) => ({ sku: v.sku }));
  const [estoqueBling, precosFicha] = await Promise.all([estoqueBlingDe(variacoes.map((v) => v.sku).filter(Boolean)), carregarPrecosFicha(varsPreco)]);
  const varsBling = variacoes.map((v) => ({ sku: v.sku, nome: v.nome, ativo: true, _qtd: v.estoque }));
  det.innerHTML = `<p class="text-[11px] mb-2">${gesTag('só no Bling', C.amber)} <span class="text-slate-500">este produto não tem par na Loja Integrada — sem imagem nem link do site.</span></p>`
    + varTableRO(varsBling, estoqueBling, precosFicha) + '<div class="prod-correl"></div>';
  carregarCorrelacaoProduto(row.nome, det.querySelector('.prod-correl'));
}

/* === Plano 302: só o alinhado entre LI e Bling === (deploy/test-produtos-alinhamento-dom.mjs extrai este bloco)
   Pedido do Loponte (25/09): a página Produtos mostra só o que existe NOS DOIS lados.
   api/produtos_alinhamento.php (lê os dois espelhos locais) -> {ok, skus:[MAIÚSCULAS],
   pais:[ids LI], ocultos, atualizado_em}. Uma chamada por carregamento da página, em
   paralelo com a primeira carga da LI. Regras do front:
     · a linha (pai) fora de `pais` sai ANTES de paginar (em carregarProdutos), senão a
       página nasceria menor do que promete;
     · na ficha e no modal só entram os tamanhos cujo SKU (sem caixa) está em `skus`;
     · falha do endpoint = NÃO filtra nada, e o aviso diz isso — nunca esconder tudo. */
let PROD_ALINH = null;           // null = ainda não respondeu; {ok:false} = falhou; {ok:true, pais:Set, skus:Set, ...}
let PROD_ALINH_P = null;         // a promessa da chamada, pra carregarProdutos esperar sem chamar de novo
const PROD_SEM_TAMANHO_ALINHADO = '<p class="text-xs text-slate-500 py-2">Nenhum tamanho deste produto bate entre Loja Integrada e Bling agora.</p>';
function carregarAlinhamento() {
  PROD_ALINH = null;
  PROD_ALINH_P = fetch('api/produtos_alinhamento.php', { cache: 'no-store' })
    .then((r) => (r.ok ? r.json() : null)).catch(() => null)
    .then((j) => {
      PROD_ALINH = j && j.ok && Array.isArray(j.pais) && Array.isArray(j.skus)
        ? { ok: true, pais: new Set(j.pais.map(String)), skus: new Set(j.skus.map((x) => String(x).toUpperCase())), ocultos: j.ocultos || null, atualizado_em: j.atualizado_em || null }
        : { ok: false };
      mostrarAvisoAlinhamento();
      return PROD_ALINH;
    });
  return PROD_ALINH_P;
}
// linhas da listagem da LI: fica só o pai que tem >= 1 tamanho alinhado (sem alinhamento: todas)
function filtrarPaisAlinhados(rows) {
  if (!PROD_ALINH || !PROD_ALINH.ok) return rows;
  return rows.filter((r) => PROD_ALINH.pais.has(String(r.produto_id)));
}
// tamanhos da ficha/modal: só SKU alinhado, comparado sem caixa (sem alinhamento: todos)
function filtrarVarsAlinhadas(vars) {
  if (!PROD_ALINH || !PROD_ALINH.ok) return vars;
  return vars.filter((v) => v.sku && PROD_ALINH.skus.has(String(v.sku).toUpperCase()));
}
/* Aviso de quantos ficaram de fora, pela aba. Formato novo {ativos:{produtos,tamanhos},
   inativos:{...}}: Ativos e Inativos dizem produtos + tamanhos da própria aba; Todos diz só
   os PRODUTOS, separando ativos de inativos — revisão do Planejador com dado real: a soma
   ("2.895 produtos e 10.248 tamanhos") era quase toda rascunho/produto antigo INATIVO da LI
   e assustava. Formato antigo {produtos, tamanhos}: o mesmo número em qualquer aba. */
const prodAlinhPlural = (n, um, varios) => `${nf(n)} ${n === 1 ? um : varios}`;
function avisoAlinhamentoTexto(alinh, filtro) {
  if (!alinh) return '';
  if (!alinh.ok) return 'Não consegui conferir o alinhamento entre Loja Integrada e Bling agora — mostrando tudo.';
  const oc = alinh.ocultos;
  if (!oc) return '';
  const fim = (total) => ` ${total === 1 ? 'oculto' : 'ocultos'} por não baterem entre Loja Integrada e Bling.`;
  const num = (x) => Number(x || 0);
  const novo = !!(oc.ativos || oc.inativos);
  if (novo && filtro !== 'ativos' && filtro !== 'inativos') {
    const a = num(oc.ativos && oc.ativos.produtos), i = num(oc.inativos && oc.inativos.produtos);
    if (!a && !i) return '';
    const partes = a && i ? `${prodAlinhPlural(a, 'produto ativo', 'produtos ativos')} e ${prodAlinhPlural(i, 'inativo', 'inativos')}`
      : a ? prodAlinhPlural(a, 'produto ativo', 'produtos ativos') : prodAlinhPlural(i, 'produto inativo', 'produtos inativos');
    return partes + fim(a + i);
  }
  const o = novo ? (filtro === 'ativos' ? oc.ativos : oc.inativos) || {} : oc;
  const p = num(o.produtos), t = num(o.tamanhos);
  if (!p && !t) return '';
  const partes = [p ? prodAlinhPlural(p, 'produto', 'produtos') : '', t ? prodAlinhPlural(t, 'tamanho', 'tamanhos') : ''].filter(Boolean).join(' e ');
  return partes + fim(p + t);
}
function mostrarAvisoAlinhamento() {
  const el = $('prod-alinh-aviso'); if (!el) return;
  el.textContent = avisoAlinhamentoTexto(PROD_ALINH, PROD_FILTRO);
  const falhou = !!(PROD_ALINH && !PROD_ALINH.ok);   // a falha em âmbar (troca a cor, não soma — senão o cinza vence)
  el.classList.toggle('text-brand-amber', falhou); el.classList.toggle('text-slate-500', !falhou);
}
/* === fim alinhamento === */

/* Plano 228 — true enquanto a API ainda tem produto para dar.
   Sem meta.total_count: heurística — última página cheia sugere que há mais (plano 051). */
function produtosTemMais() {
  return PROD_TOTAL != null ? PROD_OFFSET < PROD_TOTAL : PROD_ULTIMO_CHEIO;
}

/* um bloco de 80 da LI (principais, já filtrados pelo alinhamento) acrescentado a PROD_ROWS.
   `seqDoLaco` (só nos blocos extras da 1ª página): se outra carga começou enquanto este
   bloco voava, a resposta é descartada inteira — senão entraria no PROD_ROWS/PROD_OFFSET
   da carga NOVA (outra aba, outro offset). */
async function carregarBlocoProdutos(reset, seqDoLaco) {
  const limit = 80;
  let path = `produto/?limit=${limit}&offset=${PROD_OFFSET}`;
  if (PROD_FILTRO === 'ativos') path += '&ativo=true';
  if (PROD_FILTRO === 'inativos') path += '&ativo=false';
  const j = await lojaProxy(path);
  if (PROD_ALINH_P) await PROD_ALINH_P;
  if (seqDoLaco != null && seqDoLaco !== PROD_CARGA_SEQ) return 0;
  const objs = (j && j.data && j.data.objects) || [];
  const meta = j && j.data && j.data.meta;
  if (meta && typeof meta.total_count === 'number') PROD_TOTAL = meta.total_count;
  PROD_OFFSET += objs.length;
  PROD_ULTIMO_CHEIO = objs.length === limit;
  // só produtos principais: normal + pai (atributo). Esconde filhos (atributo_opcao) e removidos (lixeira).
  const principais = objs.filter((o) => o.tipo !== 'atributo_opcao' && !o.removido)
    .map((o) => ({ produto_id: String(o.id), nome: prodNome(o), sku: o.sku || '', ativo: !!o.ativo, comVariacao: o.tipo === 'atributo', filhos: o.filhos || [] }));
  // Plano 302: só o pai alinhado LI×Bling (esperado acima) — ANTES de paginar
  const novos = filtrarPaisAlinhados(principais);
  PROD_ROWS = reset ? novos : PROD_ROWS.concat(novos);
  return objs.length;
}

// carrega principais ao vivo, paginando por offset. reset=true zera e busca a 1ª página.
async function carregarProdutos(reset) {
  const seq = ++PROD_CARGA_SEQ;
  if (reset) { PROD_ROWS = []; PROD_OFFSET = 0; PROD_TOTAL = null; PROD_PAGE = 1; PROD_ULTIMO_CHEIO = true; }
  if (reset && !PROD_MODO_BLING) $('prod-list').innerHTML = '<p class="text-sm text-slate-500 p-3">Carregando…</p>';
  await carregarBlocoProdutos(reset);
  /* Plano 302 (revisão do Planejador, dado real): com o filtro do alinhamento, o 1º bloco
     de 80 da LI virava 13 linhas e a 1ª página nascia "1–13 de 13+". Na carga inicial,
     busca mais blocos ANTES de desenhar até a página encher — mesma trava dupla do
     garantirProdutosAte (LI esgotada / bloco vazio / 40 voltas), sem desenhar no meio e
     parando na hora se outra carga ou uma busca começar (PROD_CARGA_SEQ mudou). */
  for (let guarda = 0; reset && seq === PROD_CARGA_SEQ && PROD_ROWS.length < PROD_PER && produtosTemMais() && guarda < 40; guarda++) {
    if (!(await carregarBlocoProdutos(false, seq))) break;
  }
  /* Plano 295 — corrida achada pelo Planejador no navegador (dado real): se o operador
     digita uma busca no Bling ANTES desta carga (os "principais ao vivo" da LI, mais
     lenta) terminar, ela chegava DEPOIS e sobrescrevia o resultado da busca — "digitei
     'camiseta oversized freedom' com a página recém-aberta e a lista voltou a ser a
     dos principais". Descarta quando: (a) uma carga MAIS NOVA já começou (filtro,
     recarregar, outra página) — `seq` mudou; (b) tem busca ativa — campo com termo OU
     já em modo Bling (a busca venceu a corrida). PROD_ROWS/PROD_OFFSET/PROD_TOTAL
     ficam atualizados mesmo descartando o desenho: quando a busca for limpa, o
     catálogo já carregado aparece sem precisar buscar de novo. */
  if (seq !== PROD_CARGA_SEQ) return;
  const buscaAtiva = PROD_MODO_BLING || !!($('prod-busca') && $('prod-busca').value.trim());
  if (buscaAtiva) return;
  drawProdutos(PROD_ROWS);
}

/* Plano 228 — busca da API até cobrir a página pedida, ou até a API acabar.
   Por que não paginar direto na API com limit/offset: o filtro de variações e removidos
   roda DEPOIS do fetch, então um bloco de 20 da API pode virar 6 na tela — as páginas
   sairiam de tamanhos diferentes e o total de páginas mentiria. Buscando em blocos de 80
   e fatiando o resultado JÁ FILTRADO, toda página tem o tamanho que promete.
   O laço tem trava dupla: pára quando a API se esgota e quando um ciclo não acrescenta
   nada, para uma API que devolva sempre a mesma coisa não virar laço infinito. */
async function garantirProdutosAte(page) {
  let guarda = 0;
  while (PROD_ROWS.length < page * PROD_PER && produtosTemMais() && guarda < 40) {
    const antes = PROD_ROWS.length;
    await carregarProdutos(false);
    if (PROD_ROWS.length === antes) break;
    guarda++;
  }
}


/* === Plano 299: miniaturas de produto === (deploy/test-produtos-miniatura.mjs extrai este bloco)
   Diagnóstico (24/09, produção): a listagem da LI não traz imagem — ela vem de
   api/produtos_imagens.php (coluna `imagem` do pai, CDN estável da LI), em LOTE; e o link
   do Bling é S3 assinado que vale 30 min. Regras: (1) link com `Expires=` vencido (ou a
   menos de 1 min) conta como "sem imagem" — o servidor já não manda vencido, isto é a
   segunda trava para o link que vence com a página aberta; (2) sem imagem → a marca, no
   mesmo tamanho (a linha não pula quando a foto chega); (3) imagem que falha ao carregar
   (onerror) vira a marca — nunca o ícone de imagem quebrada. */
const PROD_IMG = new Map();   // id do pai (LI) -> url | null, cache da sessão (1 chamada por id)
const PROD_THUMB_MARCA = '<img src="assets/emaus-icon-white.png" alt="" aria-hidden="true" class="brand-logo w-4 h-4 opacity-40" data-thumb-marca>';
function prodImagemValida(url) {
  if (!url) return null;
  const m = /[?&]Expires=(\d+)/.exec(String(url));
  if (m && Number(m[1]) * 1000 <= Date.now() + 60000) return null;
  return String(url);
}
function prodThumbHtml(url, id) {
  const u = prodImagemValida(url);
  const attr = id != null ? ` data-thumb-id="${esc(String(id))}"` : '';
  return `<span class="prod-thumb w-9 h-9 rounded-lg shrink-0 overflow-hidden grid place-items-center bg-ink-700/60 border border-line"${attr}>${
    u ? `<img src="${esc(u)}" alt="" loading="lazy" decoding="async" class="w-full h-full object-cover" onerror="prodThumbFalhou(this)">` : PROD_THUMB_MARCA}</span>`;
}
function prodThumbFalhou(img) {
  const box = img.parentElement;
  img.onerror = null; img.remove();
  if (box && !box.querySelector('[data-thumb-marca]')) box.insertAdjacentHTML('beforeend', PROD_THUMB_MARCA);
}
/* Busca as miniaturas que faltam para as linhas desenhadas: só ids ainda não perguntados
   (cache), em lotes de até 80 (limite do endpoint) — uma chamada por página na prática. */
async function carregarMiniaturas(ids) {
  const faltam = [...new Set(ids.map(String))].filter((id) => id && !PROD_IMG.has(id));
  for (let i = 0; i < faltam.length; i += 80) {
    const lote = faltam.slice(i, i + 80);
    lote.forEach((id) => PROD_IMG.set(id, null));   // marca como perguntado: não repete se falhar
    const j = await fetch('api/produtos_imagens.php?ids=' + lote.join(','), { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null)).catch(() => null);
    if (j && j.ok && j.imagens) lote.forEach((id) => PROD_IMG.set(id, j.imagens[id] || null));
  }
  ids.forEach((id) => {
    const url = PROD_IMG.get(String(id)); if (!url) return;
    document.querySelectorAll(`[data-thumb-id="${String(id)}"]`).forEach((slot) => { slot.outerHTML = prodThumbHtml(url, id); });
  });
}
/* === fim miniaturas === */

function drawProdutos(rows) {
  const list = $('prod-list');
  /* Plano 228: guarda a lista corrente para o seletor de "por página" e o pager
     poderem redesenhar sem refazer a busca — `rows` tanto pode ser o catálogo
     (PROD_ROWS) quanto o resultado de uma busca por nome. */
  PROD_VISTA = rows;
  PROD_MODO_BLING = false;   // Plano 295 (T3) — esta função é sempre catálogo da LI (paginado)
  const frescor = $('prod-preco-frescor'); if (frescor) frescor.textContent = '';   // Plano 300: o aviso é da busca
  const pager = $('prod-pager'), cont = $('prod-contagem');
  if (!rows.length) {
    list.innerHTML = '<p class="text-sm text-slate-500 p-3">Nenhum produto no filtro.</p>';
    if (pager) pager.innerHTML = '';
    if (cont) cont.textContent = '';
    return;
  }
  /* Só sabemos o total de páginas do que já foi carregado. Enquanto a API tiver mais,
     o número é um piso — por isso o "+" na contagem, em vez de fingir um total exato. */
  const paginas = Math.max(1, Math.ceil(rows.length / PROD_PER));
  const page    = Math.min(Math.max(1, PROD_PAGE), paginas);
  PROD_PAGE     = page;
  const ini     = (page - 1) * PROD_PER;
  rows          = rows.slice(ini, ini + PROD_PER);

  if (cont) {
    const daBusca = PROD_VISTA !== PROD_ROWS;
    cont.textContent = `${ini + 1}–${ini + rows.length} de ${nBR(PROD_VISTA.length)}${(!daBusca && produtosTemMais()) ? '+' : ''}`;
  }
  if (pager) {
    pager.innerHTML = pagerHtml(page, paginas + ((PROD_VISTA === PROD_ROWS && produtosTemMais()) ? 1 : 0), 'prod-page');
    pager.querySelectorAll('.prod-page[data-page]').forEach((b) => b.addEventListener('click', async () => {
      const p = parseInt(b.dataset.page, 10);
      PROD_PAGE = p;
      // a página pedida pode estar além do que já veio da API — busca o que faltar
      if (PROD_VISTA === PROD_ROWS && p * PROD_PER > PROD_ROWS.length && produtosTemMais()) {
        b.textContent = '…';
        await garantirProdutosAte(p);
        return;                      // carregarProdutos já redesenha
      }
      drawProdutos(PROD_VISTA);
    }));
  }
  list.innerHTML = rows.map((p, i) => `
    <div class="prod-parent border-b border-line" data-sku="${esc(p.sku)}" data-id="${esc(p.produto_id)}" data-i="${i}">
      <div class="flex items-center gap-3 py-3 px-2">
        <button class="prod-exp flex items-center gap-2 sm:gap-3 flex-1 min-w-0 text-left cursor-pointer hover:opacity-80">
          <i data-lucide="chevron-right" class="prod-chev w-4 h-4 text-slate-400 transition-transform shrink-0"></i>
          ${prodThumbHtml(PROD_IMG.get(String(p.produto_id)), p.produto_id)}
          <span class="flex-1 min-w-0"><span class="text-white break-words">${esc(p.nome)}</span>
            <span class="block text-[11px] text-slate-500">${esc(p.sku)}${p.comVariacao ? ' · com variações' : ''}${
              /* Plano 299: no telefone a situação desce para cá — com a miniatura, o crachá em coluna
                 própria deixava ~90px para o nome e ficava POR CIMA dele */ ''}<span class="sm:hidden ${p.ativo ? 'text-brand-green' : 'text-brand-red'}"> · ${p.ativo ? 'ativo' : 'inativo'}</span></span></span>
        </button>
        <span class="prod-status hidden sm:inline">${p.ativo ? gesTag('ativo', C.green) : gesTag('inativo', C.red)}</span>
        ${prodLinkIcone(p)}
        <span class="es-tot text-[11px] text-slate-500 tnum w-14 sm:w-20 text-right shrink-0">…</span>
      </div>
      <div class="prod-detail hidden pb-3 px-2"></div>
    </div>`).join('');
  list.querySelectorAll('.prod-parent').forEach((node) => {
    const row = rows[+node.dataset.i];
    node.querySelector('.prod-exp').addEventListener('click', () => toggleProdutoParent(node, row));
  });
  lucide.createIcons();
  atualizarEstoqueTotaisVisiveis(rows);   // Plano 236: total de frente, 1 chamada batch pra página desenhada
  carregarMiniaturas(rows.map((p) => p.produto_id));   // Plano 299: fotos da página, em lote
}

/* Plano 236 — estoque total na linha FECHADA: 1 chamada batch pros ids VISÍVEIS
   desta página (nunca 1 por linha). Id fora do mapa (sem variação viva/sem dado)
   mantém o "…" que a linha já mostrava. A expansão (toggleProdutoParent, acima)
   continua ao vivo e SOBRESCREVE o valor — por isso ela marca `data-expandido` e
   esta função nunca pisa numa linha que já foi expandida. */
async function atualizarEstoqueTotaisVisiveis(rows) {
  const ids = rows.map((p) => p.produto_id).filter((id) => /^\d+$/.test(String(id)));
  if (!ids.length) return;
  const j = await fetch('api/produtos.php?estoque_totais=1&ids=' + ids.join(','), { cache: 'no-store' })
    .then((r) => r.json()).catch(() => null);
  if (!j || !j.ok) return;
  const totais = j.totais || {};
  const list = $('prod-list'); if (!list) return;   // saiu da tela enquanto buscava
  list.querySelectorAll('.prod-parent').forEach((node) => {
    if (node.dataset.expandido) return;   // já tem número ao vivo — não sobrescreve
    const totEl = node.querySelector('.es-tot'); if (!totEl) return;
    const id = node.dataset.id;
    if (!(id in totais)) return;          // fora do mapa: mantém "…"
    const n = totais[id];
    totEl.textContent = n <= 0 ? 'esgotado' : nf(n) + ' un';
    totEl.className = 'es-tot text-[11px] tnum w-20 text-right shrink-0 ' + (n <= 0 ? 'text-brand-red' : 'text-slate-400');
  });
}

// expand = variações (ou o próprio produto, se não tiver) somente leitura, com estoque ao vivo.
async function toggleProdutoParent(node, row) {
  const det = node.querySelector('.prod-detail');
  const chev = node.querySelector('.prod-chev');
  if (!det.classList.contains('hidden')) { det.classList.add('hidden'); chev.style.transform = ''; return; }
  chev.style.transform = 'rotate(90deg)'; det.classList.remove('hidden');
  det.innerHTML = '<p class="text-xs text-slate-500 py-2">Carregando variações ao vivo…</p>';
  /* Plano 241 — corta uma ONDA de latência inteira. `carregarProdutos` já guardou os
     `filhos` de cada linha (~2179), e `fetchVariacoes` só precisa das URIs deles: o id de
     cada filho sai da própria URI, nunca da resposta do pai (é o que o Plano 225 já
     documenta). Buscar o pai de novo era um round-trip BLOQUEANTE antes das variações
     poderem começar — duas ondas onde uma basta.
     Produto SEM variação continua precisando do fetch: ali o fallback usa `pai.id`, que a
     linha da listagem não carrega (ela tem `produto_id`). */
  let vars = (row.filhos && row.filhos.length) ? await fetchVariacoes(row) : [];
  if (!vars.length) {
    const pai = await produtoPorSku(row.sku);
    if (pai && pai.filhos && pai.filhos.length) vars = await fetchVariacoes(pai);
    if (!vars.length && pai) {
      const e = await lojaProxy('produto_estoque/' + pai.id).then((j) => (j && j.data) || null).catch(() => null);
      vars = [{ ...pai, _qtd: e ? qtdDe(e) : null }];
    }
  }
  if (!vars.length) { det.innerHTML = '<p class="text-xs text-slate-500 py-2">Produto não encontrado ao vivo.</p>'; return; }
  vars = filtrarVarsAlinhadas(vars);   // Plano 302: ficha, preços e modal só com o tamanho alinhado
  if (!vars.length) { det.innerHTML = PROD_SEM_TAMANHO_ALINHADO; return; }
  /* Plano 295 (T1) — físico/virtual AO VIVO do Bling, por SKU de variação. Falha
     inteira (fetch caiu, 403, JSON quebrado etc.): `estoqueBling` fica null e
     varTableRO() cai de volta no número da LI com a etiqueta "LI" — nunca trava a
     tela por causa do Bling. */
  const skus = vars.map((o) => o.sku).filter(Boolean);
  // Plano 300: preço ao vivo (site + balcão) em PARALELO com o estoque — não atrasa a ficha
  const [estoqueBling, precosFicha] = await Promise.all([
    skus.length ? fetch('api/produtos_estoque_bling.php?codigos=' + encodeURIComponent(skus.join(',')), { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null)).then((j) => (j && j.ok ? j.estoques : null)).catch(() => null) : Promise.resolve(null),
    carregarPrecosFicha(vars),
  ]);
  // Plano 296 (T2) — botão "Editar produto" só com window.__EDICAO_PRODUTO; o portão de
  // verdade é no servidor (api/produto_acoes.php), isto só esconde o botão de quem nem
  // deveria ver. peLigarBotaoEditar vem de app-produto-editar.js.
  det.innerHTML = produtoEditarBtnHtml() + varTableRO(vars, estoqueBling, precosFicha) + '<div class="prod-correl"></div>';
  peLigarBotaoEditar(det, row, vars, estoqueBling, () => { toggleProdutoParent(node, row); toggleProdutoParent(node, row); });
  const tot = vars.reduce((s, o) => s + (o._qtd || 0), 0);
  const totEl = node.querySelector('.es-tot');
  totEl.textContent = tot <= 0 ? 'esgotado' : nf(tot) + ' un';
  totEl.className = 'es-tot text-[11px] tnum w-20 text-right shrink-0 ' + (tot <= 0 ? 'text-brand-red' : 'text-slate-400');
  node.dataset.expandido = '1';   // Plano 236: número ao vivo — o batch de linha fechada não pisa mais aqui
  carregarCorrelacaoProduto(row.nome, det.querySelector('.prod-correl'));   // Plano 189, 4a
}

/* "Quem comprou este também levou" (Plano 189, 4a): busca e desenha a correlação do
   produto expandido em `el`. Também serve para o drill-down (clicar numa sugestão
   abre a correlação DAQUELA peça, no mesmo lugar — passo 4a do plano). */
async function carregarCorrelacaoProduto(nome, el) {
  el.innerHTML = '<p class="text-xs text-slate-500 py-2 mt-2">Carregando sugestões…</p>';
  const j = await fetch('api/correlacao.php?produto=' + encodeURIComponent(nome), { cache: 'no-store' })
    .then((r) => r.json()).catch(() => null);
  if (!j || j.ok === false) { el.innerHTML = '<p class="text-xs text-brand-red py-2 mt-2">Não consegui carregar as sugestões agora.</p>'; return; }
  el.innerHTML = correlacaoProdutoHtml(j);
  el.querySelectorAll('.correl-row').forEach((tr) => tr.addEventListener('click', () => {
    carregarCorrelacaoProduto(tr.dataset.produto, el);   // clique na linha: drill na sugestão
  }));
}

// Estados obrigatórios (plano 189, passo 4): base pequena / sem combinação forte / lista normal.
function correlacaoProdutoHtml(j) {
  const nComp = (j.compradores || []).length;
  const titulo = `<p class="text-[12px] text-slate-500 mt-3 mb-1.5">${nf(nComp)} pessoa${nComp === 1 ? '' : 's'} compraram este produto</p>`;
  if (j.motivo === 'base_pequena') {
    return titulo + '<p class="text-xs text-slate-500 py-1">Poucas pessoas compraram esta peça ainda — não dá para sugerir com confiança.</p>';
  }
  if (!j.sugestoes || !j.sugestoes.length) {
    return titulo + '<p class="text-xs text-slate-500 py-1">Nenhuma combinação forte o bastante apareceu.</p>';
  }
  const rows = j.sugestoes.map((s) => `<tr class="correl-row border-t border-line/60 cursor-pointer hover:bg-ink-700/30" data-produto="${esc(s.produto)}">
      <td class="py-1.5 pr-3 text-slate-200">${esc(s.produto)}</td>
      <td class="py-1.5 pr-3 text-slate-300 tnum text-right">${nf(s.juntos)}</td>
      <td class="py-1.5 pr-3 text-brand-cyan tnum text-right">${s.lift.toFixed(1)}×</td>
      <td class="py-1.5 text-slate-400 tnum text-right">${nf(s.base)}</td></tr>`).join('');
  return titulo + `<p class="text-[13px] font-semibold text-white mb-1.5">Quem comprou este também levou</p>
    <div class="overflow-x-auto"><table class="w-full text-sm"><thead><tr class="text-left text-[11px] uppercase tracking-wide text-slate-500">
      <th class="pb-1.5 pr-3 font-medium">Produto</th><th class="pb-1.5 pr-3 font-medium text-right">Clientes em comum</th>
      <th class="pb-1.5 pr-3 font-medium text-right">Afinidade</th><th class="pb-1.5 font-medium text-right">Total de compradores</th>
    </tr></thead><tbody>${rows}</tbody></table></div>
    <p class="text-[11px] text-slate-500 mt-2">${CORRELACAO_NOTA}</p>`;
}

/* Plano 295 (T1) — células de estoque de UMA variação, em três modos:
     1. `estoqueBling === undefined` — chamador nem tentou o Bling (Tráfego × Vendas, que
        reusa varTableRO() sem o 2º argumento) -> número da LI de sempre, sem etiqueta.
     2. `estoqueBling === null` — a chamada ao Bling falhou inteira -> número da LI COM a
        etiqueta "LI" (a tabela também avisa em texto, acima).
     3. mapa sku => {fisico, virtual}|null -> DUAS células, Físico e Virtual, sob o
        cabeçalho da tabela (FrontEnd, 295: o rótulo repetido em cada linha desalinhava os
        números). SKU sem par no Bling: "— não está no Bling" em texto (title não existe
        no toque). Virtual NEGATIVO aparece como está (já vendeu mais do que tem) — nunca
        vira 0; <= 0 em cor de alerta, negativo também em negrito. */
function estoqueCelulaHtml(o, estoqueBling) {
  if (estoqueBling === undefined || estoqueBling === null) {
    const qtd = o._qtd || 0;
    const liTag = estoqueBling === null ? '<span class="text-[10px] text-slate-500 ml-1" title="O Bling não respondeu agora; este número é da Loja Integrada.">LI</span>' : '';
    return `<td class="py-2 pr-3 text-right whitespace-nowrap"><span class="tnum ${qtd <= 0 ? 'text-brand-red' : 'text-slate-200'}">${qtd <= 0 ? 'esgotado' : nf(qtd) + ' un'}</span>${liTag}</td>`;
  }
  const s = estoqueBling[o.sku || ''];
  if (s === undefined || s === null) {
    return `<td colspan="2" class="py-2 pr-3 text-right text-[11px] text-slate-500 whitespace-nowrap" title="SKU não encontrado no Bling">— não está no Bling</td>`;
  }
  const cel = (n, qual) => `<td data-estoque="${qual}" class="py-2 pr-2 sm:pr-3 text-right tnum whitespace-nowrap ${n < 0 ? 'text-brand-red font-semibold' : n === 0 ? 'text-brand-red' : 'text-slate-200'}"${n < 0 ? ' title="Negativo: já vendeu mais do que tem no físico"' : ''}>${nf(n)}</td>`;
  return cel(s.fisico, 'fisico') + cel(s.virtual, 'virtual');
}

// Tabela de variações SOMENTE LEITURA (Planos 051/050): tamanho · SKU · estoque · status.
// Plano 240: overflow-x-auto embutido. FrontEnd 295: sem min-w — a 360 a coluna Virtual
// ficava fora da tela; o SKU desce para baixo do tamanho e a coluna de situação só aparece
// do sm para cima (no telefone o "inativo" vai para baixo do SKU).
// `estoqueBling` é opcional — Tráfego × Vendas não manda e a tabela fica como sempre.
/* === Plano 300: preço por variação === (deploy/test-produtos-preco-variacao.mjs extrai este bloco)
   `precos` (3º argumento de varTableRO): mapa sku -> {cheio, promocional, balcao} com o
   preço AO VIVO da ficha aberta — site pelo produto_preco da variação (LI), balcão pelo
   Bling. undefined = não pedido (Tráfego × Vendas): sem coluna. null = falhou: "—".
   O alerta "balcão R$ X" só existe aqui (dado ao vivo), quando o balcão difere do CHEIO do
   site em 1 centavo ou mais — decisão do plano; o promocional aparece à parte. */
const PRECO_DIVERGE = 0.0095;   // 1 centavo ou mais diverge; a folga só cobre o ponto flutuante (177,99 x 178,00 = 0,00999…)
function precoCelulaHtml(o, precos) {
  if (precos === undefined) return '';
  const td = (miolo, t = '') => `<td data-preco class="py-2 pr-1 sm:pr-3 text-right tnum whitespace-nowrap align-top"${t ? ` title="${esc(t)}"` : ''}>${miolo}</td>`;
  const p = precos ? precos[o.sku || ''] : null;
  if (!p || (p.cheio == null && p.balcao == null)) return td('<span class="text-slate-500">—</span>', precos ? 'Sem preço para este SKU' : 'Preço indisponível agora');
  if (p.cheio == null) return td(`<span class="text-slate-300">${brl(p.balcao)}</span><span class="block text-[10px] text-slate-500">balcão</span>`, 'Sem preço no site — este é o de balcão (Bling)');
  const cheio = Number(p.cheio), promo = p.promocional != null && Number(p.promocional) > 0 && Number(p.promocional) < cheio ? Number(p.promocional) : null;
  const principal = promo != null
    ? `<span class="preco-promo font-semibold">${brl(promo)}</span><span class="block text-[10px] text-slate-500 line-through">${brl(cheio)}</span>`
    : `<span class="text-slate-200">${brl(cheio)}</span>`;
  const diverge = p.balcao != null && Math.abs(Number(p.balcao) - cheio) >= PRECO_DIVERGE;
  const alerta = diverge ? `<span class="preco-balcao-diverge block text-[10px] font-medium" data-balcao-diverge>balcão ${brl(Number(p.balcao))}</span>` : '';
  return td(principal + alerta, diverge ? 'O preço de balcão (Bling) está diferente do cheio do site' : '');
}
/* Preço ao vivo da ficha aberta: 1 GET por variação na LI (cache de 60 s no proxy; ficha
   tem poucas) + 1 GET agregado no Bling. Também atualiza v.preco_cheio/promocional, que o
   modal "Editar produto" usa como "antes". Falha total -> null (célula "—"). */
async function carregarPrecosFicha(vars) {
  const comSku = vars.filter((v) => v.sku);
  if (!comSku.length) return null;
  const [sites, balcao] = await Promise.all([
    Promise.all(comSku.map((v) => (v.id ? lojaProxy('produto_preco/' + v.id).then((j) => (j && j.data) || null).catch(() => null) : Promise.resolve(null)))),
    fetch('api/produtos_preco_bling_ao_vivo.php?codigos=' + encodeURIComponent(comSku.map((v) => v.sku).join(',')), { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null)).then((j) => (j && j.ok ? j.precos : null)).catch(() => null),
  ]);
  if (sites.every((x) => !x) && !balcao) return null;
  const out = {};
  comSku.forEach((v, i) => {
    const s = sites[i];
    const cheio = s && s.cheio != null ? Number(s.cheio) : null, promocional = s && s.promocional != null ? Number(s.promocional) : null;
    if (s) { v.preco_cheio = cheio; v.preco_promocional = promocional; }
    out[v.sku] = { cheio, promocional, balcao: balcao && balcao[v.sku] != null ? Number(balcao[v.sku]) : null };
  });
  return out;
}
/* === fim preço por variação === */

function varTableRO(vars, estoqueBling, precos) {
  const bling = estoqueBling !== undefined && estoqueBling !== null;
  const th = (t, extra = '') => `<th class="pb-1.5 pr-3 font-medium ${extra}">${t}</th>`;
  const cabec = estoqueBling === undefined ? ''
    : `<thead><tr class="text-left text-[11px] uppercase tracking-wide text-slate-500">${th('Tamanho')}${
      bling ? th('Físico', 'text-right') + th('Virtual', 'text-right') : th('Estoque (LI)', 'text-right')}${precos !== undefined ? th('Preço', 'text-right') : ''}${th('<span class="sr-only">Situação</span>', 'hidden sm:table-cell')}</tr></thead>`;
  const aviso = estoqueBling === null
    ? '<p class="flex items-start gap-1.5 text-[11px] text-amber-400 mb-2" role="note"><svg class="w-3.5 h-3.5 shrink-0 mt-px" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4"/><path d="M12 17h.01"/></svg>O Bling não respondeu agora — os números abaixo são da Loja Integrada (LI), não o estoque ao vivo.</p>' : '';
  const linhas = vars.map((o) => `<tr class="border-t border-line/60">
      <td class="py-2 pr-2 sm:pr-3"><div class="flex flex-col items-start gap-0.5 sm:flex-row sm:items-center sm:gap-2 min-w-0"><span class="w-11 shrink-0">${gesTag(sizeLabel(o), C.slate)}</span><span class="text-[10px] sm:text-[11px] text-slate-400 sm:truncate">${esc(o.sku || '')}</span></div>${
        o.ativo ? '' : `<div class="sm:hidden mt-1">${gesTag('inativo', C.red)}</div>`}</td>
      ${estoqueCelulaHtml(o, estoqueBling)}${precos !== undefined ? precoCelulaHtml(o, precos) : ''}
      <td class="py-2 pl-3 hidden sm:table-cell">${o.ativo ? gesTag('ativo', C.green) : gesTag('inativo', C.red)}</td>
    </tr>`).join('');
  let total;
  if (bling) {
    const ok = vars.map((o) => estoqueBling[o.sku || '']).filter(Boolean);
    const soma = (k) => ok.reduce((acc, e) => acc + (Number(e[k]) || 0), 0);
    const tf = soma('fisico'), tv = soma('virtual');
    const cor = (n) => (n < 0 ? 'text-brand-red' : n === 0 ? 'text-brand-red' : 'text-white');
    total = `<td class="py-2 pr-3 text-[11px] text-slate-500">total${ok.length < vars.length ? ' (no Bling)' : ''}</td>
      <td class="py-2 pr-3 text-right tnum font-semibold ${cor(tf)}">${nf(tf)}</td><td class="py-2 pr-3 text-right tnum font-semibold ${cor(tv)}">${nf(tv)}</td>`;
  } else {
    const tot = vars.reduce((acc, o) => acc + (o._qtd || 0), 0);
    total = `<td class="py-2 pr-3 text-[11px] text-slate-500">total${estoqueBling === null ? ' (LI)' : ''}</td>
      <td class="py-2 pr-3 text-right tnum font-semibold ${tot <= 0 ? 'text-brand-red' : 'text-white'}">${nf(tot)} un</td>`;
  }
  const legenda = bling ? '<p class="text-[11px] text-slate-500 mt-2"><b class="font-semibold text-slate-400">Físico</b> = o que está no estoque · <b class="font-semibold text-slate-400">Virtual</b> = o que ainda dá pra vender (desconta pedidos em aberto)</p>' : '';
  return `${aviso}<div class="overflow-x-auto"><table class="w-full text-sm">${cabec}<tbody>${linhas}
    <tr class="border-t border-line">${total}${precos !== undefined ? '<td></td>' : ''}<td class="hidden sm:table-cell"></td></tr>
  </tbody></table></div>${legenda}`;
}

/* ====================== PROCESSOS (Plano 111) — relatórios de produção.
   Fonte: api/producao.php, que agrega producao_apontamentos (Plano 108).
   Um fetch por janela; cache próprio. A lista de OPs é compacta e expande ao
   clicar (a fábrica gera muita ordem — tabela cheia vira rolagem infinita). ====================== */
let PROC_DATA = null;
let PROC_WIN  = '30';                 // 'hoje' | '7' | '30' | 'custom'
let PROC_DE = null, PROC_ATE = null;  // usados só quando PROC_WIN === 'custom'
const PROC_ABERTAS = new Set();       // ids de OP expandidas

// Plano 234: a chave 'estamparia' aqui é a ETAPA de dado (etapa_atual vem de
// etapas_da_ficha() no servidor — inc/etapas.php), não a coluna do kanban — nunca chega
// 'dtf' nela. Sem o `brand`/`checks.dtf` da ficha por OP nesta resposta (fora de
// escopo trazer), o rótulo fica neutro para as duas técnicas em vez de mentir "Estamparia"
// numa ficha DTF.
const PROC_LABEL = { corte: 'Corte', estamparia: 'Estamparia / DTF', costura: 'Costura', arremate: 'Arremate', estoque: 'Estoque' };
const PROC_COR   = { corte: C.violet, estamparia: C.blue, costura: C.green, arremate: C.amber, estoque: C.pink };

/** janela ativa → {de, ate} em YYYY-MM-DD (America/Sao_Paulo, igual ao backend) */
function procRange() {
  if (PROC_WIN === 'custom' && PROC_DE && PROC_ATE) return { de: PROC_DE, ate: PROC_ATE };
  const hoje = new Date();
  const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const dias = PROC_WIN === 'hoje' ? 0 : (PROC_WIN === '7' ? 6 : 29);
  const de = new Date(hoje); de.setDate(de.getDate() - dias);
  return { de: iso(de), ate: iso(hoje) };
}

/** segundos → "22 min" / "1h45" / "—" */
function procDur(s) {
  if (s == null) return '—';
  if (s < 60) return `${s}s`;
  const min = Math.round(s / 60);
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60), m = min % 60;
  return m ? `${h}h${String(m).padStart(2, '0')}` : `${h}h`;
}

async function renderProcessos() {
  const box = $('ges-body');
  box.innerHTML = awaitingCard({ icon: 'factory', title: 'Carregando produção…', message: 'Buscando os apontamentos do período.' });
  const win = PROC_WIN, { de, ate } = procRange();
  const j = await fetch(`api/producao.php?de=${de}&ate=${ate}`, { cache: 'no-store' })
    .then((r) => r.json()).catch(() => null);
  // guarda de corrida — descarta resposta velha (padrão de fetchCupons)
  if (GES_TAB !== 'processos' || win !== PROC_WIN) return;
  if (!j || j.ok === false) { box.innerHTML = ''; showError('Não consegui carregar a produção.'); return; }
  PROC_DATA = j;
  drawProcessos();
}

function drawProcessos() {
  const d = PROC_DATA; if (!d) return;
  const box = $('ges-body');
  const winBtns = [['hoje', 'Hoje'], ['7', '7 dias'], ['30', '30 dias'], ['custom', 'Personalizado']].map(([k, label]) =>
    `<button data-pwin="${k}" class="pwin-btn min-h-11 cursor-pointer px-3 text-sm rounded-lg ${k === PROC_WIN ? 'bg-brand-blue text-white' : 'text-slate-400 hover:text-white'}">${label}</button>`).join('');

  const custom = PROC_WIN === 'custom'
    ? `<div class="flex flex-wrap items-center gap-2 mt-2">
         <input type="date" id="proc-de"  value="${esc(d.de)}"  class="bg-ink-700 border border-line rounded-lg px-2 py-1.5 text-sm text-slate-200" />
         <span class="text-slate-500 text-sm">até</span>
         <input type="date" id="proc-ate" value="${esc(d.ate)}" class="bg-ink-700 border border-line rounded-lg px-2 py-1.5 text-sm text-slate-200" />
         <button id="proc-go" class="min-h-11 px-3 text-sm rounded-lg bg-brand-blue text-white cursor-pointer">Aplicar</button>
       </div>` : '';

  const cards = d.etapas.map((e) => `
    <div class="card rounded-2xl p-4">
      <p class="text-[11px] uppercase tracking-wider text-slate-500">${esc(PROC_LABEL[e] || e)}</p>
      <p class="font-display text-2xl font-bold text-white tabular-nums mt-1">${nf(d.por_setor[e] || 0)}</p>
      <p class="text-[11px] text-slate-500 mt-0.5">peças · média ${esc(procDur(d.gargalos[e]))}</p>
    </div>`).join('');

  box.innerHTML = `
    <div class="card rounded-2xl p-4 mb-4">
      <div class="flex items-center gap-2 mb-3">
        <i data-lucide="factory" class="w-4 h-4 text-brand-blue"></i>
        <h3 class="font-display font-semibold text-white text-sm">Processos</h3>
        <span class="text-[11px] text-slate-500">· ${nf(d.total)} peças no período</span>
      </div>
      <div class="flex gap-1 flex-wrap">${winBtns}</div>
      ${custom}
    </div>

    <div class="grid grid-cols-2 lg:grid-cols-5 gap-3 mb-4">${cards}</div>

    <div class="grid lg:grid-cols-2 gap-4 mb-4">
      <div class="card rounded-2xl p-4">
        <h4 class="text-sm font-semibold text-white mb-3">Produção por setor</h4>
        <div class="h-64"><canvas id="chart-proc-setor"></canvas></div>
      </div>
      <div class="card rounded-2xl p-4">
        <h4 class="text-sm font-semibold text-white mb-3">Evolução da produção</h4>
        <div class="h-64"><canvas id="chart-proc-serie"></canvas></div>
      </div>
    </div>

    <div class="card rounded-2xl p-4 mb-4">
      <h4 class="text-sm font-semibold text-white mb-3">Planejado por tamanho <span class="text-[11px] font-normal text-slate-500">· o que foi pedido nas fichas em aberto</span></h4>
      <div class="h-72"><canvas id="chart-proc-tam"></canvas></div>
    </div>

    <div class="card rounded-2xl p-4">
      <h4 class="text-sm font-semibold text-white mb-3">Ordens de produção <span class="text-[11px] text-slate-500 font-normal">· clique para abrir</span></h4>
      <div id="proc-ops" class="space-y-1.5"></div>
    </div>`;

  drawProcCharts();
  drawProcOps();

  document.querySelectorAll('.pwin-btn').forEach((b) => b.addEventListener('click', () => {
    PROC_WIN = b.dataset.pwin;
    if (PROC_WIN === 'custom') { PROC_DE = PROC_DE || d.de; PROC_ATE = PROC_ATE || d.ate; }
    renderProcessos();
  }));
  const go = $('proc-go');
  if (go) go.addEventListener('click', () => {
    PROC_DE = $('proc-de').value; PROC_ATE = $('proc-ate').value;
    if (PROC_DE && PROC_ATE) renderProcessos();
  });
  lucide.createIcons();
}

function drawProcCharts() {
  const d = PROC_DATA;

  mkChart('chart-proc-setor', 'bar', {
    labels: d.etapas.map((e) => PROC_LABEL[e] || e),
    datasets: [{ data: d.etapas.map((e) => d.por_setor[e] || 0),
                 backgroundColor: barFillArr(d.etapas.map((e) => PROC_COR[e])), borderRadius: 6 }],
  }, { indexAxis: 'y', plugins: { legend: { display: false } }, scales: { x: axisX(), y: axisYcat() } });

  mkChart('chart-proc-serie', 'line', {
    labels: d.serie.map((p) => p.dia.slice(8) + '/' + p.dia.slice(5, 7)),
    datasets: [{ data: d.serie.map((p) => p.qtd), borderColor: C.blue, backgroundColor: 'rgba(59,130,246,.12)',
                 fill: true, tension: .35, pointRadius: 3 }],
  }, { plugins: { legend: { display: false } }, scales: { x: axisXcat(), y: axisY() } });

  // PLANEJADO por tamanho (2026-07-21): o QR marca só o total, então o mix por tamanho
  // vem da grade das fichas em aberto — é o que foi PEDIDO, não o realizado. Série única.
  const plan = d.planejado_tamanho || {};
  const rotulos = Object.keys(plan);
  mkChart('chart-proc-tam', 'bar', {
    labels: rotulos,
    datasets: [{
      label: 'Planejado',
      data: rotulos.map((r) => plan[r] || 0),
      backgroundColor: barFill(C.violet), borderRadius: 4,
    }],
  }, { plugins: { legend: { display: false } }, scales: { x: axisXcat(), y: axisY() } });
}

function drawProcOps() {
  const d = PROC_DATA, wrap = $('proc-ops');
  if (!d.ops.length) { wrap.innerHTML = '<p class="text-sm text-slate-500">Nenhum apontamento no período.</p>'; return; }

  wrap.innerHTML = d.ops.map((o) => {
    const aberta = PROC_ABERTAS.has(o.id);
    const titulo = [o.cliente, o.nome].filter(Boolean).join(' · ') || o.ref || o.id;
    const fase = o.status === 'concluida' ? 'Concluída' : (PROC_LABEL[o.etapa_atual] || 'Aberta');
    const cor  = o.status === 'concluida' ? 'text-emerald-400' : 'text-brand-amber';
    const det = aberta ? `<div class="px-3 pb-3 pt-1 grid grid-cols-2 sm:grid-cols-5 gap-2">` +
      d.etapas.map((e) => `<div class="rounded-lg px-2 py-1.5" style="background:rgba(255,255,255,.03)">
          <p class="text-[10px] uppercase tracking-wider text-slate-500">${esc(PROC_LABEL[e] || e)}</p>
          <p class="text-sm text-white tabular-nums">${nf(o.produzido[e] || 0)}</p>
        </div>`).join('') + `</div>` : '';
    return `<div class="rounded-xl border border-line overflow-hidden">
      <button type="button" data-op="${esc(o.id)}"
              class="proc-op-btn w-full min-h-11 flex items-center gap-3 px-3 py-2.5 text-left cursor-pointer hover:bg-white/5">
        <i data-lucide="${aberta ? 'chevron-down' : 'chevron-right'}" class="w-4 h-4 text-slate-500 shrink-0"></i>
        <span class="flex-1 min-w-0 text-sm text-slate-200 truncate">${esc(titulo)}</span>
        <span class="text-[11px] ${cor} shrink-0">${esc(fase)}</span>
        <span class="text-sm text-white tabular-nums shrink-0 w-16 text-right">${nf(o.total)}</span>
      </button>${det}</div>`;
  }).join('');

  document.querySelectorAll('.proc-op-btn').forEach((b) => b.addEventListener('click', () => {
    const id = b.dataset.op;
    if (PROC_ABERTAS.has(id)) PROC_ABERTAS.delete(id); else PROC_ABERTAS.add(id);
    drawProcOps();
  }));
  lucide.createIcons();
}

boot();
