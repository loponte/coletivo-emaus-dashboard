/* app-organico.js — página Orgânico (Instagram @coletivo_emaus).
   Depende de app-shared.js (carregado antes). Lê data/dashboard.json. */

const FMT_COLOR = { Reels: C.pink, Carrossel: C.violet, Imagem: C.amber };

const NAV = [
  ['sec-overview', 'Visão geral', 'layout-dashboard'],
  ['sec-growth', 'Crescimento', 'trending-up'],
  ['sec-engagement', 'Engajamento', 'heart-handshake'],
  ['sec-top', 'Top conteúdos', 'trophy'],
  ['sec-low', 'Baixo desempenho', 'trending-down'],
  ['sec-retention', 'Retenção de vídeo', 'video'],
  ['sec-timing', 'Formatos & horários', 'calendar-clock'],
  ['sec-diagnosis', 'Diagnóstico', 'stethoscope'],
  ['sec-recs', 'Recomendações', 'list-checks'],
  /* Plano 158: 'Roteiros' saiu da TELA por decisão do operador (2026-08-03).
     A GERAÇÃO continua: `ai.roteiros` segue no dashboard.json e collect.py tem um
     mecanismo dedicado a não perdê-lo (`_roteiros_author`). E dashboard.json é
     gitignored — apagar a geração destruiria texto autoral sem cópia de segurança.
     Para trazer de volta: descomente a linha abaixo e a <section id="sec-scripts">
     em index.php. Nada precisa ser regerado. */
  // ['sec-scripts', 'Roteiros', 'clapperboard'],
];

let DATA = null;
let WINDOW = '30d';
let ORG_RANGE = null;   // {de,ate} intervalo custom (Plan 015); null = janela 7/14/30/60/90

// ---------- boot ----------
async function boot() {
  buildTopNav('organico');             // menu entre páginas (shared)
  buildNav();                          // nav de seções + período (organico)
  bindShellControls();                 // hambúrguer/drawer/tema (shared)
  applyTheme(currentTheme(), false);   // aplica tema salvo antes de renderizar
  setIdentity({});                     // logo Emaús local (nome/sub vêm do renderStatic)
  window.__rerender = () => { if (DATA) { renderStatic(); setWindow(WINDOW); } };
  try {
    const res = await fetch('api/data.php?f=dashboard', { cache: 'no-store' });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    DATA = await res.json();
  } catch (e) {
    showError('Não consegui carregar data/dashboard.json — rode o collector (uv run collect.py) e sirva a pasta web/. ' + e.message);
    return;
  }
  renderStatic();
  setWindow('30d');
  setupScrollSpy();
  loadIdentity();
  lucide.createIcons();
}

function buildNav() {
  const containers = [['nav', false], ['nav-mobile', true]];
  containers.forEach(([cid, isMobile]) => {
    const nav = $(cid);
    if (!nav) return;
    NAV.forEach(([id, label, ico]) => {
      const a = el('a', 'nav-link flex items-center gap-3 rounded-xl px-3 py-2.5 text-slate-400 hover:text-white hover:bg-ink-700/60 transition-colors cursor-pointer');
      a.href = '#' + id;
      a.dataset.target = id;
      a.innerHTML = `<i data-lucide="${ico}" class="nav-ico w-4 h-4"></i><span>${label}</span>`;
      if (isMobile) a.addEventListener('click', closeDrawer);
      nav.appendChild(a);
    });
  });
  desenhaPeriodo();
}

/* Seletor de período (plano 155): componente único de app-shared.js, no lugar dos
   5 chips + 2 campos soltos que existiam aqui. `modo: 'aproximado'` porque os
   números vêm de janelas pré-computadas no dashboard.json — só a série diária
   pode seguir um intervalo arbitrário. A ressalva de quem segue o quê é desta
   página, via a opção de ressalva do componente (plano 168) — o componente
   em si não desenha mais isso.
   min/max saem do próprio dado (piso/teto da série de 90d): sem eles, pedir uma
   data fora do alcance cai num .filter() seco e a tela mostra zero como medição. */
function desenhaPeriodo() {
  const box = $('periodo'); if (!box) return;
  const r0 = ORG_RANGE || {};
  // DATA pode ainda ser null aqui: buildNav()→desenhaPeriodo() roda antes do fetch
  // no boot(). Guarda evita TypeError; nesse primeiro desenho valor ainda não é
  // 'custom' (ORG_RANGE começa null), então min/max vazios não aparecem na tela.
  const w90 = (DATA && DATA.analysis && DATA.analysis.windows && DATA.analysis.windows['90d']) || {};
  const d90 = w90.daily || [];
  const piso = d90.length ? String(d90[0].date).slice(0, 10) : '';
  const teto = d90.length ? String(d90[d90.length - 1].date).slice(0, 10) : '';
  box.innerHTML = periodoControl({ id: 'per', valor: ORG_RANGE ? 'custom' : WINDOW,
    de: r0.de, ate: r0.ate, modo: 'aproximado', min: piso, max: teto,
    dicaCustom: `No intervalo, os 4 cards do topo e os gráficos diários (alcance/views `
      + `e engajamento por dia) seguem o recorte exato. Engajamento por formato, `
      + `Crescimento, Top conteúdos, Baixo desempenho, Retenção, Formatos & horários `
      + `e a IA continuam na janela de ${WINDOW} — são calculados na coleta, não aqui.` });
  periodoBind(box, { id: 'per', de: r0.de, ate: r0.ate, min: piso, max: teto, onChange: (v, r) => {
    if (v === 'custom') {
      if (!r.de || !r.ate) { ORG_RANGE = { de: r.de, ate: r.ate }; desenhaPeriodo(); return; }
      ORG_RANGE = { de: r.de, ate: r.ate }; applyOrgView(); desenhaPeriodo();
    } else { setWindow(v); desenhaPeriodo(); }
  } });
}

// ---------- static (não-janelado) ----------
function renderStatic() {
  const a = DATA.account || {};
  $('acc-name').textContent = '@' + (a.username || 'coletivo_emaus');
  $('acc-followers').textContent = nf(a.followers) + ' seguidores';
  // logo é o ícone Emaús local (setIdentity no boot) — não usamos mais a URL do IG (expira)
  const upTxt = 'Atualizado em ' + new Date(DATA.generated_at).toLocaleString('pt-BR');
  if ($('updated-at')) $('updated-at').textContent = upTxt;
  if ($('updated-at-m')) $('updated-at-m').textContent = upTxt;

  renderGrowth(WINDOW);
  renderDemographics();
  renderAI();

  const g = DATA.gaps || {};
  $('gaps-note').innerHTML = Object.values(g).map((x) => '• ' + x).join('  ');
}

function renderGrowth(win) {
  const gr = DATA.growth || {};
  const pts = gr.series || [];
  $('growth-since').textContent = pts.length ? `${dmy(pts[0].date)} → hoje · ${pts.length} dias` : '';
  $('growth-note').innerHTML = gr.note
    ? `<i data-lucide="info" class="w-3.5 h-3.5"></i> ${gr.note}`
    : '';

  /* Até o plano 167 este bloco era "não-janelado": rodava uma vez no boot e ficava
     preso em 30 dias enquanto o resto da página seguia o seletor. O operador clicava
     em "7 dias", tudo virava semana, e os seguidores continuavam no mês — número
     certo com o rótulo errado ao lado de outros que mudaram.
     `por` cai para o payload antigo (campos soltos de 30d) quando o dashboard.json
     ainda não foi regerado: código e dado sobem por canais de deploy diferentes. */
  const pj = gr.liquido_por_janela || {};
  const por = pj[win] || { liquido: gr.liquido_30d, taxa_mensal_pct: gr.taxa_mensal_pct, janela: gr.janela_medida };
  /* Como no card de líquido, o RÓTULO tem de dizer a janela que o número realmente é.
     No fallback (dashboard.json antigo) só existe o 30d solto: mostrar esse valor sob
     um rótulo "(7d)" seria número certo com rótulo errado — o defeito que este plano
     existe para tirar da tela. */
  const nbj = gr.novos_brutos_por_janela || {};
  /* Plano 193: `null` significa "a série não alcança essa janela" e tem de virar "—".
     O fallback antigo (?? campo solto de 30 dias) devolvia esse número para 60d e
     90d — que É o defeito que este plano conserta. `??` só cai no fallback em
     null/undefined, então ele reintroduziria o problema inteiro. Sem número emprestado
     de outra janela, o rótulo também não precisa mais recuar para "30d": é sempre `win`. */
  const temBruto = Object.prototype.hasOwnProperty.call(nbj, win) && nbj[win] !== null;
  let bruto = temBruto ? nbj[win] : null;
  let brutoJanela = win;
  /* Plano 241 — o card vivia em "—" no padrão da tela (30d): a Meta só retém ~30 dias de
     `follower_count` diário e a série começa UM DIA depois do corte de 30d, então
     collect.py devolve null de propósito (não inventa número para janela incompleta).
     Em vez de mostrar vazio, cai para a MAIOR janela mais curta que tenha dado e move o
     RÓTULO junto. Isso não reintroduz o defeito do Plano 193: o proibido era mostrar o
     número de uma janela sob o rótulo de outra — aqui número e rótulo andam juntos. */
  if (bruto == null) {
    const ORDEM = ['7d', '14d', '30d', '60d', '90d'];
    for (let i = ORDEM.indexOf(win) - 1; i >= 0; i--) {
      if (nbj[ORDEM[i]] != null) { bruto = nbj[ORDEM[i]]; brutoJanela = ORDEM[i]; break; }
    }
  }

  // KPIs de crescimento (líquido medido, separado do bruto — plano 163)
  const k = $('growth-kpis');
  k.innerHTML = '';
  // O '+' era FIXO nos dois cards — com número negativo a tela escrevia "+-205".
  const sinal = (v) => (v > 0 ? '+' : '') + nf(v);
  const jm = por.janela;
  const cards = [
    ['Seguidores', nf((DATA.account || {}).followers), 'users', C.green],
    // LÍQUIDO: o que a conta realmente ganhou ou perdeu. Pode ser negativo.
    [jm ? `Crescimento (${jm.dias}d medidos)` : 'Crescimento',
     por.liquido != null ? sinal(por.liquido) : 'medindo…',
     'user-plus', (por.liquido ?? 0) >= 0 ? C.green : C.red],
    ['Taxa de crescimento',
     por.taxa_mensal_pct != null ? `${por.taxa_mensal_pct > 0 ? '+' : ''}${por.taxa_mensal_pct}%/mês` : 'medindo…',
     'activity', (por.taxa_mensal_pct ?? 0) >= 0 ? C.violet : C.red],
    // BRUTO: quantos passaram a seguir. NÃO é crescimento — não desconta unfollow.
    [`Novos follows (${brutoJanela})`, bruto != null ? '+' + nf(bruto) : '—',
     'user-check', C.blue],
  ];
  cards.forEach(([t, v, ico, col]) => {
    const c = el('div', 'card rounded-2xl p-4 flex items-center gap-3');
    c.innerHTML = `<div class="grid place-items-center w-10 h-10 rounded-xl shrink-0" style="background:${col}0f">
        <i data-lucide="${ico}" class="w-5 h-5" style="color:${col}"></i></div>
      <div class="min-w-0"><p class="text-xs text-slate-400">${t}</p>
      <p class="font-display text-xl font-bold text-white tnum capitalize">${v}</p></div>`;
    k.appendChild(c);
  });

  // curva cumulativa (linha) + saldo medido e ganho bruto/dia (barras, eixo direito)
  /* Plano 260/261: antes de 19/07 a Meta não tem `follower_count` (30 dias para trás);
     mostramos o saldo medido/dia da nossa própria série, em cinza, para o gráfico não
     nascer vazio à esquerda. Não é o mesmo número (bruto ≠ líquido) — por isso é outro dataset e outra cor. */
  const primeiroBruto = (gr.daily_net || []).reduce(
    (menor, g) => (!menor || g.date < menor ? g.date : menor), null,
  );
  const netByDate = {};
  (gr.daily_net || []).forEach((g) => { netByDate[g.date] = g.gain; });
  mkChart('chart-growth', 'bar', {
    labels: pts.map((p) => dmd(p.date)),
    datasets: [
      {
        type: 'line', label: 'Seguidores', yAxisID: 'y',
        data: pts.map((p) => p.followers),
        borderColor: C.green, backgroundColor: 'rgba(16,185,129,0.12)',
        fill: true, tension: 0.35, pointRadius: 0, borderWidth: 2, order: 1,
      },
      {
        type: 'bar', label: 'Saldo medido/dia (antes da API)', yAxisID: 'y1', order: 2,
        borderRadius: 3, backgroundColor: barFill('rgba(148,163,184,0.45)'),
        data: pts.map((p, i) => (i > 0 && (!primeiroBruto || p.date < primeiroBruto))
          ? p.followers - pts[i - 1].followers : null),
      },
      {
        type: 'bar', label: 'Novos follows/dia (bruto)', yAxisID: 'y1',
        data: pts.map((p) => netByDate[p.date] ?? null),
        backgroundColor: barFill('rgba(59,130,246,0.45)'), borderRadius: 3, order: 2,
      },
    ],
  }, {
    plugins: { legend: { display: true, labels: legendLabels() } },
    scales: {
      x: axisXcat(),
      y: { ...axisY(), beginAtZero: false, position: 'left' },
      y1: { ...axisY(), position: 'right', grid: { display: false }, title: { display: false } },
    },
  });
}

function renderDemographics() {
  const d = DATA.demographics || {};
  // idade (barra horizontal)
  if (d.age) {
    const keys = Object.keys(d.age);
    mkChart('chart-age', 'bar', {
      labels: keys,
      datasets: [{ data: keys.map((k) => d.age[k]), backgroundColor: barFill(C.blue), borderRadius: 6 }],
    }, { indexAxis: 'y', scales: { x: axisX(), y: axisYcat() } });
  } else gap('chart-age');

  // gênero (donut)
  if (d.gender) {
    const map = { F: 'Feminino', M: 'Masculino', U: 'Não informado' };
    const keys = Object.keys(d.gender);
    mkChart('chart-gender', 'doughnut', {
      labels: keys.map((k) => map[k] || k),
      datasets: [{ data: keys.map((k) => d.gender[k]), backgroundColor: [C.pink, C.blue, C.slate], borderWidth: 0 }],
    }, { cutout: '62%', plugins: { legend: { display: true, position: 'bottom', labels: legendLabels() } }, scales: {} });
  } else gap('chart-gender');

  // cidades (top 6)
  if (d.city) {
    const top = Object.entries(d.city).sort((a, b) => b[1] - a[1]).slice(0, 6);
    mkChart('chart-city', 'bar', {
      labels: top.map(([k]) => k.split(',')[0]),
      datasets: [{ data: top.map(([, v]) => v), backgroundColor: barFill(C.violet), borderRadius: 6 }],
    }, { indexAxis: 'y', scales: { x: axisX(), y: axisYcat() } });
  } else gap('chart-city');
}

function gap(canvasId) {
  const cv = $(canvasId);
  if (cv) cv.parentElement.innerHTML = '<div class="h-full grid place-items-center text-sm text-slate-500">Dado não disponível na API</div>';
}

// ---------- AI (seções 7-9, baseadas em 30d) ----------
function renderAI() {
  const ai = DATA.ai;
  $('ai-badge').textContent = ai ? aiLabel(ai._source) : 'IA · fallback';
  if (!ai) { ['diag-working', 'diag-blocking'].forEach((id) => $(id).innerHTML = '<li>Seção de IA indisponível.</li>'); return; }

  // Diagnóstico + recomendações são por janela (Plan 004) — ver renderDiagRecs(win),
  // chamado por setWindow. Aqui ficam só roteiros e retenção (baseados em 30d).

  const alvoRoteiros = $('scripts');
  if (alvoRoteiros) alvoRoteiros.innerHTML = '';
  const sec = (label, color, html) => html ? `<div><p class="text-[11px] font-semibold uppercase tracking-wide mb-1.5" style="color:${color}">${label}</p>${html}</div>` : '';
  const beats = (arr, tag, cls) => `<${tag} class="${cls}">${(arr || []).map((s) => `<li>${esc(s)}</li>`).join('')}</${tag}>`;
  const chip = (t) => t ? `<span class="text-[11px] px-2 py-0.5 rounded-full bg-slate-500/12 text-slate-300 border border-slate-500/20">${esc(t)}</span>` : '';
  (alvoRoteiros ? (ai.roteiros || []) : []).forEach((r, i) => {
    const c = el('div', 'card rounded-2xl p-5 sm:p-6 space-y-4');
    c.innerHTML = `
      <div class="flex flex-wrap items-center gap-2">
        <span class="text-[11px] px-2 py-0.5 rounded-full bg-brand-cyan/15 text-brand-cyan font-semibold">Roteiro ${i + 1}</span>
        <span class="text-[11px] text-slate-500">${esc(r.baseado_em || '')}</span>
      </div>
      <h3 class="font-display font-bold text-white text-xl">${esc(r.titulo || '')}</h3>
      ${r.por_que_esse_padrao ? `<p class="text-sm text-slate-400 italic">${esc(r.por_que_esse_padrao)}</p>` : ''}
      <div class="flex flex-wrap gap-2">${chip(r.tema)}${chip(r.objetivo)}${chip(r.duracao)}</div>
      <div class="grid sm:grid-cols-2 gap-4">
        ${sec('Gancho', C.amber, `<p class="text-sm text-slate-200">${esc(r.gancho || '')}</p>`)}
        ${sec('Setup', C.cyan, `<p class="text-sm text-slate-200">${esc(r.setup || '')}</p>`)}
      </div>
      ${sec('Desenvolvimento', C.blue, beats(r.desenvolvimento, 'ol', 'text-sm text-slate-300 space-y-1.5 list-decimal list-inside marker:text-slate-500'))}
      ${sec('Virada · mensagem', C.violet, `<p class="text-sm text-slate-200">${esc(r.virada || '')}</p>`)}
      ${sec('CTA', C.green, `<p class="text-sm text-slate-200 font-medium">${esc(r.cta || '')}</p>`)}
      ${r.cena_a_cena && r.cena_a_cena.length ? sec('Cena a cena', C.pink, beats(r.cena_a_cena, 'ul', 'text-xs text-slate-400 space-y-1 list-disc list-inside marker:text-slate-600')) : ''}
      ${r.legenda ? `<div class="rounded-xl bg-slate-500/10 border border-slate-500/20 p-3">
        <p class="text-[11px] font-semibold uppercase tracking-wide text-slate-400 mb-1">Legenda IG</p>
        <p class="text-sm text-slate-200">${esc(r.legenda)}</p></div>` : ''}`;
    alvoRoteiros.appendChild(c);
  });

  // --- RETENÇÃO DE VÍDEO (seção 6, parte de IA — 30d) ---
  const rv = ai.retencao_video || {};
  if ($('ret-ai-badge')) $('ret-ai-badge').textContent = aiLabel(ai._source) + ' · 30d';
  if ($('ret-why')) $('ret-why').innerHTML = (rv.por_que_pulam || []).map(li).join('') || '<li class="text-slate-500">—</li>';
  if ($('ret-tips')) $('ret-tips').innerHTML = (rv.como_prender || []).map(li).join('') || '<li class="text-slate-500">—</li>';
  if ($('ret-winner')) $('ret-winner').textContent = rv.padrao_vencedor || '—';
}

// Diagnóstico + recomendações da janela selecionada (Plan 004). Lê DATA.ai.por_janela[win]
// com fallback ao formato antigo (DATA.ai.diagnostico/recomendacoes).
function renderDiagRecs(win) {
  const ai = DATA.ai || {};
  const block = (ai.por_janela && ai.por_janela[win]) ? ai.por_janela[win] : ai;
  const diag = block.diagnostico || {};
  // Sem texto para a janela, dizer isso — em branco o painel parece quebrado, e foi assim
  // que 14d/60d passaram semanas sem diagnóstico sem ninguém abrir um chamado.
  const vazio = '<li class="text-slate-500">Sem diagnóstico para esta janela na última coleta.</li>';
  if ($('diag-working')) $('diag-working').innerHTML = (diag.funcionando || []).map(li).join('') || vazio;
  if ($('diag-blocking')) $('diag-blocking').innerHTML = (diag.travando || []).map(li).join('') || vazio;
  if ($('diag-gap')) $('diag-gap').textContent = diag.maior_gap || '—';
  const impColor = { alto: C.red, 'médio': C.amber, baixo: C.slate };
  const wrap = $('recs'); if (!wrap) return;
  wrap.innerHTML = '';
  (block.recomendacoes || []).forEach((r, i) => {
    const c = el('div', 'card rounded-2xl p-4 flex gap-4 items-start');
    const col = impColor[r.impacto] || C.slate;
    c.innerHTML = `
      <div class="grid place-items-center w-8 h-8 rounded-lg shrink-0 font-display font-bold on-accent" style="background:${C.blue}">${i + 1}</div>
      <div class="min-w-0 flex-1">
        <div class="flex items-center gap-2 flex-wrap">
          <p class="font-semibold text-white">${esc(r.acao)}</p>
          <span class="text-[11px] px-2 py-0.5 rounded-full" style="background:${col}0f;color:${col}">impacto ${esc(r.impacto)}</span>
        </div>
        <p class="text-sm text-slate-400 mt-1">${esc(r.justificativa)}</p>
      </div>`;
    wrap.appendChild(c);
  });
  lucide.createIcons();
}

// ---------- janelado (muda com 7/14/30/60/90d) ----------
// Agrega os KPIs de série a partir da série diária da janela de 90d, num intervalo [de,ate].
function dailyInRange(de, ate) {
  const d90 = ((DATA.analysis.windows['90d'] || {}).daily) || [];
  return d90.filter((r) => { const x = String(r.date).slice(0, 10); return x >= de && x <= ate; });
}
function overviewFromDaily(daily) {
  const sum = (k) => daily.reduce((s, d) => s + (Number(d[k]) || 0), 0);
  const reach = sum('reach'), eng = sum('engagement');
  return { posts: sum('posts'), reach, views: sum('views'), engagement: eng,
           eng_rate: reach ? Math.round(eng / reach * 1000) / 10 : 0, delta: {} };  // sem base anterior no intervalo
}

function setWindow(w) {
  WINDOW = w;
  ORG_RANGE = null;            // clicar num preset cancela o intervalo
  applyOrgView();
}

// Render unificado: usa a janela 7/14/30/60/90 ou, se ORG_RANGE, recompõe os KPIs de série/gráficos
// diários pelo intervalo. Rankings (top/low), retenção, timing, IA e o bloco de crescimento
// (plano 167) seguem SEMPRE na janela.
function applyOrgView() {
  renderDiagRecs(WINDOW);
  const custom = !!(ORG_RANGE && ORG_RANGE.de && ORG_RANGE.ate);
  let win = DATA.analysis.windows[WINDOW];
  const note = $('org-range-note');
  if (custom) {
    const daily = dailyInRange(ORG_RANGE.de, ORG_RANGE.ate);
    win = { ...win, overview: overviewFromDaily(daily), daily };   // série pelo intervalo; resto pela janela
    if (note) note.textContent = `intervalo ${dmy(ORG_RANGE.de)} a ${dmy(ORG_RANGE.ate)} · ${daily.length} dia(s) · rankings/retenção/IA seguem na janela ${WINDOW}`;
  } else if (note) { note.textContent = ''; }
  renderGrowth(WINDOW);
  renderKPIs(win);
  renderOverviewChart(win);
  renderEngagement(win);
  renderTop(win);
  renderLow(win);
  renderRetention(win);
  renderTiming(win);
  lucide.createIcons();
}

function renderKPIs(win) {
  const o = win.overview, d = o.delta || {};
  const cards = [
    ['Publicações', nf(o.posts), d.posts, 'image', C.blue],
    ['Alcance somado', compact(o.reach), d.reach, 'eye', C.violet],
    ['Views (impressões)', compact(o.views), d.views, 'play', C.amber],
    ['Taxa de engajamento', o.eng_rate + '%', d.eng_rate, 'heart', C.pink],
  ];
  const wrap = $('kpi-cards');
  wrap.innerHTML = '';
  cards.forEach(([t, v, dl, ico, col]) => {
    const c = el('div', 'card rounded-2xl p-5');
    c.innerHTML = `
      <div class="flex items-center justify-between">
        <p class="text-sm text-slate-400">${t}</p>
        <div class="grid place-items-center w-9 h-9 rounded-xl" style="background:${col}0f"><i data-lucide="${ico}" class="w-4.5 h-4.5" style="color:${col}"></i></div>
      </div>
      <p class="font-display text-3xl font-bold text-white tnum mt-3">${v}</p>
      <div class="mt-2">${deltaBadge(dl)} <span class="text-xs text-slate-500">vs. período anterior</span></div>`;
    wrap.appendChild(c);
  });
}

function renderOverviewChart(win) {
  const daily = win.daily || [];
  mkChart('chart-overview', 'bar', {
    labels: daily.map((d) => dmd(d.date)),
    datasets: [
      { type: 'bar', label: 'Alcance', data: daily.map((d) => d.reach), backgroundColor: barFill('rgba(139,92,246,0.55)'), borderRadius: 5, order: 2 },
      { type: 'line', label: 'Views', data: daily.map((d) => d.views), borderColor: C.amber, backgroundColor: 'transparent', tension: 0.35, pointRadius: 0, borderWidth: 2, order: 1 },
    ],
  }, { plugins: { legend: { display: true, labels: legendLabels() } }, scales: { x: axisXcat(), y: axisY() } });
}

function renderEngagement(win) {
  const bf = win.by_format || {};
  const keys = Object.keys(bf);
  mkChart('chart-fmt-eng', 'bar', {
    labels: keys,
    datasets: [{ data: keys.map((k) => bf[k].eng_rate), backgroundColor: barFillArr(keys.map((k) => FMT_COLOR[k] || C.blue)), borderRadius: 8 }],
  }, { plugins: { tooltip: pctTip('% engajamento') }, scales: { x: axisXcat(), y: { ...axisY(), ticks: { ...axisY().ticks, callback: (v) => v + '%' } } } });

  const daily = win.daily || [];
  const avg = win.overview.eng_rate;
  $('eng-bench').textContent = 'média da conta no período: ' + avg + '%';
  mkChart('chart-eng-trend', 'bar', {
    labels: daily.map((d) => dmd(d.date)),
    datasets: [
      { type: 'bar', label: 'Interações', yAxisID: 'y', data: daily.map((d) => d.engagement), backgroundColor: barFill('rgba(236,72,153,0.45)'), borderRadius: 4, order: 3 },
      { type: 'line', label: 'Taxa eng. (%)', yAxisID: 'y1', data: daily.map((d) => d.eng_rate), borderColor: C.cyan, backgroundColor: 'transparent', tension: 0.35, pointRadius: 0, borderWidth: 2, order: 1 },
      { type: 'line', label: 'Média', yAxisID: 'y1', data: daily.map(() => avg), borderColor: C.slate, borderDash: [5, 5], pointRadius: 0, borderWidth: 1.5, order: 2 },
    ],
  }, { plugins: { legend: { display: true, labels: legendLabels() } }, scales: {
      x: axisXcat(),
      y: { ...axisY(), position: 'left' },
      y1: { ...axisY(), position: 'right', grid: { display: false }, ticks: { ...axisY().ticks, callback: (v) => v + '%' } },
    } });
}

function postCard(p, metric) {
  const main = metric === 'reach'
    ? `${nf(p.reach)} <span class="text-xs text-slate-400 font-normal">alcance</span>`
    : `${nf(p.engagement)} <span class="text-xs text-slate-400 font-normal">interações</span>`;
  const thumb = p.thumbnail
    ? `<img src="${esc(p.thumbnail)}" alt="Miniatura do post de ${esc(p.date_label)}" class="w-16 h-16 rounded-lg object-cover bg-ink-500 shrink-0" onerror="this.style.opacity=0.2;this.onerror=null">`
    : `<div class="w-16 h-16 rounded-lg bg-ink-500 grid place-items-center shrink-0"><i data-lucide="image-off" class="w-5 h-5 text-slate-500"></i></div>`;
  const a = el('a', 'card rounded-xl p-3 flex gap-3 items-center hover:border-brand-blue/40 transition-colors cursor-pointer');
  if (p.permalink) { a.href = p.permalink; a.target = '_blank'; a.rel = 'noopener'; }
  a.innerHTML = `${thumb}
    <div class="min-w-0 flex-1">
      <div class="flex items-center gap-2">
        <span class="text-[10px] px-1.5 py-0.5 rounded" style="background:${(FMT_COLOR[p.format] || C.blue)}0f;color:${FMT_COLOR[p.format] || C.blue}">${p.format}</span>
        <span class="text-xs text-slate-500">${p.date_label}</span>
      </div>
      <p class="font-display font-bold text-white tnum mt-1">${main}</p>
      <p class="text-xs text-slate-500 truncate mt-0.5" title="${esc(p.hypothesis || '')}">${esc(p.hypothesis || '')}</p>
    </div>`;
  return a;
}

function renderTop(win) {
  const r = $('top-reach'); r.innerHTML = '';
  (win.top_reach || []).forEach((p) => r.appendChild(postCard(p, 'reach')));
  const e = $('top-eng'); e.innerHTML = '';
  (win.top_engagement || []).forEach((p) => e.appendChild(postCard(p, 'eng')));
}

function renderLow(win) {
  const lp = win.low_performers || {};
  $('low-patterns').innerHTML = (lp.patterns || ['Nenhum padrão claro de baixo desempenho no período.'])
    .map((t) => `<li class="flex gap-2"><i data-lucide="dot" class="w-4 h-4 text-brand-red shrink-0"></i><span>${t}</span></li>`).join('');
  const wrap = $('low-items'); wrap.innerHTML = '';
  (lp.items || []).forEach((p) => wrap.appendChild(postCard(p, 'reach')));
  if (!(lp.items || []).length) wrap.innerHTML = '<p class="text-sm text-slate-500">Sem posts abaixo de 60% da média no período.</p>';
}

// ---------- retenção de vídeo (seção 6) ----------
function retentionCard(p, medianPct, medianWatch, scaleMaxWatch) {
  const hasPct = p.pct_watched != null;
  const val = hasPct ? p.pct_watched : p.watch_s;
  const med = hasPct ? medianPct : medianWatch;
  const col = (med != null && val < med) ? C.red : (med != null && val < med * 1.5) ? C.amber : C.green;
  const barPct = hasPct
    ? Math.max(3, Math.min(100, Math.round(p.pct_watched)))
    : Math.max(4, Math.min(100, Math.round((p.watch_s / (scaleMaxWatch || 1)) * 100)));
  const fmtCol = FMT_COLOR[p.format] || C.blue;
  const thumb = p.thumbnail
    ? `<img src="${esc(p.thumbnail)}" alt="Reel de ${esc(p.date_label || '')}" class="w-14 h-14 rounded-lg object-cover bg-ink-500 shrink-0" onerror="this.style.opacity=0.2;this.onerror=null">`
    : `<div class="w-14 h-14 rounded-lg bg-ink-500 grid place-items-center shrink-0"><i data-lucide="image-off" class="w-5 h-5 text-slate-500"></i></div>`;
  const metricLabel = hasPct ? 'assistido em média' : 'pararam em média no seg.';
  const metricVal = hasPct ? p.pct_watched + '%' : p.watch_s + 's';
  const sub = hasPct
    ? `${p.watch_s}s de ${p.duration_s}s · mediana da conta ${medianPct != null ? medianPct + '%' : '—'}`
    : `mediana da conta ${medianWatch != null ? medianWatch + 's' : '—'}`;
  const a = el('a', 'card rounded-xl p-3 space-y-2 block hover:border-brand-blue/40 transition-colors cursor-pointer');
  if (p.permalink) { a.href = p.permalink; a.target = '_blank'; a.rel = 'noopener'; }
  a.innerHTML = `
    <div class="flex gap-3 items-center">
      ${thumb}
      <div class="min-w-0 flex-1">
        <div class="flex items-center gap-2">
          <span class="text-[10px] px-1.5 py-0.5 rounded" style="background:${fmtCol}0f;color:${fmtCol}">${p.format}</span>
          <span class="text-xs text-slate-500">${p.date_label || ''}</span>
        </div>
        <p class="text-xs text-slate-400 mt-1">${compact(p.views)} views · ${nf(p.engagement)} interações</p>
      </div>
    </div>
    <div>
      <div class="flex items-center justify-between text-xs mb-1">
        <span class="text-slate-400">${metricLabel}</span>
        <span class="font-display font-bold tnum" style="color:${col}">${metricVal}</span>
      </div>
      <div class="h-2 rounded-full bg-ink-600 overflow-hidden"><div class="h-full rounded-full" style="width:${barPct}%;background:${col}"></div></div>
      <p class="text-[11px] text-slate-500 mt-1">${sub}</p>
    </div>`;
  return a;
}

function renderRetention(win) {
  const vr = win.video_retention || {};
  const items = vr.weakest || [];
  const wrap = $('ret-items');
  if (!wrap) return;
  wrap.innerHTML = '';
  if (!items.length) {
    wrap.innerHTML = '<p class="text-sm text-slate-500 col-span-full">Sem Reels com tempo médio de exibição no período.</p>';
    return;
  }
  const medianPct = vr.median_pct;
  const medianWatch = vr.median_watch_s;
  const scaleMaxWatch = Math.max(
    medianWatch || 0,
    ...items.map((p) => p.watch_s || 0),
    ...((vr.best || []).map((p) => p.watch_s || 0)),
  ) || 1;
  items.forEach((p) => wrap.appendChild(retentionCard(p, medianPct, medianWatch, scaleMaxWatch)));
}

function renderTiming(win) {
  const bf = win.by_format || {};
  const keys = Object.keys(bf);
  mkChart('chart-fmt-reach', 'bar', {
    labels: keys,
    datasets: [{ data: keys.map((k) => bf[k].avg_reach), backgroundColor: barFillArr(keys.map((k) => FMT_COLOR[k] || C.blue)), borderRadius: 8 }],
  }, { plugins: { tooltip: pctTip('alcance médio', true) }, scales: { x: axisXcat(), y: axisY() } });

  const bt = win.best_time;
  $('best-time').textContent = bt ? `melhor: ${bt.weekday_label} ${bt.hour}h (${nf(bt.avg_reach)} alcance médio)` : '';
  renderHeatmap(win.heatmap || []);
}

function renderHeatmap(cells) {
  const days = ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom'];
  const hours = [...new Set(cells.map((c) => c.hour))].sort((a, b) => a - b);
  const max = Math.max(1, ...cells.map((c) => c.avg_reach));
  const byKey = {};
  cells.forEach((c) => { byKey[c.weekday + '_' + c.hour] = c; });

  const wrap = $('heatmap');
  if (!cells.length) { wrap.innerHTML = '<p class="text-sm text-slate-500">Sem dados suficientes no período.</p>'; return; }
  const table = el('div', 'inline-grid gap-1 text-xs');
  table.style.gridTemplateColumns = `auto repeat(${hours.length}, 26px)`;

  table.appendChild(el('div'));
  hours.forEach((h) => table.appendChild(el('div', 'text-center text-slate-500', h + 'h')));

  days.forEach((d, wd) => {
    table.appendChild(el('div', 'text-slate-400 pr-2 flex items-center', d));
    hours.forEach((h) => {
      const c = byKey[wd + '_' + h];
      const cell = el('div', 'heat-cell w-[26px] h-[26px] rounded');
      if (c) {
        const a = 0.12 + 0.88 * (c.avg_reach / max);
        cell.style.background = `rgba(34,211,238,${a.toFixed(2)})`;
        cell.title = `${d} ${h}h · ${nf(c.avg_reach)} alcance médio · ${c.posts} post(s)`;
      } else {
        cell.style.background = 'rgba(255,255,255,0.03)';
      }
      table.appendChild(cell);
    });
  });
  wrap.innerHTML = '';
  wrap.appendChild(table);
}

// ---------- scrollspy (só nav de seções, não o menu entre páginas) ----------
function setupScrollSpy() {
  const sectionLinks = document.querySelectorAll('#nav .nav-link, #nav-mobile .nav-link');
  const obs = new IntersectionObserver((entries) => {
    entries.forEach((e) => {
      if (e.isIntersecting) {
        sectionLinks.forEach((l) => l.classList.remove('active'));
        document.querySelectorAll('#nav .nav-link[data-target="' + e.target.id + '"], #nav-mobile .nav-link[data-target="' + e.target.id + '"]')
          .forEach((l) => l.classList.add('active'));
      }
    });
  }, { rootMargin: '-20% 0px -70% 0px' });
  NAV.forEach(([id]) => { const s = $(id); if (s) obs.observe(s); });
}

boot();
