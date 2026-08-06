/* app-metas.js — página METAS (plano 159).
   Saiu de dentro da Gestão, onde era uma aba com mais QUATRO sub-abas: eram três
   níveis de navegação até "quanto vendi hoje contra o alvo do dia", que é o número
   mais olhado do painel. Agora é UMA página que rola, no estilo do Processos:
   período -> cartões de meta -> gráficos -> ticket médio -> top clientes -> cupons.

   NENHUMA conta mudou na mudança de arquivo. `metaSelo`, `metaCard`, a pró-rata,
   METAS_SEM_MES, os filtros de cupom e o rankBarra vieram como estavam. Se algum
   número divergir do que a aba mostrava, é bug — não "ajuste".

   Fonte: api/metas.php (determinístico, sem IA) + api/clientes.php?recorte=top +
   api/cupons.php. O front NUNCA soma receita: só divide a meta e compara.

   Ganho de graça: gestao.php JÁ carregava Chart.js (havia um comentário dizendo o
   contrário, desatualizado), mas a aba desenhava a série anual com barras de CSS.
   Aqui ela é gráfico — e o `serie_mensal`, que o endpoint sempre mandou e ninguém
   consumia, virou o segundo. */

let METAS_DATA = null;        // cache do fetch único de api/metas.php
let METAS_TOP_N = 20;         // toggle Top clientes (default 20)
let METAS_TOP_PUBLICO = 'varejo';   // Plano 185 — público do Top clientes, nasce em VAREJO
const METAS_SEM_MES = 4.345;  // semanas médias por mês
let METAS_MES_EDITAR = null;  // mês selecionado no editor de meta do admin (plano 188)
/* Período livre (plano 162): ano · mês · intervalo. Nasce no mês corrente porque
   é o recorte que se olha todo dia; o resto é a dois cliques. */
let PER_ANO = null, PER_MES = '', PER_DE = null, PER_ATE = null, PER_MODO = 'mes';
let PER_DADOS = null, PER_SEQ = 0;

let CUP_JAN = '30d';          // preset do bloco Cupons (plano 155)
let CUP_DATA = null;          // cache próprio do fetch de api/cupons.php
let CUP_DE = null, CUP_ATE = null;

/* Plano 188: a meta passou a morar no servidor, por mês (api/metas_config.php).
   O localStorage continua sendo LIDO por uma razão só: quem já tinha digitado uma
   meta no navegador não pode ver o alvo mudar sozinho no dia do deploy. Ele vira
   sugestão na caixa de importação (passo 4c) e some assim que a meta do mês for
   gravada no servidor. Não escreva mais nele. */
const METAS_KEY = 'emaus-meta-anual';   // legado — só leitura, para a importação

const metaAnualBase = () => (METAS_DATA ? (METAS_DATA.meta_anual_base || 0) : 0);
function metaLegadoLocal() { const v = parseFloat(localStorage.getItem(METAS_KEY) || ''); return (isFinite(v) && v > 0) ? v : null; }

/* Chave 'YYYY-MM' do mês corrente em horário local. NUNCA use toISOString() aqui:
   ele devolve UTC e, entre 21h e meia-noite BRT, viraria o mês seguinte no último
   dia do mês. É a mesma pegadinha documentada em `dmy` (app-shared.js). */
function mesCorrente() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

/* A meta do MÊS, com degrau explícito de origem:
     1. meta cadastrada para este mês  -> o que o operador definiu
     2. base derivada / 12             -> régua histórica, marcada como tal na tela
   Nunca invente um terceiro caminho silencioso: a tela precisa dizer qual dos dois
   está mostrando (é o que faltava e fez o operador procurar "as metas de venda"). */
function metaDoMes() {
  const cad = (METAS_DATA && METAS_DATA.metas_cadastradas) || {};
  const m = cad[mesCorrente()];
  if (m > 0) return { valor: m, origem: 'cadastrada' };
  return { valor: metaAnualBase() / 12, origem: 'derivada' };
}

async function boot() {
  buildTopNav('metas');
  bindShellControls();
  applyTheme(currentTheme(), false);
  loadIdentity();
  scaffold();
  lucide.createIcons();

  const j = await fetch('api/metas.php', { cache: 'no-store' }).then((r) => r.json()).catch(() => null);
  if (!j || j.ok === false) {
    const esperando = j && j.status === 'awaiting';
    $('sec-metas').innerHTML = `<div class="card rounded-2xl p-4"><p class="text-sm ${esperando ? 'text-slate-500' : 'text-brand-red'} py-2">${
      esperando ? 'Banco de clientes ainda não publicado no servidor.' : 'Não consegui carregar as metas agora.'}</p></div>`;
    return;
  }
  METAS_DATA = j;
  drawMetas();
  const hoje = new Date();
  PER_ANO = String(hoje.getFullYear());
  PER_MES = String(hoje.getMonth() + 1).padStart(2, '0');
  desenhaPeriodo(); carregarPeriodo();
  drawGraficos();
  drawPerfil();
  drawTop();
  fetchCupons();
  lucide.createIcons();
}

/* Uma página que rola, no lugar de 4 sub-abas. Cada bloco pesado (Top clientes,
   Cupons) faz o PRÓPRIO fetch e desenha quando chega — a página não espera todos. */
function scaffold() {
  $('content').innerHTML = `
    <div id="sec-metas"><p class="text-sm text-slate-500 py-3">Carregando…</p></div>
    <div id="sec-periodo"></div>
    <div id="sec-graficos" class="grid lg:grid-cols-2 gap-4"></div>
    <div id="sec-perfil"></div>
    <div id="sec-top"></div>
    <div id="sec-cupons"></div>`;
}

// selo adiantado/atrasado: compara realizado com a fatia da meta esperada até agora (pró-rata).
function metaSelo(realizado, esperado) {
  const diff = realizado - esperado;
  const pct = esperado > 0 ? (diff / esperado * 100) : 0;
  const ok = diff >= 0;
  /* Plano 187 (operador, 2026-08-06): "o atrasado em vermelho". O degrau âmbar
     de "atrasado mas acima de 90% do esperado" saiu — atrasado é atrasado, e a
     porcentagem no próprio selo já diz o quão longe está. */
  const cor = ok ? C.green : C.red;
  const sinal = diff >= 0 ? '+' : '−';
  return gesTag(`${ok ? 'adiantado' : 'atrasado'} ${sinal}${brl(Math.abs(diff))} · ${sinal}${Math.abs(pct).toFixed(0)}%`, cor);
}

/* Plano 187 — hierarquia invertida a pedido do operador (2026-08-06):
   "inverteu metas para deixar em negrito maior, e o que foi feito hoje (...) em vermelho".
   Antes o número grande era o REALIZADO e a meta era legenda cinza de 12px: a página
   chamada Metas respondia "quanto vendi" em vez de "qual é o alvo". Agora a meta é o
   número principal (24px, negrito) e o realizado vem logo abaixo, em vermelho, com o
   rótulo explícito — sem o rótulo, dois valores em BRL empilhados viram adivinhação. */
function metaCard(titulo, meta, realizado, esperado, contexto) {
  return `<div class="card rounded-2xl p-4">
    <div class="text-[11px] uppercase tracking-wide text-slate-500 mb-1">${esc(titulo)}</div>
    <div class="text-2xl font-display font-bold text-white tnum">meta ${brl(meta)}</div>
    <div class="text-lg font-display font-semibold text-brand-red tnum mt-0.5">${brl(realizado)} <span class="text-[12px] font-normal text-slate-500">feito${contexto ? ' · ' + esc(contexto) : ''}</span></div>
    <div class="mt-2">${metaSelo(realizado, esperado)}</div>
  </div>`;
}

/* Meses que o admin pode editar no seletor: do mês passado até 12 meses à frente —
   "definir a meta de meses futuros sem esperar chegar" (nota do plano 188). */
function mesesParaEditar() {
  const out = [];
  const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - 1);
  for (let i = 0; i < 14; i++) {
    out.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
    d.setMonth(d.getMonth() + 1);
  }
  return out;
}
function rotuloMesAno(ymKey) {
  const [ano, mes] = ymKey.split('-');
  const nome = (PER_MESES.find(([k]) => k === mes) || [, mes])[1];
  return `${nome} de ${ano}`;
}

async function recarregarMetas() {
  const j = await fetch('api/metas.php', { cache: 'no-store' }).then((r) => r.json()).catch(() => null);
  if (j && j.ok !== false) METAS_DATA = j;
  drawMetas();
}

async function salvarMetaMes(anoMes, valor, isImport) {
  const status = $('meta-mes-status');
  const v = parseFloat(valor);
  if (!isFinite(v) || v <= 0) { if (status) status.textContent = 'Valor precisa ser maior que zero.'; return; }
  if (status) status.textContent = 'Salvando…';
  const j = await fetch('api/metas_config.php', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ action: 'save', csrf: window.__CSRF, ano_mes: anoMes, valor: v }),
  }).then((r) => r.json()).catch(() => null);
  if (!j || j.ok === false) { if (status) status.textContent = (j && j.message) || 'Não consegui salvar agora.'; return; }
  if (isImport) localStorage.removeItem(METAS_KEY);
  await recarregarMetas();
}

function drawMetas() {
  const d = METAS_DATA, rz = d.realizado;
  const diasMes = rz.dias_no_mes || 30, diaMes = rz.dia_do_mes || 1;
  const alvo = metaDoMes();
  const mMes = alvo.valor, mSem = mMes / METAS_SEM_MES, mDia = mMes / diasMes;
  // pró-rata até agora: mês = dia_do_mes/dias_no_mes; semana = dia da semana (seg→dom) /7; dia = meta cheia.
  const diaSemana = ((new Date().getDay() + 6) % 7) + 1;   // seg=1 … dom=7
  const espMes = mMes * (diaMes / diasMes);
  const espSem = mSem * (diaSemana / 7);
  const espDia = mDia;

  const isAdmin = window.__ROLE === 'admin';
  if (!METAS_MES_EDITAR) METAS_MES_EDITAR = mesCorrente();
  const cad = d.metas_cadastradas || {};
  const legado = metaLegadoLocal();
  const semMetaEsteMes = !(cad[mesCorrente()] > 0);
  const valorEditar = cad[METAS_MES_EDITAR] != null ? cad[METAS_MES_EDITAR] : '';

  // A série anual saiu daqui: virou gráfico em drawGraficos(). Era desenhada com
  // barras de CSS porque um comentário dizia que gestao.php não carregava Chart.js.
  $('sec-metas').innerHTML = `
    <div class="card rounded-2xl p-4 mb-3 border border-brand-blue/25">
      ${isAdmin ? `
      <div class="flex flex-wrap items-center gap-2">
        <label class="text-sm text-slate-300">Meta de venda de</label>
        <select id="meta-mes-sel" class="min-h-11 bg-ink-700 border border-line rounded-lg px-3 text-sm cursor-pointer">
          ${mesesParaEditar().map((ym) => `<option value="${ym}"${ym === METAS_MES_EDITAR ? ' selected' : ''}>${esc(rotuloMesAno(ym))}</option>`).join('')}
        </select>
        <input id="meta-mes-in" type="number" min="0" step="1000" value="${valorEditar}" placeholder="R$" class="w-40 bg-ink-700/60 border border-line rounded-lg px-2.5 py-1.5 text-sm text-white outline-none focus:border-brand-blue">
        <button id="meta-mes-salvar" class="cursor-pointer px-3 py-1.5 rounded-lg bg-brand-blue text-white text-sm font-medium">Salvar meta deste mês</button>
        <span id="meta-mes-status" class="text-[12px] text-slate-500"></span>
      </div>
      ${alvo.origem === 'derivada' ? `<p class="text-[12px] text-slate-500 mt-2">Nenhuma meta definida para ${esc(rotuloMesAno(mesCorrente()))}. Usando a média dos últimos 12 meses (${brl(metaAnualBase() / 12)}/mês) como referência.</p>` : ''}
      ${(legado != null && semMetaEsteMes) ? `<button id="meta-importar-legado" class="cursor-pointer mt-2 px-3 py-1.5 rounded-lg text-brand-blue hover:underline text-[12px]">Importar a meta que estava salva neste navegador (${brl(legado)}/ano → ${brl(legado / 12)}/mês)</button>` : ''}
      ` : `
      <div class="text-sm text-slate-300">Meta de ${esc(rotuloMesAno(mesCorrente()))}: <strong class="text-white">${brl(mMes)}</strong>
        <span class="text-[11px] text-slate-500">${alvo.origem === 'cadastrada' ? '· definida pelo admin' : '· referência (média dos últimos 12 meses) — nenhuma meta cadastrada'}</span></div>
      `}
    </div>
    <div class="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-3">
      ${metaCard('Hoje', mDia, rz.dia.receita, espDia, `${nf(rz.dia.pedidos)} pedidos`)}
      ${metaCard('Esta semana', mSem, rz.semana.receita, espSem, `${nf(rz.semana.pedidos)} pedidos`)}
      ${metaCard('Este mês', mMes, rz.mes.receita, espMes, `dia ${diaMes}/${diasMes} · ${nf(rz.mes.pedidos)} pedidos`)}
    </div>
    <div class="card rounded-2xl p-4 mb-3">
      <div class="text-[11px] uppercase tracking-wide text-slate-500 mb-1">Como a meta se divide</div>
      <p class="text-lg text-slate-300">Meta do mês ${brl(mMes)} ÷ ${METAS_SEM_MES} = <strong class="text-white font-semibold">${brl(mSem)}/semana</strong> · ÷ ${diasMes} dias = <strong class="text-white font-semibold">${brl(mDia)}/dia</strong>.</p>
      <p class="text-[12px] text-slate-500 mt-1">O selo compara o realizado com a fatia da meta esperada até agora (mês: dia ${diaMes} de ${diasMes}; a meta do dia é o alvo cheio do dia corrente).</p>
    </div>
    <div class="card rounded-2xl p-4">
      <div class="text-[11px] uppercase tracking-wide text-slate-500 mb-1">Contexto de sazonalidade</div>
      <p class="text-sm text-slate-300">Out/Nov/Dez são os meses fortes; Jan/Fev os mais fracos. Dentro do mês, a 1ª dezena (dias 1–10) costuma vender mais que a 2ª (11–20), e essa mais que a 3ª (21–30). Considere isso ao ler o "atrasado" no começo do mês.</p>
    </div>`;

  if (isAdmin) {
    $('meta-mes-sel').addEventListener('change', (e) => { METAS_MES_EDITAR = e.target.value; drawMetas(); });
    $('meta-mes-salvar').addEventListener('click', () => salvarMetaMes(METAS_MES_EDITAR, $('meta-mes-in').value));
    const btnImportar = $('meta-importar-legado');
    if (btnImportar) btnImportar.addEventListener('click', () => salvarMetaMes(mesCorrente(), Math.round(legado / 12), true));
  }
  lucide.createIcons();
}

const PER_MESES = [['01','Janeiro'],['02','Fevereiro'],['03','Março'],['04','Abril'],['05','Maio'],['06','Junho'],
                  ['07','Julho'],['08','Agosto'],['09','Setembro'],['10','Outubro'],['11','Novembro'],['12','Dezembro']];

/* Traduz a escolha (ano/mês ou intervalo) em duas datas. `new Date` de fora daqui
   não entra: 'YYYY-MM-DD' é lido como UTC e volta um dia no fuso BR — mesma
   pegadinha documentada em `dmy` (app-shared.js). */
function periodoEscolhido() {
  if (PER_MODO === 'custom') return (PER_DE && PER_ATE) ? { de: PER_DE, ate: PER_ATE } : null;
  if (!PER_ANO) return null;
  if (!PER_MES) return { de: `${PER_ANO}-01-01`, ate: `${PER_ANO}-12-31` };
  const ultimo = new Date(Number(PER_ANO), Number(PER_MES), 0).getDate();   // dia 0 do mês seguinte = último deste
  return { de: `${PER_ANO}-${PER_MES}-01`, ate: `${PER_ANO}-${PER_MES}-${String(ultimo).padStart(2, '0')}` };
}

function rotuloPeriodo() {
  const r = periodoEscolhido();
  if (!r) return '';
  if (PER_MODO === 'custom') return 'Intervalo escolhido';   // as datas já vêm no subtítulo — não repetir
  if (!PER_MES) return `ano de ${PER_ANO}`;
  return `${(PER_MESES.find(([k]) => k === PER_MES) || [, PER_MES])[1]} de ${PER_ANO}`;
}

function desenhaPeriodo() {
  const box = $('sec-periodo'); if (!box) return;
  const anos = (METAS_DATA.serie_anual || []).map((a) => String(a.ano)).reverse();
  const opt = (v, rot, sel) => `<option value="${esc(v)}"${sel ? ' selected' : ''}>${esc(rot)}</option>`;
  const sel = 'min-h-11 bg-ink-700 border border-line rounded-lg px-3 text-sm cursor-pointer';

  box.innerHTML = `
    <div class="card rounded-2xl p-4 mt-3">
      <div class="flex items-center gap-2 mb-3">
        <i data-lucide="calendar-search" class="w-4 h-4 text-brand-blue"></i>
        <h3 class="font-display font-semibold text-white text-sm">Faturamento por período</h3>
        <span class="text-[12px] text-slate-500">escolha um mês, um ano inteiro, ou um intervalo</span>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <div class="glass inline-flex p-1 rounded-xl gap-1" role="tablist">
          <button type="button" data-pmodo="mes"    class="pmodo-btn min-h-11 px-3.5 text-sm rounded-lg cursor-pointer">Mês / ano</button>
          <button type="button" data-pmodo="custom" class="pmodo-btn min-h-11 px-3.5 text-sm rounded-lg cursor-pointer">Intervalo</button>
        </div>
        ${PER_MODO === 'mes' ? `
          <select id="per-mes" class="${sel}" aria-label="Mês">
            ${opt('', 'Ano inteiro', PER_MES === '')}
            ${PER_MESES.map(([k, r]) => opt(k, r, PER_MES === k)).join('')}
          </select>
          <select id="per-ano" class="${sel}" aria-label="Ano">
            ${anos.map((a) => opt(a, a, PER_ANO === a)).join('')}
          </select>`
        : `
          <input type="date" id="per-de"  value="${esc(PER_DE || '')}"  class="${sel}" aria-label="Data inicial">
          <span class="text-slate-500 text-sm">até</span>
          <input type="date" id="per-ate" value="${esc(PER_ATE || '')}" class="${sel}" aria-label="Data final">
          <button type="button" id="per-go" class="min-h-11 px-4 text-sm rounded-lg bg-brand-blue text-white cursor-pointer font-medium">Ver</button>
          <span id="per-erro" class="text-sm text-brand-red"></span>`}
      </div>
      <div id="per-resultado" class="mt-4"></div>
    </div>`;

  document.querySelectorAll('.pmodo-btn').forEach((b) => {
    const on = b.dataset.pmodo === PER_MODO;
    b.classList.toggle('bg-brand-blue', on); b.classList.toggle('text-white', on);
    b.classList.toggle('font-medium', on);   b.classList.toggle('text-slate-400', !on);
    b.addEventListener('click', () => {
      PER_MODO = b.dataset.pmodo;
      if (PER_MODO === 'custom' && (!PER_DE || !PER_ATE)) {
        const r = periodoEscolhido(); if (r) { PER_DE = r.de; PER_ATE = r.ate; }
      }
      desenhaPeriodo();
      if (periodoEscolhido()) carregarPeriodo();
    });
  });
  const mudou = () => {
    PER_MES = $('per-mes').value; PER_ANO = $('per-ano').value;
    desenhaPeriodo(); carregarPeriodo();
  };
  if ($('per-mes')) { $('per-mes').addEventListener('change', mudou); $('per-ano').addEventListener('change', mudou); }
  const go = $('per-go');
  if (go) go.addEventListener('click', () => {
    const de = $('per-de').value, ate = $('per-ate').value;
    // erro na própria linha, nunca alert() — mesma regra do componente de período
    if (!de || !ate) { $('per-erro').textContent = 'Escolha as duas datas.'; return; }
    if (de > ate)    { $('per-erro').textContent = 'A data inicial não pode ser maior que a final.'; return; }
    $('per-erro').textContent = ''; PER_DE = de; PER_ATE = ate; carregarPeriodo();
  });
  if (PER_DADOS) desenhaResultadoPeriodo();
  lucide.createIcons();
}

async function carregarPeriodo() {
  const r = periodoEscolhido(); if (!r) return;
  const seq = ++PER_SEQ;
  const cx = $('per-resultado');
  if (cx) cx.innerHTML = '<p class="text-sm text-slate-500 py-3">Carregando…</p>';
  const j = await fetch(`api/metas.php?de=${encodeURIComponent(r.de)}&ate=${encodeURIComponent(r.ate)}`, { cache: 'no-store' })
    .then((x) => x.json()).catch(() => null);
  if (seq !== PER_SEQ) return;   // uma escolha mais nova já saiu — descarta esta
  if (!j || !j.periodo) { if (cx) cx.innerHTML = '<p class="text-sm text-brand-red py-3">Não consegui buscar esse período.</p>'; return; }
  PER_DADOS = j.periodo;
  desenhaResultadoPeriodo();
}

function desenhaResultadoPeriodo() {
  const cx = $('per-resultado'); if (!cx || !PER_DADOS) return;
  const p = PER_DADOS, c = p.comparativo || {};
  /* O comparativo com o MESMO intervalo um ano antes não é enfeite: faturamento de
     um mês sozinho é um número sem régua. Só aparece quando há base — sem venda no
     ano anterior, "+100%" seria ruído, não informação. */
  const temBase = (c.receita || 0) > 0;
  const varPct = temBase ? ((p.receita - c.receita) / c.receita * 100) : null;
  const seta = varPct == null ? '' : (varPct >= 0 ? 'arrow-up-right' : 'arrow-down-right');
  const cor  = varPct == null ? '' : (varPct >= 0 ? 'text-brand-green' : 'text-brand-red');

  const kpi = (rot, val, sub) => `<div class="rounded-xl border border-line p-3">
    <div class="text-[11px] uppercase tracking-wide text-slate-500">${esc(rot)}</div>
    <div class="text-xl font-display font-semibold text-white tnum mt-0.5">${val}</div>
    ${sub ? `<div class="text-[12px] text-slate-500 mt-0.5">${sub}</div>` : ''}</div>`;

  cx.innerHTML = `
    <p class="text-sm text-slate-300 mb-2">
      <b class="text-white">${esc(rotuloPeriodo())}</b>
      <span class="text-slate-500">· ${dmy(p.de)} a ${dmy(p.ate)}</span>
    </p>
    <div class="grid grid-cols-2 lg:grid-cols-5 gap-3">
      ${kpi('Faturamento', brl(p.receita), temBase
          ? `<span class="${cor} inline-flex items-center gap-1"><i data-lucide="${seta}" class="w-3 h-3"></i>${varPct >= 0 ? '+' : ''}${varPct.toFixed(1)}% vs ${dmy(c.de).slice(6)}</span>`
          : 'sem base no ano anterior')}
      ${kpi('Pedidos pagos', nf(p.finalizados), `${nf(p.pedidos)} no total`)}
      ${kpi('Ticket médio', brl(p.ticket))}
      ${kpi('Clientes', nf(p.clientes))}
      ${kpi('Descontos', brl(p.desconto), `${brl(p.envio)} de frete`)}
    </div>
    ${(p.serie || []).length > 1 ? `<div class="h-56 mt-4"><canvas id="chart-periodo"></canvas></div>` : ''}`;

  if ((p.serie || []).length > 1) {
    const rot = (k) => (p.granularidade === 'mes' ? `${k.slice(5, 7)}/${k.slice(2, 4)}` : `${k.slice(8)}/${k.slice(5, 7)}`);
    mkChart('chart-periodo', 'bar', {
      labels: p.serie.map((x) => rot(x.chave)),
      datasets: [{ data: p.serie.map((x) => x.receita), backgroundColor: barFill(C.blue), borderRadius: 4 }],
    }, { plugins: { legend: { display: false } }, scales: { x: axisXcat(), y: axisY() } });
  }
  lucide.createIcons();
}

/* Faturamento por ano e mês a mês. A série ANUAL era desenhada com barras de CSS
   porque um comentário dizia que gestao.php não carregava Chart.js — carregava. A
   série MENSAL nunca foi desenhada: api/metas.php sempre mandou `serie_mensal` e
   o front jogava fora a cada carregamento. */
function drawGraficos() {
  const d = METAS_DATA;
  $('sec-graficos').innerHTML = `
    <div class="card rounded-2xl p-4">
      <div class="flex items-center gap-2 mb-3"><i data-lucide="bar-chart-3" class="w-4 h-4 text-brand-blue"></i>
        <h4 class="font-display font-semibold text-white text-sm">Faturamento por ano</h4></div>
      <div class="h-64"><canvas id="chart-metas-ano"></canvas></div>
    </div>
    <div class="card rounded-2xl p-4">
      <div class="flex items-center gap-2 mb-3"><i data-lucide="trending-up" class="w-4 h-4 text-brand-blue"></i>
        <h4 class="font-display font-semibold text-white text-sm">Mês a mês <span class="text-[11px] font-normal text-slate-500">· últimos 13 meses</span></h4></div>
      <div class="h-64"><canvas id="chart-metas-mes"></canvas></div>
    </div>`;

  const anos = d.serie_anual || [];
  mkChart('chart-metas-ano', 'bar', {
    labels: anos.map((a) => a.ano),
    datasets: [{ data: anos.map((a) => a.receita), backgroundColor: barFill(C.blue), borderRadius: 6 }],
  }, { indexAxis: 'y', plugins: { legend: { display: false } }, scales: { x: axisX(), y: axisYcat() } });

  const meses = d.serie_mensal || [];
  // '2026-08' -> '08/26'. Sem new Date(): 'YYYY-MM' vira UTC e volta um mês no fuso BR.
  const rotMes = (m) => `${m.slice(5, 7)}/${m.slice(2, 4)}`;
  mkChart('chart-metas-mes', 'line', {
    labels: meses.map((x) => rotMes(x.mes)),
    datasets: [{ data: meses.map((x) => x.receita), borderColor: C.blue,
                 backgroundColor: 'rgba(91,75,224,.10)', fill: true, tension: .35, pointRadius: 3 }],
  }, { plugins: { legend: { display: false } }, scales: { x: axisXcat(), y: axisY() } });
  lucide.createIcons();
}

function drawPerfil() {
  const t = METAS_DATA.ticket_medio, g = t.geral;
  const estRows = (t.por_estado || []).map((e) => `<tr class="border-t border-line">
    <td class="py-2 pr-4 text-white">${esc(e.estado)}</td>
    <td class="py-2 pr-4 text-slate-300 tnum whitespace-nowrap">${brl(e.ticket)}</td>
    <td class="py-2 pr-4 text-slate-300 tnum">${nf(e.pedidos)}</td>
    <td class="py-2 text-slate-400 tnum whitespace-nowrap">${brl(e.receita)}</td></tr>`).join('');
  const cidRows = (t.por_cidade || []).map((c) => `<tr class="border-t border-line">
    <td class="py-2 pr-4 text-white">${esc(c.cidade)}${c.estado ? ` <span class="text-slate-500">/ ${esc(c.estado)}</span>` : ''}</td>
    <td class="py-2 pr-4 text-slate-300 tnum whitespace-nowrap">${brl(c.ticket)}</td>
    <td class="py-2 text-slate-300 tnum">${nf(c.pedidos)}</td></tr>`).join('');

  $('sec-perfil').innerHTML = `
    <div class="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-3">
      <div class="card rounded-2xl p-4"><div class="text-[11px] uppercase tracking-wide text-slate-500 mb-1">Ticket médio geral</div><div class="text-2xl font-display font-semibold text-white tnum">${brl(g.ticket)}</div></div>
      <div class="card rounded-2xl p-4"><div class="text-[11px] uppercase tracking-wide text-slate-500 mb-1">Pedidos pagos</div><div class="text-2xl font-display font-semibold text-white tnum">${nf(g.pedidos)}</div></div>
      <div class="card rounded-2xl p-4"><div class="text-[11px] uppercase tracking-wide text-slate-500 mb-1">Faturamento total</div><div class="text-2xl font-display font-semibold text-white tnum">${brl(g.receita)}</div></div>
    </div>
    <p class="text-[12px] text-slate-500 mb-3">ticket médio = faturamento pago ÷ nº de pedidos pagos (exclui cancelado e pendente).</p>
    <div class="grid grid-cols-1 lg:grid-cols-2 gap-3">
      <div class="card rounded-2xl p-4">
        <h4 class="font-display font-semibold text-white text-sm mb-2">Por estado</h4>
        <div class="overflow-x-auto"><table class="w-full text-sm">
          <thead><tr class="text-left text-[11px] uppercase tracking-wide text-slate-500"><th class="pb-2 pr-4 font-medium">UF</th><th class="pb-2 pr-4 font-medium">Ticket médio</th><th class="pb-2 pr-4 font-medium">Pedidos</th><th class="pb-2 font-medium">Faturamento</th></tr></thead>
          <tbody>${estRows || '<tr><td class="py-2 text-slate-500" colspan="4">Sem dados.</td></tr>'}</tbody></table></div>
      </div>
      <div class="card rounded-2xl p-4">
        <h4 class="font-display font-semibold text-white text-sm mb-2">Por cidade (top 30)</h4>
        <div class="overflow-x-auto"><table class="w-full text-sm">
          <thead><tr class="text-left text-[11px] uppercase tracking-wide text-slate-500"><th class="pb-2 pr-4 font-medium">Cidade / UF</th><th class="pb-2 pr-4 font-medium">Ticket médio</th><th class="pb-2 font-medium">Pedidos</th></tr></thead>
          <tbody>${cidRows || '<tr><td class="py-2 text-slate-500" colspan="3">Sem dados.</td></tr>'}</tbody></table></div>
      </div>
    </div>`;
  lucide.createIcons();
}

function drawTop() {
  $('sec-top').innerHTML = `
    <div class="card rounded-2xl p-4">
      <div class="flex items-center gap-2 mb-3">
        <i data-lucide="trophy" class="w-4 h-4 text-brand-amber"></i>
        <h4 class="font-display font-semibold text-white text-sm">Top clientes — quem mais gastou</h4>
        <span class="ml-auto flex gap-1">
          ${['varejo', 'atacado', 'todos'].map((p) => `<button data-topp="${p}" class="topp-btn cursor-pointer px-3 py-1 text-sm rounded-lg text-slate-400 capitalize">${p}</button>`).join('')}
          ${[10, 15, 20].map((n) => `<button data-topn="${n}" class="topn-btn cursor-pointer px-3 py-1 text-sm rounded-lg text-slate-400">${n}</button>`).join('')}
        </span>
      </div>
      <div id="metas-top-table"><p class="text-sm text-slate-500 py-2">Carregando…</p></div>
    </div>`;
  document.querySelectorAll('.topn-btn').forEach((b) => b.addEventListener('click', () => { METAS_TOP_N = +b.dataset.topn; paintTopNBtns(); fetchMetasTop(); }));
  document.querySelectorAll('.topp-btn').forEach((b) => b.addEventListener('click', () => { METAS_TOP_PUBLICO = b.dataset.topp; paintTopPBtns(); fetchMetasTop(); }));
  paintTopNBtns();
  paintTopPBtns();
  lucide.createIcons();
  fetchMetasTop();
}

function paintTopNBtns() {
  document.querySelectorAll('.topn-btn').forEach((x) => {
    const on = +x.dataset.topn === METAS_TOP_N;
    x.classList.toggle('bg-brand-blue', on); x.classList.toggle('text-white', on); x.classList.toggle('text-slate-400', !on);
  });
}

function paintTopPBtns() {
  document.querySelectorAll('.topp-btn').forEach((x) => {
    const on = x.dataset.topp === METAS_TOP_PUBLICO;
    x.classList.toggle('bg-brand-blue', on); x.classList.toggle('text-white', on); x.classList.toggle('text-slate-400', !on);
  });
}

async function fetchMetasTop() {
  const box = $('metas-top-table'); if (!box) return;
  const j = await fetch(`api/clientes.php?recorte=top&n=${METAS_TOP_N}&publico=${METAS_TOP_PUBLICO}&sort=total_gasto&dir=desc`, { cache: 'no-store' }).then((r) => r.json()).catch(() => null);
  if (!box.isConnected) return;
  if (!j || j.ok === false) { box.innerHTML = '<p class="text-sm text-slate-500 py-2">Não consegui carregar agora.</p>'; return; }
  const rows = j.rows || [];
  if (!rows.length) { box.innerHTML = '<p class="text-sm text-slate-500 py-2">Sem dados suficientes.</p>'; return; }
  const body = rows.map((c, i) => `<tr class="border-t border-line">
    <td class="py-2 pr-3 text-slate-500 tnum text-right">${i + 1}</td>
    <td class="py-2 pr-4 text-white min-w-0"><div class="min-w-0">${esc(c.nome || '—')}${c.email ? `<br><span class="text-[11px] text-slate-500">${esc(c.email)}</span>` : ''}</div></td>
    <td class="py-2 pr-4 text-slate-400">${esc([c.cidade, c.estado].filter(Boolean).join(' / ') || '—')}</td>
    <td class="py-2 pr-4 text-slate-300 tnum">${nf(c.total_pedidos)}</td>
    <td class="py-2 text-slate-300 tnum whitespace-nowrap">${brl(c.total_gasto)}</td></tr>`).join('');
  box.innerHTML = `<div class="overflow-x-auto"><table class="w-full text-sm">
    <thead><tr class="text-left text-[11px] uppercase tracking-wide text-slate-500">
      <th class="pb-2 pr-3 font-medium text-right">#</th><th class="pb-2 pr-4 font-medium">Cliente</th>
      <th class="pb-2 pr-4 font-medium">Local</th><th class="pb-2 pr-4 font-medium">Pedidos</th>
      <th class="pb-2 font-medium">Total gasto</th></tr></thead><tbody>${body}</tbody></table></div>`;
}

async function fetchCupons() {
  const box = $('sec-cupons'); if (!box) return;
  const jan = CUP_JAN, cde = CUP_DE, cate = CUP_ATE;
  box.innerHTML = '<p class="text-sm text-slate-500 py-3">Carregando…</p>';
  /* O componente fala '7d'/'14d'/'30d'; api/cupons.php fala '7'/'14'/'30'.
     A tradução é AQUI, na borda — cupons.php é lido por mais de um caminho e
     mudar o vocabulário dele seria mudar contrato por conveniência de tela. */
  const janelaApi = String(jan).replace(/d$/, '');
  const qs = (jan === 'custom' && cde && cate)
    ? `de=${encodeURIComponent(cde)}&ate=${encodeURIComponent(cate)}`
    : `janela=${encodeURIComponent(janelaApi)}`;
  const j = await fetch(`api/cupons.php?${qs}`, { cache: 'no-store' }).then((r) => r.json()).catch(() => null);
  // guarda de corrida: o await volta depois de trocar de aba/janela (idioma de :204 e :333)
  // Plano 119: as datas entram na guarda — trocar só o intervalo também invalida a resposta.
  // guarda de corrida: o await volta depois de trocar o período (idioma preservado da Gestão)
  if (jan !== CUP_JAN || cde !== CUP_DE || cate !== CUP_ATE || !box.isConnected) return;
  if (!j || j.ok === false) {
    const awaiting = j && j.status === 'awaiting';
    box.innerHTML = `<div class="card rounded-2xl p-4"><p class="text-sm ${awaiting ? 'text-slate-500' : 'text-brand-red'} py-2">${awaiting ? 'Banco de clientes ainda não publicado no servidor.' : 'Não consegui carregar os cupons agora.'}</p></div>`;
    return;
  }
  CUP_DATA = j;
  drawCupons();
}

// Chip de um cupom dentro da linha do influenciador — carrega o estado (usos + alerta).
function cupChip(c) {
  return gesTag(`${esc(c.codigo)} · ${nf(c.usos)} uso${c.usos === 1 ? '' : 's'}`, c.alerta ? C.red : C.slate);
}

function rankBarra(receita, maxRec) {
  // O piso de 2% só vale QUEM FATUROU: ele existe p/ a barra não sumir numa receita
  // pequena, mas aplicado a receita 0 pintaria um segmento azul para as ~24 pessoas
  // com R$ 0,00 (a maior parte da tabela em 30d). Faturou 0 = barra 0; o trilho
  // (bg-brand-blue/15) continua lá, mostrando "tem barra aqui, está vazia".
  const pct = receita > 0 ? Math.max(2, receita / maxRec * 100) : 0;
  return `<div class="h-2 rounded bg-brand-blue/15"><div class="h-2 rounded bg-brand-blue" style="width:${pct}%"></div></div>`;
}

function drawCupons() {
  const box = $('sec-cupons'); if (!box) return;
  const d = CUP_DATA;
  const alertas = d.alertas || [];
  const rank = d.rank_influenciadores || [];
  const cupons = d.cupons || [];
  // separa quem vendeu (payload já vem ordenado por receita desc — só cortamos nos 10
  // primeiros) de quem ainda não vendeu (sem corte, vira o bloco "Ainda sem venda" abaixo).
  const venderam = rank.filter((r) => r.receita > 0).slice(0, 10);
  const semVenda = rank.filter((r) => r.receita === 0);
  const maxRec = Math.max(1, ...venderam.map((r) => r.receita || 0));   // o mesmo Math.max(1,…) de :259 — guarda contra maxRec=0 (NaN%)

  /* Plano 155: um componente só. O 'Tudo' saiu do seletor (decisão do operador),
     então o campo "de" nasce no PRIMEIRO USO de cupom que o banco conhece — sem
     isso, "ver desde o começo" viraria adivinhar em que ano a série começa. */
  const cupPeriodo = periodoControl({
    id: 'cup', valor: CUP_JAN, modo: 'exato',
    de: CUP_DE || d.primeiro_uso || d.de, ate: CUP_ATE || d.ate,
    dicaCustom: d.primeiro_uso
      ? `O primeiro cupom registrado é de ${dmy(d.primeiro_uso)} — deixe a data inicial como veio para ver desde o começo.`
      : '',
  });

  // faixa de alerta — só renderiza se houver alerta. Copy derivada do dado (§0.5): nunca fixa.
  // Os TRÊS blocos são independentes e cada título conta SÓ a sua categoria: contar
  // categorias juntas no mesmo título faz o card mentir (o número contradiz os
  // chips logo abaixo, e "3 vão travar" com zero travando é simplesmente falso).
  // 'invertido' (cadastro trocado na LI) vem primeiro — é o mais grave e o mais acionável.
  const invAlerts = alertas.filter((a) => a.tipo === 'invertido');
  const tetoAlerts = alertas.filter((a) => a.tipo === 'teto');
  const vencAlerts = alertas.filter((a) => a.tipo === 'vencido');
  const inv = invAlerts.length, t = tetoAlerts.length, v = vencAlerts.length;
  // sem nenhum travando/invertido, o card é só de vencidos → âmbar, não o vermelho de urgência.
  // Classe INTEIRA nos dois ramos (nunca `border-brand-${cor}/40`): o Tailwind Play CDN gera
  // CSS a partir das classes que vê, e um nome montado por interpolação é frágil de propósito.
  const cardCor = (inv || t)
    ? 'border-brand-red/40 bg-gradient-to-r from-brand-red/10 to-transparent'
    : 'border-brand-amber/40 bg-gradient-to-r from-brand-amber/10 to-transparent';
  const alertaHtml = alertas.length ? `
    <div class="card rounded-2xl p-4 mb-3 border ${cardCor}">
      ${inv ? `
      <div class="flex items-center gap-2 mb-1">
        <i data-lucide="arrow-left-right" class="w-4 h-4 text-brand-red"></i>
        <h4 class="font-display font-medium text-brand-red text-sm">${inv} ${inv === 1 ? 'cupom está' : 'cupons estão'} com os campos invertidos na Loja Integrada.</h4>
      </div>
      <div class="flex flex-wrap gap-1 mt-2">${invAlerts.map((a) => gesTag(`${esc(a.codigo)} — total ${a.quantidade}, por cliente ${a.por_cliente}`, C.red)).join('')}</div>
      <p class="text-[12px] text-slate-400 mt-2">Está trocado: o total de usos do cupom é menor que o limite por cliente. Deve ser o contrário — total alto, 1 por cliente, como no RAPHA10. Do jeito que está, o primeiro seguidor que comprar zera o cupom para todos.</p>` : ''}
      ${t ? `
      <div class="flex items-center gap-2 mb-1 ${inv ? 'mt-3' : ''}">
        <i data-lucide="alert-triangle" class="w-4 h-4 text-brand-red"></i>
        <h4 class="font-display font-medium text-brand-red text-sm">${t} ${t === 1 ? 'cupom' : 'cupons'} de influenciador ${t === 1 ? 'vai' : 'vão'} travar em breve.</h4>
      </div>
      <div class="flex flex-wrap gap-1 mt-2">${tetoAlerts.map((a) => gesTag(`${esc(a.codigo)} — ${a.restante === 1 ? 'resta 1 uso' : `restam ${a.restante} usos`}`, C.red)).join('')}</div>` : ''}
      ${v ? `
      <div class="flex items-center gap-2 mb-1 ${(inv || t) ? 'mt-3' : ''}">
        <i data-lucide="calendar-x" class="w-4 h-4 text-brand-amber"></i>
        <h4 class="font-display font-medium text-brand-amber text-sm">${v} ${v === 1 ? 'cupom' : 'cupons'} de influenciador ${v === 1 ? 'está vencido' : 'estão vencidos'}.</h4>
      </div>
      <div class="flex flex-wrap gap-1 mt-2">${vencAlerts.map((a) => gesTag(`${esc(a.codigo)} — vencido em ${dmy(a.validade)}`, C.amber)).join('')}</div>` : ''}
      <p class="text-[12px] text-slate-400 mt-2">Ajuste o limite de uso / a validade no painel da Loja Integrada antes de divulgar.</p>
    </div>` : '';

  // rank de influenciadores — desktop (tabela larga: precisa de wrapper + min-w, senão
  // overflow-x:clip do theme.css corta em silêncio) e mobile (cards).
  const rankRowsDesktop = venderam.map((r, i) => {
    const semUso = r.usos === 0;
    const chips = (r.cupons || []).map(cupChip).join(' ');
    return `<tr class="border-t border-line">
      <td class="py-2 pr-3 text-slate-500 tnum text-right">${i + 1}</td>
      <td class="py-2 pr-4 min-w-0">
        <div class="${semUso ? 'text-slate-500' : 'text-white'}">${esc(r.nome)}${r.instagram ? ` <span class="text-slate-500">@${esc(r.instagram)}</span>` : ''}${r.confirmar ? ' ' + gesTag('a confirmar', C.slate) : ''}${semUso ? ' ' + gesTag('sem uso ainda', C.slate) : ''}</div>
        <div class="flex flex-wrap gap-1 mt-1">${chips}</div>
      </td>
      <td class="py-2 pr-4 text-slate-300 tnum text-right">${nf(r.usos)}</td>
      <td class="py-2 pr-4 w-[140px]">
        <div class="text-[12px] text-slate-300 tnum mb-0.5 whitespace-nowrap">${brl(r.receita)}</div>
        ${rankBarra(r.receita, maxRec)}
      </td>
      <td class="py-2 pr-4 text-slate-300 tnum text-right whitespace-nowrap">${brl(r.ticket)}</td>
      <td class="py-2 text-slate-300 tnum text-right">${nf(r.cancelados)}</td>
    </tr>`;
  }).join('');

  const rankCardsMobile = venderam.map((r, i) => {
    const semUso = r.usos === 0;
    const chips = (r.cupons || []).map(cupChip).join(' ');
    return `<div class="rounded-xl border border-line p-3 mb-2">
      <div class="flex items-start gap-2">
        <span class="text-[11px] text-slate-500 tnum shrink-0">#${i + 1}</span>
        <div class="min-w-0 flex-1">
          <div class="${semUso ? 'text-slate-500' : 'text-white'} break-words">${esc(r.nome)}${r.instagram ? ` <span class="text-slate-500">@${esc(r.instagram)}</span>` : ''}</div>
          <div class="flex flex-wrap gap-1 mt-1">${chips}${r.confirmar ? ' ' + gesTag('a confirmar', C.slate) : ''}${semUso ? ' ' + gesTag('sem uso ainda', C.slate) : ''}</div>
        </div>
      </div>
      <div class="grid grid-cols-2 gap-x-3 gap-y-2 mt-3">
        <div><div class="text-[10px] uppercase tracking-wide text-slate-500">Usos</div><div class="text-slate-300 tnum">${nf(r.usos)}</div></div>
        <div><div class="text-[10px] uppercase tracking-wide text-slate-500">Ticket</div><div class="text-slate-300 tnum">${brl(r.ticket)}</div></div>
        <div><div class="text-[10px] uppercase tracking-wide text-slate-500">Cancelados</div><div class="text-slate-300 tnum">${nf(r.cancelados)}</div></div>
        <div><div class="text-[10px] uppercase tracking-wide text-slate-500">Desconto dado</div><div class="text-slate-300 tnum">${brl(r.desconto)}</div></div>
      </div>
      <div class="mt-2">
        <div class="text-right text-[12px] text-slate-300 tnum mb-0.5">${brl(r.receita)}</div>
        ${rankBarra(r.receita, maxRec)}
      </div>
    </div>`;
  }).join('');

  // ranking geral — colunas próprias (não são as do rank de pessoa). "Cancelados" precisa
  // estar aqui: o endpoint traz cupom com 0 usos que teve cancelamento (HAVING usos > 0 OR
  // cancelados > 0 — proposital, o cancelado é informação de negócio). Sem a coluna, um
  // ALAN15 com 0 usos e R$ 0,00 lê como bug em vez de "atraiu comprador que cancelou".
  const cupomRows = cupons.map((c, i) => `<tr class="border-t border-line">
    <td class="py-2 pr-3 text-slate-500 tnum text-right">${i + 1}</td>
    <td class="py-2 pr-4 text-white">${esc(c.codigo)}</td>
    <td class="py-2 pr-4">${c.is_influencer ? gesTag('influenciador', C.violet) : gesTag('campanha', C.slate)}</td>
    <td class="py-2 pr-4 text-slate-300 tnum text-right">${nf(c.usos)}</td>
    <td class="py-2 pr-4 text-slate-300 tnum whitespace-nowrap">${brl(c.receita)}</td>
    <td class="py-2 pr-4 text-slate-300 tnum whitespace-nowrap">${brl(c.ticket)}</td>
    <td class="py-2 pr-4 text-slate-300 tnum text-right">${nf(c.cancelados)}</td>
    <td class="py-2 text-slate-400 whitespace-nowrap">${dmy(c.ultimo_uso)}</td>
  </tr>`).join('');

  // "Ainda sem venda" — destaque em sequência: primeiro quem tem cupom prestes a travar
  // (alerta:true), depois os demais na ordem em que vieram do payload (filter preserva ordem).
  const semVendaOrdenado = [
    ...semVenda.filter((p) => (p.cupons || []).some((c) => c.alerta)),
    ...semVenda.filter((p) => !(p.cupons || []).some((c) => c.alerta)),
  ];
  const semVendaRows = semVendaOrdenado.map((p) => {
    const temAlerta = (p.cupons || []).some((c) => c.alerta);
    const chips = (p.cupons || []).map(cupChip).join(' ');
    return `<div class="flex flex-wrap items-center gap-2 py-2 border-t border-line ${temAlerta ? 'border-l-2 border-l-brand-red pl-2' : ''}">
      <span class="text-slate-300">${esc(p.nome)}${p.confirmar ? ' ' + gesTag('a confirmar', C.slate) : ''}</span>
      ${chips}
    </div>`;
  }).join('');

  box.innerHTML = `
    ${alertaHtml}
    <div class="card rounded-2xl p-4 mb-3">
      <div class="flex flex-wrap items-center gap-2">
        ${cupPeriodo}
      </div>
      <p class="text-[12px] text-slate-400 mt-2">Cupom não existe nos pedidos importados de planilha (2021 a 04/2026). O ranking cobre 2013–2020 e de 05/04/2026 em diante.</p>
    </div>
    <div class="card rounded-2xl p-4 mb-3">
      <div class="flex items-center gap-2 mb-3 flex-wrap">
        <i data-lucide="star" class="w-4 h-4 text-brand-violet"></i>
        <h4 class="font-display font-semibold text-white text-sm">Rank de influenciadores</h4>
        ${d.catalogo_em ? `<span class="text-[11px] text-slate-500">· catálogo de ${dmy(d.catalogo_em)}</span>` : ''}
      </div>
      ${venderam.length ? `
        <div class="md:hidden">${rankCardsMobile}</div>
        <div class="overflow-x-auto"><table class="hidden md:table w-full text-sm min-w-[900px]">
          <thead><tr class="text-left text-[11px] uppercase tracking-wide text-slate-500">
            <th class="pb-2 pr-3 font-medium text-right">#</th><th class="pb-2 pr-4 font-medium">Influenciador</th>
            <th class="pb-2 pr-4 font-medium text-right">Usos</th><th class="pb-2 pr-4 font-medium">Receita</th>
            <th class="pb-2 pr-4 font-medium text-right">Ticket</th><th class="pb-2 font-medium text-right">Cancelados</th>
          </tr></thead><tbody>${rankRowsDesktop}</tbody></table></div>`
        : '<p class="text-sm text-slate-500 py-2">Nenhum influenciador vendeu nessa janela ainda.</p>'}
    </div>
    ${semVenda.length ? `
    <div class="card rounded-2xl p-4 mb-3">
      <div class="flex items-center gap-2 mb-2 flex-wrap">
        <i data-lucide="user-plus" class="w-4 h-4 text-slate-400"></i>
        <h4 class="font-display font-semibold text-white text-sm">Ainda sem venda</h4>
        <span class="text-[11px] text-slate-500">· ${semVenda.length} influenciador${semVenda.length === 1 ? '' : 'es'}</span>
      </div>
      ${semVendaRows}
    </div>` : ''}
    <div class="card rounded-2xl p-4">
      <div class="flex items-center gap-2 mb-3">
        <i data-lucide="tag" class="w-4 h-4 text-brand-blue"></i>
        <h4 class="font-display font-semibold text-white text-sm">Cupons mais usados</h4>
      </div>
      ${cupons.length ? `<div class="overflow-x-auto"><table class="w-full text-sm min-w-[720px]">
          <thead><tr class="text-left text-[11px] uppercase tracking-wide text-slate-500">
            <th class="pb-2 pr-3 font-medium text-right">#</th><th class="pb-2 pr-4 font-medium">Cupom</th>
            <th class="pb-2 pr-4 font-medium">Tipo</th><th class="pb-2 pr-4 font-medium text-right">Usos</th>
            <th class="pb-2 pr-4 font-medium">Receita</th><th class="pb-2 pr-4 font-medium">Ticket</th>
            <th class="pb-2 pr-4 font-medium text-right">Cancelados</th><th class="pb-2 font-medium">Último uso</th>
          </tr></thead><tbody>${cupomRows}</tbody></table></div>`
        : '<p class="text-sm text-slate-500 py-2">Nenhum cupom usado nessa janela.</p>'}
    </div>`;

  // Trocar de preset refaz o fetch. Ir para 'custom' só mostra os campos —
  // quem dispara é o Aplicar (o componente já garante as duas datas).
  periodoBind(box, { id: 'cup', de: CUP_DE, ate: CUP_ATE, onChange: (v, r) => {
    CUP_JAN = v;
    if (v === 'custom') {
      CUP_DE = r.de || CUP_DE || CUP_DATA?.primeiro_uso || CUP_DATA?.de || null;
      CUP_ATE = r.ate || CUP_ATE || CUP_DATA?.ate || null;
      if (!r.de || !r.ate) { drawCupons(); return; }
      CUP_DE = r.de; CUP_ATE = r.ate;
    }
    fetchCupons();
  } });
  lucide.createIcons();
}

boot();
