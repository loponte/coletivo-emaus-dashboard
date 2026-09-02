/* app-painel.js — Painel Geral (Plano 116): visão de produção da fábrica.
   Fonte única: api/producao.php?resumo=1, que agrega producao_apontamentos
   (Plano 108) e as fichas.
   CORTADOS por decisão do operador (2026-07-20): Atividades Recentes, Colaboradores.
   (O ranking de pessoas seria idêntico ao de setores — encarregado é 1:1 do
   setor, api/op.php:12-18.) */

let PAN = null;
let PAN_WIN = '7d';       // preset ativo: '1d' (Hoje) | '7d' | '14d' | '30d' | 'custom'
let PAN_DE = null, PAN_ATE = null;   // usados só quando PAN_WIN === 'custom'
// Plano 202: COLUNA do kanban ≠ ETAPA de dado. 'fim' reúne as concluídas das duas
// marcas (Emaús termina em 'estoque', Walk em 'envio'). As etapas de QUANTIDADE
// (gráficos, meta, gargalo) são outra lista — 'finalizado' é marco, não produção.
// Plano 231: 'dtf' entra DEPOIS do arremate. Tem de espelhar PROD_COLUNAS de
// api/producao.php — se as duas listas divergirem, a coluna existe no dado e some da
// tela (ou vice-versa), e as fichas de DTF desaparecem do mapa sem erro nenhum.
const PAN_COLUNAS = ['corte', 'estamparia', 'costura', 'arremate', 'dtf', 'finalizado', 'fim'];
const PAN_ETAPAS  = ['corte', 'estamparia', 'costura', 'arremate', 'estoque', 'envio'];
// Rótulo AGREGADO: aqui somam-se fichas de marcas diferentes, então o nome não pode
// variar por ficha. O rótulo específico da ficha aparece na aba Produção e na tela do
// QR, onde há uma ficha só.
// Plano 231: a coluna 2 voltou a se chamar só "Estamparia" — ela deixou de receber DTF,
// que agora tem coluna própria depois do Arremate. Manter "Estamparia / DTF" ali passaria
// a MENTIR: o DTF não passa mais por aquele ponto da esteira.
const PAN_LABEL = {
  corte: 'Corte', estamparia: 'Estamparia', costura: 'Costura',
  arremate: 'Arremate', dtf: 'DTF', finalizado: 'Pedido finalizado',
  fim: 'Estoque / Envio', estoque: 'Estoque', envio: 'Envio',
};
const PAN_COR = {
  corte: C.violet, estamparia: C.blue, costura: C.green, arremate: C.amber,
  // DTF divide o azul com a Estamparia de propósito: são a mesma família de trabalho
  // (estampa), separadas por MOMENTO da esteira, não por natureza.
  dtf: C.blue,
  finalizado: C.cyan, fim: C.pink, estoque: C.pink, envio: C.pink,
};
// 1=Urgente, 2=Alta, 3=Normal (mesma escala da ficha, app-ficha.js PRIO).
// As listas vêm ordenadas por prioridade do servidor; o pontinho deixa isso legível.
const PAN_PRIO  = { 1: ['Urgente', C.red], 2: ['Alta', C.amber], 3: ['Normal', C.slate] };
const prioDe    = (o) => PAN_PRIO[Number(o.prioridade)] || PAN_PRIO[3];
const prioDot   = (o) => { const [rot, cor] = prioDe(o);
  return `<span class="w-1.5 h-1.5 rounded-full shrink-0" style="background:${cor}" title="Prioridade: ${rot}" aria-label="Prioridade ${rot}"></span>`; };

function panRange() {
  if (PAN_WIN === 'custom' && PAN_DE && PAN_ATE) return { de: PAN_DE, ate: PAN_ATE };
  // ultimosNDias vem de app-shared.js (plano 155) — mesma conta que estava aqui,
  // agora numa função só para as 7 telas com data.
  const [de, ate] = ultimosNDias(parseInt(PAN_WIN, 10) || 7);
  return { de, ate };
}

async function boot() {
  buildTopNav('painel');
  bindShellControls();
  applyTheme(currentTheme(), false);
  // o app-ficha.js liga estes no bootFicha(), que não roda aqui (guardado) → ligamos nós
  if (typeof closePeek === 'function') {
    $('modal-peek-close') && $('modal-peek-close').addEventListener('click', closePeek);
    $('modal-peek-bg')    && $('modal-peek-bg').addEventListener('click', closePeek);
  }
  $('modal-arquivo-close') && $('modal-arquivo-close').addEventListener('click', fecharArquivo);
  $('modal-arquivo-bg')    && $('modal-arquivo-bg').addEventListener('click', fecharArquivo);
  // Plano 230 — popup de processo: fechar por X, por clique no fundo e por Esc (as três
  // saídas que os outros modais do painel já oferecem; faltar uma delas prende o usuário).
  $('modal-proc-close') && $('modal-proc-close').addEventListener('click', fecharProcesso);
  $('modal-proc-bg')    && $('modal-proc-bg').addEventListener('click', fecharProcesso);
  $('modal-proc-del')   && $('modal-proc-del').addEventListener('click', () => excluirDoKanban(PROC_FICHA_ID));
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !$('modal-proc')?.classList.contains('hidden')) fecharProcesso();
  });
  window.__rerender = () => { if (PAN) draw(); };   // repinta gráficos ao trocar tema
  await load();
}

async function load() {
  const win = PAN_WIN, { de, ate } = panRange();
  const j = await fetch(`api/producao.php?resumo=1&de=${de}&ate=${ate}`, { cache: 'no-store' })
    .then((r) => r.json()).catch(() => null);
  if (win !== PAN_WIN) return;                       // guarda de corrida
  if (!j || j.ok === false) { showError('Não consegui carregar a produção.'); return; }
  PAN = j;
  const u = $('updated-at');
  if (u) u.textContent = 'Atualizado agora · ' + dmy(j.resumo?.hoje);
  draw();
}

function draw() {
  const d = PAN, r = d.resumo || {};
  const winBtns = periodoControl({ id: 'pan', valor: PAN_WIN, de: PAN_DE, ate: PAN_ATE, modo: 'exato',
                                   // '1d', não 'hoje': parseInt('1d') é 1 e ultimosNDias(1)
                                   // já devolve [hoje, hoje]. Com 'hoje', parseInt daria NaN,
                                   // o `|| 7` de panRange() assumiria e o chip mostraria 7
                                   // dias de dado parecendo selecionado. Ver o passo 2b.
                                   antes: [['1d', 'Hoje']] });

  const kpi = (rotulo, valor, sub, ico, cor) => `
    <div class="card rounded-2xl p-4">
      <div class="flex items-start justify-between gap-2">
        <div class="min-w-0">
          <p class="text-[11px] uppercase tracking-wider text-slate-500">${esc(rotulo)}</p>
          <p class="font-display text-3xl font-bold text-white tabular-nums mt-1">${esc(valor)}</p>
          <p class="text-[11px] text-slate-500 mt-0.5">${esc(sub)}</p>
        </div>
        <i data-lucide="${ico}" class="w-8 h-8 shrink-0" style="color:${cor}"></i>
      </div>
    </div>`;

  $('content').innerHTML = `
    <div class="flex flex-wrap items-center gap-2 mb-1">
      ${/* Plano 228: `min-w-0 max-w-full` não é enfeite. Esta div é item de um flex, e
            item de flex nasce com `min-width:auto` — ele se recusa a encolher abaixo do
            conteúdo. Sem isto a régua de período (5 opções nesta tela, que ganha "Hoje"
            na frente) esticava a div para 424px numa viewport de 380 e "Personalizado"
            ficava fora da tela, inalcançável. Medido no navegador. */ ''}
      <div class="min-w-0 max-w-full">${winBtns}</div>
    </div>

    <div class="grid grid-cols-2 lg:grid-cols-4 gap-3">
      ${kpi('Produzidas hoje', nf(r.produzidas_hoje), 'peças apontadas no QR', 'shirt', C.violet)}
      ${kpi('Em produção', nf(r.em_producao), `${nf(r.pecas_em_producao)} peças em ${nf(r.em_producao)} fichas`, 'loader', C.blue)}
      ${kpi('Finalizadas hoje', nf(r.finalizadas_hoje), 'fichas concluídas', 'check-circle-2', C.green)}
      ${kpi('Atrasadas', nf(r.atrasadas), 'passaram da entrega', 'alert-triangle', C.amber)}
    </div>

    <div class="grid lg:grid-cols-2 gap-4">
      <div class="card rounded-2xl p-4">
        <h4 class="text-sm font-semibold text-white mb-3">Evolução da produção</h4>
        <div class="h-60"><canvas id="pan-serie"></canvas></div>
      </div>
      <div class="card rounded-2xl p-4">
        <h4 class="text-sm font-semibold text-white mb-3">Meta total</h4>
        <div id="pan-meta" class="space-y-2.5"></div>
      </div>
    </div>

    <div class="card rounded-2xl p-4">
      <h4 class="text-sm font-semibold text-white mb-3">Pedidos em aberto</h4>
      <div id="pan-abertos" class="overflow-x-auto"></div>
    </div>

    <div class="card rounded-2xl p-4">
      <h4 class="text-sm font-semibold text-white mb-3">Mapa da produção <span class="text-[11px] text-slate-500 font-normal">· em tempo real</span></h4>
      ${/* Plano 232: kanban de verdade — as colunas ficam LADO A LADO e o mapa rola na
            horizontal, como Trello/Notion. Era `md:grid-cols-6` com 7 colunas: a sétima
            (Estoque/Envio) quebrava para baixo e ficava perdida embaixo do Corte, longe
            do fim da esteira a que pertence.
            `w-72 shrink-0` em cada coluna: sem o shrink-0 o flex espremeria todas para
            caber, que é justamente o que se quer evitar aqui.
            `md:` porque no telefone empilhar continua sendo melhor que rolar de lado. */ ''}
      <div id="pan-mapa" class="grid grid-cols-1 gap-3 md:flex md:gap-3 md:overflow-x-auto md:pb-2 md:items-start"></div>
    </div>`;

  drawCharts();
  drawMeta();
  drawAbertos();
  drawMapa();

  periodoBind(document.body, { id: 'pan', de: PAN_DE, ate: PAN_ATE, onChange: (v, r) => {
    PAN_WIN = v;
    if (v === 'custom') {
      PAN_DE = r.de; PAN_ATE = r.ate;
      if (!r.de || !r.ate) { draw(); return; }   // só mostra os campos; espera o Aplicar
    }
    load();
  } });
  lucide.createIcons();
}

function drawCharts() {
  const d = PAN;
  mkChart('pan-serie', 'line', {
    labels: (d.serie || []).map((p) => p.dia.slice(8) + '/' + p.dia.slice(5, 7)),
    datasets: [{ data: (d.serie || []).map((p) => p.qtd), borderColor: C.blue,
                 backgroundColor: 'rgba(96,165,250,.12)', fill: true, tension: .35, pointRadius: 3 }],
  }, { plugins: { legend: { display: false } }, scales: { x: axisXcat(), y: axisY() } });
}

// Plano 212: "meta do dia" (alvo rateado pelos dias até a entrega) virou "meta total":
// quanto o setor já fez contra o total de peças de TODAS as fichas em aberto. O rateio
// era um número derivado que ninguém conferia de cabeça; este bate com a fábrica.
function drawMeta() {
  const r = PAN.resumo || {};
  const meta = r.meta_setor || {}, feito = r.feito_setor || {};
  const temMeta = PAN_ETAPAS.some((e) => (meta[e] || 0) > 0);
  if (!temMeta) {
    $('pan-meta').innerHTML = '<p class="text-sm text-slate-500">Nenhuma ficha em aberto — sem meta a cumprir.</p>';
    return;
  }
  $('pan-meta').innerHTML = PAN_ETAPAS.map((e) => {
    const alvo = meta[e] || 0, f = feito[e] || 0;
    // setor que não existe em nenhuma ficha aberta (ex.: 'envio' sem ficha Walk) não vira linha
    if (alvo <= 0) return '';
    const pct = Math.round((f / alvo) * 100);
    const cor = pct >= 100 ? C.green : (pct >= 70 ? C.blue : C.amber);
    return `<div>
      <div class="flex items-center justify-between text-xs mb-1">
        <span class="text-slate-300">${esc(PAN_LABEL[e])}</span>
        <span class="tabular-nums text-slate-400">${nf(f)} / ${nf(alvo)} <span style="color:${cor}">${pct}%</span></span>
      </div>
      <div class="h-1.5 rounded-full overflow-hidden" style="background:rgba(255,255,255,.07)">
        <div class="h-full rounded-full" style="width:${Math.min(100, pct)}%;background:${cor}"></div>
      </div>
    </div>`;
  }).join('');
}

function drawAbertos() {
  const r = PAN.resumo || {};
  const abertas    = r.abertos || [];
  const atrasadas  = abertas.filter((o) => o.atrasada);
  // as concluídas já vêm no mesmo payload, na coluna final do kanban — sem requisição nova
  const concluidas = r.mapa?.fim || [];
  const fonte = PAN_ABA === 'atrasadas' ? atrasadas : (PAN_ABA === 'concluidas' ? concluidas : abertas);
  const ehConcluida = PAN_ABA === 'concluidas';

  const aba = (k, rot, n) => `<button type="button" data-aba="${k}"
    class="pan-aba px-3 py-1.5 text-xs rounded-lg cursor-pointer ${k === PAN_ABA
      ? 'bg-brand-blue text-white' : 'text-slate-400 hover:text-white'}">${rot} <span class="tabular-nums opacity-70">${nf(n)}</span></button>`;

  const abas = `<div class="glass inline-flex max-w-full overflow-x-auto p-1 rounded-xl mb-3">
      ${aba('abertas', 'Em aberto', abertas.length)}
      ${aba('atrasadas', 'Atrasadas', atrasadas.length)}
      ${aba('concluidas', 'Concluídas', concluidas.length)}
    </div>`;

  const corpo = !fonte.length
    ? '<p class="text-sm text-slate-500">Nenhuma ficha nesta aba.</p>'
    // Plano 240: overflow-x-auto — só tinha rolagem vertical; min-w-[560px] vazava a
    // página inteira no celular.
    : `<div class="max-h-[60vh] overflow-y-auto overflow-x-auto pr-1"><table class="w-full min-w-[560px] text-sm">
        <thead class="sticky top-0" style="background:var(--card,#fff)"><tr class="text-[11px] uppercase tracking-wide text-slate-500 text-left">
          <th class="pb-2 font-medium">Cliente</th><th class="pb-2 font-medium">Fase</th>
          <th class="pb-2 font-medium text-right">Peças</th>
          <th class="pb-2 font-medium">${ehConcluida ? 'Concluída em' : 'Entrega'}</th>
        </tr></thead><tbody>` +
      fonte.map((o) => {
        const badge = ehConcluida
          ? `<span class="px-2 py-0.5 rounded-full text-[11px]" style="background:${C.green}0f;color:${C.green};border:1px solid ${C.green}55">Concluída</span>`
          : (o.atrasada
            ? `<span class="px-2 py-0.5 rounded-full text-[11px]" style="background:${C.red}0f;color:${C.red};border:1px solid ${C.red}55">Atrasado</span>`
            : `<span class="px-2 py-0.5 rounded-full text-[11px]" style="background:${C.blue}0f;color:${C.blue};border:1px solid ${C.blue}55">${esc(PAN_LABEL[o.etapa] || o.etapa)}</span>`);
        const data = ehConcluida ? o.concluida_em : o.entrega;
        return `<tr class="border-t border-line">
          <td class="py-2 pr-3 max-w-[240px]">
            <div class="flex items-center gap-2 min-w-0">
              ${prioDot(o)}
              ${nomeFicha(o, 'block flex-1 min-w-0 text-slate-200 truncate')}
            </div>
          </td>
          <td class="py-2 pr-3">${badge}</td>
          <td class="py-2 pr-3 text-right tabular-nums text-slate-300">${nf(ehConcluida ? o.feito : o.meta)}</td>
          <td class="py-2 text-slate-400">${esc(dmy(data))}</td>
        </tr>`;
      }).join('') + '</tbody></table></div>';

  $('pan-abertos').innerHTML = abas + corpo;
  // innerHTML reescreve tudo → re-anexa os listeners a cada render (padrão do arquivo)
  document.querySelectorAll('.pan-aba').forEach((b) => b.addEventListener('click', () => {
    PAN_ABA = b.dataset.aba; drawAbertos();
  }));
  bindPeek();
}

// ---- preview da ficha ao clicar no nome (kanban e Pedidos em aberto) ----
// A folha é desenhada pelo app-ficha.js, que o painel.php carrega só por causa disto
// (o boot dele é guardado e não roda aqui). Todos os papéis que enxergam o Painel
// Geral podem abrir o preview (decisão do operador 2026-07-21 — o 'loja' entrou).
// No servidor a permissão é estreita de propósito: api/ficha.php libera só
// GET action=get para quem tem 'painel'; escrita e listagem seguem exigindo 'ficha'.
// Plano 258: antes comparava um array de papéis antigos ('admin','analitico','loja')
// direto com o papel cru do usuário — papéis que o 255 apagou; gestor não abria a ficha
// pelo kanban (nem um admin multi-papel). temPapel() lê o CSV de papéis novos; ficha
// entra porque passou a ver esta página (Metas dos setores).
const PODE_FICHA = temPapel('admin') || temPapel('gestor') || temPapel('ficha');

function nomeFicha(o, cls) {
  const titulo = [o.cliente, o.nome].filter(Boolean).join(' · ') || o.ref || o.id;
  if (!PODE_FICHA) return `<span class="${cls}">${esc(titulo)}</span>`;
  const meta = [o.ref, o.entrega ? 'entrega ' + dmy(o.entrega) : ''].filter(Boolean).join(' · ');
  return `<button type="button" class="pan-peek ${cls} text-left hover:underline decoration-dotted underline-offset-2 cursor-pointer"
    data-id="${esc(o.id)}" data-titulo="${esc(titulo)}" data-meta="${esc(meta)}"
    title="Ver a ficha">${esc(titulo)}</button>`;
}

/* ================= Plano 230: popup do PROCESSO a partir do kanban =================
   Espelho da aba Produção: o HTML sai do MESMO `prodCard()` de app-ficha.js, que
   painel.php já carrega. Reusar em vez de reescrever é o que impede as duas telas de
   divergirem — e foi por isso que o operador pediu "espelhado".

   LEITURA: os controles internos do card (marcar etapa, ajustar quantidade) chamam
   `renderProdList()`, que escreve em `#prod-pane` — elemento que só existe na Ficha
   Técnica. Deixá-los ativos aqui daria clique morto. Então são desligados e o rodapé
   oferece o caminho para editar de verdade. */
let PROC_FICHA_ID = null;

async function abrirProcesso(id, titulo) {
  const modal = $('modal-proc'); if (!modal) return;
  PROC_FICHA_ID = id;
  $('modal-proc-title').textContent = titulo || 'Processo';
  $('modal-proc-meta').textContent  = 'carregando…';
  $('modal-proc-body').innerHTML    = '<p class="text-sm text-slate-500 py-6 text-center">Carregando o processo…</p>';
  $('modal-proc-abrir').href        = 'ficha.php?id=' + encodeURIComponent(id);
  modal.classList.remove('hidden');

  // PROD_FICHAS é populado por loadProd() (app-ficha.js). No painel ele nunca rodou,
  // então a primeira abertura busca; as seguintes reaproveitam.
  try {
    if (typeof loadProd === 'function' && (typeof PROD_FICHAS === 'undefined' || !PROD_FICHAS.length)) await loadProd();
  } catch (_) { /* segue: o erro aparece como "não encontrei" abaixo */ }

  const f = (typeof PROD_FICHAS !== 'undefined' ? PROD_FICHAS : []).find((x) => x.id === id);
  if (!f || typeof prodCard !== 'function') {
    $('modal-proc-meta').textContent = '';
    $('modal-proc-body').innerHTML = '<p class="text-sm text-brand-red py-6 text-center">Não consegui carregar o processo desta ficha agora.</p>';
    return;
  }
  // o card nasce FECHADO na aba Produção; no popup ele só faz sentido aberto
  if (typeof PROD_ABERTAS !== 'undefined') PROD_ABERTAS.add(id);
  $('modal-proc-meta').textContent = [f.ref, f.data_entrega ? 'entrega ' + dmy(f.data_entrega) : ''].filter(Boolean).join(' · ');
  $('modal-proc-body').innerHTML = prodCard(f);
  // desliga o que não funciona fora da Ficha Técnica, sem esconder (a informação
  // continua legível — o que some é a falsa promessa de clique).
  $('modal-proc-body').querySelectorAll('.prod-node, .prod-ajuste, .prod-del, .prod-toggle, .prod-edit').forEach((el) => {
    el.classList.remove('cursor-pointer');
    el.classList.add('pointer-events-none', 'opacity-70');
    el.setAttribute('tabindex', '-1');
  });
  if (window.lucide) lucide.createIcons();
}

function fecharProcesso() { const m = $('modal-proc'); if (m) m.classList.add('hidden'); PROC_FICHA_ID = null; }

/* Excluir a ficha do kanban. Some de TODOS os lugares porque o backend já apaga a ficha
   e os apontamentos numa transação (plano 197) — aqui basta recarregar o painel. */
async function excluirDoKanban(id) {
  if (!id) return;
  if (!confirm('Excluir esta ficha? Ela sai do kanban, da Ficha Técnica e da produção, junto com os apontamentos dela. Não dá para desfazer.')) return;
  try {
    await fetch('api/ficha.php', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'delete', id, csrf: window.__CSRF }),
    }).then((r) => r.json()).then((j) => { if (!j || j.ok === false) throw new Error(j && j.message); });
  } catch (e) {
    alert((e && e.message) || 'Não consegui excluir a ficha agora.');
    return;
  }
  fecharProcesso();
  if (typeof PROD_FICHAS !== 'undefined') PROD_FICHAS = [];   // força recarregar no próximo popup
  await load();                                               // redesenha o kanban inteiro
}

// re-anexado a cada render (innerHTML reescreve tudo)
function bindPeek() {
  document.querySelectorAll('.pan-proc').forEach((b) => b.addEventListener('click', () => {
    abrirProcesso(b.dataset.id, b.dataset.titulo);
  }));
  document.querySelectorAll('.pan-peek').forEach((b) => b.addEventListener('click', () => {
    if (typeof openPeek !== 'function') return;   // app-ficha.js ausente → não quebra
    openPeek(b.dataset.id, { titulo: b.dataset.titulo, meta: b.dataset.meta });
  }));
}

// Plano 213: abas do card "Pedidos em aberto". Mesmo padrão do PROD_FILTER da aba Produção
// da Ficha (web/app-ficha.js:715): variável de módulo, clique troca e re-renderiza.
let PAN_ABA = 'abertas';   // 'abertas' | 'atrasadas' | 'concluidas'

// colunas do mapa que estão expandidas (ver TODAS as fichas). Mesmo padrão do
// PROC_ABERTAS da aba Processos: Set no módulo, clique alterna e re-desenha.
// Sobrevive à troca de janela (Hoje/7/30) porque draw() re-chama drawMapa().
const PAN_MAPA_ABERTAS = new Set();
const PAN_MAPA_CAP = 4;
// A coluna FIM é a das CONCLUÍDAS (regra 2026-07-21: chegou no fim da esteira da
// marca = concluída). Ela abre até 15; o que passar disso vai para o arquivo, no
// botão "ver todas". Plano 202: deixou de ser só "Estoque" — agora reúne Estoque
// (Emaús) e Envio (Walk).
const PAN_FIM_CAP = 15;

function drawMapa() {
  const mapa = PAN.resumo?.mapa || {};
  $('pan-mapa').innerHTML = PAN_COLUNAS.map((e, i) => {
    const fichas = mapa[e] || [];
    const aberta = PAN_MAPA_ABERTAS.has(e);
    const fim    = e === 'fim';
    const teto   = aberta ? (fim ? PAN_FIM_CAP : fichas.length) : PAN_MAPA_CAP;
    const cards = fichas.slice(0, teto).map((o) => {
      const pct = o.meta > 0 ? Math.min(100, Math.round((o.feito / o.meta) * 100)) : 0;
      // Plano 213: o atraso deixou de ser só a cor da barra (que ninguém sabia ler) e
      // passou a estar escrito no card, junto da data de entrega. A cor continua.
      const cor = o.atrasada ? C.red : PAN_COR[e];
      // na coluna final o que importa é QUANDO concluiu, não o quanto falta
      /* Plano 230: o número de peças virou o gatilho do popup de PROCESSO (o nome já
         abria a ficha desde o plano 174 — são dois alvos diferentes de propósito, foi o
         pedido do operador). `pan-proc` como <button> e não como div clicável: precisa
         de foco por teclado e de nome acessível, já que é o único caminho para o
         processo a partir do kanban. */
      const pecasBtn = (txt) => PODE_FICHA
        ? `<button type="button" class="pan-proc text-[11px] text-slate-500 tabular-nums mt-0.5 text-left hover:text-brand-blue hover:underline decoration-dotted underline-offset-2 cursor-pointer"
             data-id="${esc(o.id)}" data-titulo="${esc([o.cliente, o.nome].filter(Boolean).join(' · ') || o.ref || o.id)}"
             title="Ver o processo desta ficha">${txt}</button>`
        : `<p class="text-[11px] text-slate-500 tabular-nums mt-0.5">${txt}</p>`;
      const rodape = fim
        ? pecasBtn(`${o.concluida_em ? 'concluída ' + dmy(o.concluida_em) : 'concluída'} · ${nf(o.feito)} peças`)
        : `${pecasBtn(`${nf(o.feito)} de ${nf(o.meta)} peças`)}
           ${o.entrega ? `<p class="text-[11px] tabular-nums mt-0.5 ${o.atrasada ? 'text-brand-red font-semibold' : 'text-slate-500'}">${o.atrasada ? 'atrasada · entrega ' : 'entrega '}${esc(dmy(o.entrega))}</p>` : ''}
           <div class="h-1 rounded-full overflow-hidden mt-1.5" style="background:rgba(255,255,255,.07)">
             <div class="h-full rounded-full" style="width:${pct}%;background:${cor}"></div>
           </div>`;
      return `<div class="rounded-xl p-2.5" style="background:rgba(255,255,255,.03);border:1px solid rgba(255,255,255,.06)">
        <div class="flex items-center gap-1.5 min-w-0">
          ${prioDot(o)}
          ${nomeFicha(o, 'block flex-1 min-w-0 text-xs text-white truncate')}
        </div>
        ${rodape}
      </div>`;
    }).join('');

    const btn = (cls, txt, attrs) =>
      `<button type="button" class="${cls} w-full min-h-11 text-[11px] text-slate-400 hover:text-white cursor-pointer" ${attrs}>${txt}</button>`;
    let extra = '';
    if (!aberta && fichas.length > PAN_MAPA_CAP) {
      const sobra = fichas.length - PAN_MAPA_CAP;
      extra = btn('pan-mais', `+${sobra} ficha${sobra > 1 ? 's' : ''}`, `data-etapa="${esc(e)}" aria-expanded="false"`);
    } else if (aberta) {
      extra = btn('pan-mais', 'mostrar menos', `data-etapa="${esc(e)}" aria-expanded="true"`);
      // aberta e ainda sobra concluída → o resto mora no arquivo
      if (fim && fichas.length > PAN_FIM_CAP) {
        extra += btn('pan-arquivo', `ver todas (${fichas.length})`, 'data-arquivo="1"');
      }
    }
    // expandida: limita a altura e rola dentro da coluna, senão uma coluna com
    // muitas fichas estica a página e desalinha as outras 4.
    const lista = `<div class="space-y-2${aberta ? ' max-h-[70vh] overflow-y-auto pr-1' : ''}">${cards || '<p class="text-[11px] text-slate-600">vazio</p>'}</div>`;
    /* Plano 232: `md:w-72 md:shrink-0` — largura fixa e proibida de encolher, que é o
       que faz as 7 colunas ficarem lado a lado e o mapa rolar na horizontal em vez de
       espremer tudo. No telefone a coluna volta a ocupar a linha inteira (empilhado
       continua sendo melhor que rolar de lado numa tela de 380px). */
    return `<div class="space-y-2 md:w-72 md:shrink-0">
      <div class="flex items-center justify-between">
        <p class="text-[11px] font-semibold uppercase tracking-wider text-slate-400">${i + 1}. ${esc(PAN_LABEL[e])}</p>
        <span class="text-[11px] text-slate-500">${fichas.length}</span>
      </div>
      ${lista}${extra}
    </div>`;
  }).join('');
  // drawMapa reescreve o innerHTML inteiro → re-anexa os listeners a cada render
  document.querySelectorAll('.pan-mais').forEach((b) => b.addEventListener('click', () => {
    const et = b.dataset.etapa;
    if (PAN_MAPA_ABERTAS.has(et)) PAN_MAPA_ABERTAS.delete(et); else PAN_MAPA_ABERTAS.add(et);
    drawMapa();
  }));
  document.querySelectorAll('.pan-arquivo').forEach((b) => b.addEventListener('click', abrirArquivo));
  bindPeek();
}

// ---- arquivo das concluídas: a lista inteira, fora da coluna do kanban ----
function abrirArquivo() {
  const lista = PAN.resumo?.mapa?.fim || [];
  $('modal-arquivo-sub').textContent = lista.length === 1
    ? '1 ficha concluída' : `${nf(lista.length)} fichas concluídas`;
  // Plano 240: overflow-x-auto no wrapper — "toda tabela" (item 2 do plano), mesmo esta
  // já cabendo hoje em 360px (colunas curtas).
  $('modal-arquivo-lista').innerHTML = lista.length
    ? `<div class="overflow-x-auto"><table class="w-full text-sm">
        <thead><tr class="text-[11px] uppercase tracking-wide text-slate-500 text-left">
          <th class="pb-2 font-medium">Cliente</th>
          <th class="pb-2 font-medium text-right">Peças</th>
          <th class="pb-2 font-medium">Concluída em</th>
        </tr></thead><tbody>${lista.map((o) => `
          <tr class="border-t border-line">
            <td class="py-2 pr-3 max-w-[280px]">
              <div class="flex items-center gap-2 min-w-0">${prioDot(o)}${nomeFicha(o, 'block flex-1 min-w-0 text-slate-200 truncate')}</div>
            </td>
            <td class="py-2 pr-3 text-right tabular-nums text-slate-300">${nf(o.feito)}</td>
            <td class="py-2 text-slate-400">${o.concluida_em ? esc(dmy(o.concluida_em)) : '—'}</td>
          </tr>`).join('')}</tbody></table></div>`
    : '<p class="text-sm text-slate-500 py-2">Nenhuma ficha concluída ainda.</p>';
  $('modal-arquivo').classList.remove('hidden');
  bindPeek();          // os nomes aqui também abrem o preview da folha
  lucide.createIcons();
}
function fecharArquivo() { $('modal-arquivo').classList.add('hidden'); }

boot();
