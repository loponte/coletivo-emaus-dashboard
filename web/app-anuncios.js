/* app-anuncios.js — página Anúncios (Meta Ads).
   Depende de app-shared.js. Lê data/ads.json.
   8 seções (espelhando o Orgânico): (1) visão geral · (2) performance por campanha ·
   (3) criativos · (4) retenção de vídeo · (5) público-alvo · (6) orgânico→anúncio ·
   (7) diagnóstico · (8) recomendações.
   A 9ª ("Criar anúncio") saiu no plano 158 junto com api/ads_publish.php. */

const ADS_NAV = [
  ['sec-ads-overview', 'Visão geral', 'layout-dashboard'],
  ['sec-ads-perf', 'Performance', 'bar-chart-3'],
  ['sec-ads-creatives', 'Criativos', 'images'],
  ['sec-ads-video', 'Retenção de vídeo', 'clapperboard'],
  ['sec-ads-audience', 'Público-alvo', 'users'],
  ['sec-ads-bridge', 'Orgânico → Anúncio', 'git-compare-arrows'],
  ['sec-ads-diagnosis', 'Diagnóstico', 'stethoscope'],
  ['sec-ads-recs', 'Recomendações', 'list-checks'],
];

const ADS_IMP = { alto: C.red, 'médio': C.amber, baixo: C.slate };
const ADS_FMT_COLOR = { Reels: C.pink, Carrossel: C.violet, Imagem: C.amber };
let ADS = null;
let ADS_WINDOW = '30d';   // Plan 005: janela selecionada no calendário
let ADSW = null;          // janela ativa (ADS.windows[ADS_WINDOW]) com fallback a ADS
let ADS_RANGE = null;     // {de,ate} intervalo custom (Plan 015); afeta só Investimento/CTR/trend

// Links pro Meta Ads Manager (abrem o item selecionado em nova aba). Plan 006.
const META_ACCT = () => (ADS && ADS.account && ADS.account.ad_account_id) || '';
const adUrl = (id) => META_ACCT() && id
  ? `https://business.facebook.com/adsmanager/manage/ads?act=${META_ACCT()}&selected_ad_ids=${id}` : null;
const campUrl = (id) => META_ACCT() && id
  ? `https://business.facebook.com/adsmanager/manage/campaigns?act=${META_ACCT()}&selected_campaign_ids=${id}` : null;

async function boot() {
  buildTopNav('anuncios');
  bindShellControls();
  applyTheme(currentTheme(), false);
  window.__rerender = () => { if (ADS && ADS.status === 'ok') render(); };
  loadIdentity();
  try {
    const res = await fetch('api/data.php?f=ads', { cache: 'no-store' });
    if (res.ok) ADS = await res.json();
  } catch (_) { /* sem arquivo ainda */ }

  if (!ADS || ADS.status !== 'ok') {
    renderAwaiting();
  } else {
    buildSectionNav(ADS_NAV);
    scaffold();
    ADS_WINDOW = ADS.default_window || '30d';
    bindAdsPeriods();
    render();
    setupSpy();
  }
  lucide.createIcons();
}

function renderAwaiting() {
  const reason = ADS && ADS.reason ? ADS.reason : null;
  $('content').innerHTML = awaitingCard({
    icon: 'megaphone',
    title: 'Anúncios — aguardando a conta de anúncios do Emaús',
    message: 'Para ver gasto, ROAS, CTR, público-alvo, criativos e gerar sugestões de anúncio com IA, '
      + 'preciso de acesso à <b>conta de anúncios do @coletivo_emaus</b> (Ad Account <code>act_…</code>). '
      + 'As contas hoje conectadas não têm campanhas. O token do Instagram orgânico não serve aqui.',
    hint: reason ? ('Detalhe técnico: ' + reason)
      : 'Assim que a conta certa for conectada (ou um System User token ads_read for cadastrado), esta página passa a atualizar sozinha todo dia.',
  });
  if ($('updated-at')) $('updated-at').textContent = 'Aguardando conta de anúncios';
}

// ---------- scaffolding das 9 seções ----------
function scaffold() {
  // O período sai do scaffold (roda uma vez) e vira um span que render() atualiza a cada
  // troca de janela. Antes lia ADS.period da RAIZ — que é o corpo da janela default — então
  // selecionar 7d mostrava "últimos 30 dias (24/06 – 23/07)" por cima de KPIs de 7 dias.
  $('content').innerHTML = `
    <section id="sec-ads-overview" class="scroll-mt-24 space-y-4">
      <div class="flex items-center gap-2"><i data-lucide="layout-dashboard" class="w-5 h-5 text-brand-blue"></i>
        <h2 class="font-display text-lg font-semibold text-white">1 · Visão geral<span id="ads-period"></span></h2></div>
      <p id="ads-range-note" class="text-[12px] text-brand-amber"></p>
      <div class="grid grid-cols-2 xl:grid-cols-4 gap-4" id="ads-kpis"></div>
      <div class="card rounded-2xl p-5">
        <div class="flex items-center justify-between mb-4">
          <h3 class="font-medium text-white">Evolução de gasto e CTR</h3>
          <span class="text-xs text-slate-400">por dia no período</span></div>
        <div class="h-64"><canvas id="chart-ads-trend"></canvas></div>
      </div>
    </section>

    <section id="sec-ads-perf" class="scroll-mt-24 space-y-4">
      <div class="flex items-center gap-2"><i data-lucide="bar-chart-3" class="w-5 h-5 text-brand-violet"></i>
        <h2 class="font-display text-lg font-semibold text-white">2 · Performance por campanha</h2></div>
      <div class="card rounded-2xl p-5 overflow-x-auto"><div id="ads-campaigns"></div></div>
    </section>

    <section id="sec-ads-creatives" class="scroll-mt-24 space-y-4">
      <div class="flex items-center gap-2"><i data-lucide="images" class="w-5 h-5 text-brand-pink"></i>
        <h2 class="font-display text-lg font-semibold text-white">3 · Criativos — o que escalar e o que pausar</h2></div>
      <h3 class="text-sm font-medium text-brand-green flex items-center gap-2"><i data-lucide="trophy" class="w-4 h-4"></i> Top criativos (por ROAS)</h3>
      <div class="grid grid-cols-2 lg:grid-cols-3 gap-4" id="ads-creatives-top"></div>
      <h3 class="text-sm font-medium text-brand-red flex items-center gap-2 pt-2"><i data-lucide="flame" class="w-4 h-4"></i> Saturados — candidatos a pausar/renovar</h3>
      <div class="grid grid-cols-2 lg:grid-cols-3 gap-4" id="ads-creatives-sat"></div>
    </section>

    <section id="sec-ads-video" class="scroll-mt-24 space-y-4">
      <div class="flex items-center gap-2"><i data-lucide="clapperboard" class="w-5 h-5 text-brand-cyan"></i>
        <h2 class="font-display text-lg font-semibold text-white">4 · Retenção de vídeo</h2></div>
      <div class="grid grid-cols-2 xl:grid-cols-4 gap-4" id="ads-video-kpis"></div>
      <div class="grid lg:grid-cols-2 gap-4" id="ads-video-list"></div>
    </section>

    <section id="sec-ads-audience" class="scroll-mt-24 space-y-4">
      <div class="flex items-center gap-2"><i data-lucide="users" class="w-5 h-5 text-brand-cyan"></i>
        <h2 class="font-display text-lg font-semibold text-white">5 · Público-alvo</h2></div>
      <div class="grid lg:grid-cols-3 gap-4">
        <div class="card rounded-2xl p-5"><h3 class="font-medium text-white mb-4">Faixa etária</h3><div class="h-56"><canvas id="chart-ads-age"></canvas></div></div>
        <div class="card rounded-2xl p-5"><h3 class="font-medium text-white mb-4">Gênero</h3><div class="h-56"><canvas id="chart-ads-gender"></canvas></div></div>
        <div class="card rounded-2xl p-5"><h3 class="font-medium text-white mb-4">Posicionamento</h3><div class="h-56"><canvas id="chart-ads-placement"></canvas></div></div>
      </div>
    </section>

    <section id="sec-ads-bridge" class="scroll-mt-24 space-y-4">
      <div class="flex items-center gap-2"><i data-lucide="git-compare-arrows" class="w-5 h-5 text-brand-amber"></i>
        <h2 class="font-display text-lg font-semibold text-white">6 · Orgânico → Anúncio</h2></div>
      <p class="text-sm text-slate-400 max-w-3xl">Conteúdos que já bombaram no feed e <b>merecem virar anúncio</b> — ranqueados por propagação (compart.), intenção (salvos), engajamento e retenção. O melhor criativo pago muitas vezes já existe no orgânico.</p>
      <div class="grid lg:grid-cols-2 gap-3" id="ads-bridge"></div>
    </section>

    <section id="sec-ads-diagnosis" class="scroll-mt-24 space-y-4">
      <div class="flex items-center gap-2"><i data-lucide="stethoscope" class="w-5 h-5 text-brand-blue"></i>
        <h2 class="font-display text-lg font-semibold text-white">7 · Diagnóstico</h2>
        <span class="ml-2 text-[11px] px-2 py-0.5 rounded-full bg-ink-600 text-slate-400" id="ads-ai-badge">IA</span></div>
      <div class="grid lg:grid-cols-2 gap-4">
        <div class="card rounded-2xl p-5 border-brand-green/20"><h3 class="font-medium text-brand-green mb-3 flex items-center gap-2"><i data-lucide="circle-check" class="w-4 h-4"></i> Funcionando</h3><ul class="space-y-2 text-sm text-slate-300" id="ads-diag-ok"></ul></div>
        <div class="card rounded-2xl p-5 border-brand-red/20"><h3 class="font-medium text-brand-red mb-3 flex items-center gap-2"><i data-lucide="circle-alert" class="w-4 h-4"></i> Travando / desperdício</h3><ul class="space-y-2 text-sm text-slate-300" id="ads-diag-bad"></ul></div>
      </div>
      <div class="card rounded-2xl p-5 bg-gradient-to-r from-brand-blue/10 to-transparent border-brand-blue/20">
        <h3 class="text-sm font-semibold text-brand-blue mb-1">Maior gap / oportunidade agora</h3>
        <p class="text-slate-200" id="ads-diag-gap"></p></div>
    </section>

    <section id="sec-ads-recs" class="scroll-mt-24 space-y-4">
      <div class="flex items-center gap-2"><i data-lucide="list-checks" class="w-5 h-5 text-brand-green"></i>
        <h2 class="font-display text-lg font-semibold text-white">8 · Recomendações — gastar menos, converter mais</h2></div>
      <div class="space-y-3" id="ads-recs"></div>
    </section>
`;
}

/* Seletor de período (plano 155): componente único de app-shared.js, no lugar
   dos 5 chips + 2 campos soltos. `modo: 'aproximado'` porque só Investimento,
   CTR e o gráfico seguem um intervalo arbitrário — o resto vem de janela
   pré-computada pela Meta. A ressalva é desta página, via a opção de ressalva
   do componente (plano 168). min/max saem do piso/teto da série de 90d — sem
   eles, uma data fora do alcance cai num .filter() seco e mostra R$ 0,00 como
   se fosse medição. */
function bindAdsPeriods() {
  const box = $('periodo'); if (!box) return;
  const r0 = ADS_RANGE || {};
  const t90 = ((ADS.windows && ADS.windows['90d']) || {}).trend || [];
  const piso = t90.length ? String(t90[0].date).slice(0, 10) : '';
  const teto = t90.length ? String(t90[t90.length - 1].date).slice(0, 10) : '';
  box.innerHTML = periodoControl({ id: 'per', valor: ADS_RANGE ? 'custom' : ADS_WINDOW,
    de: r0.de, ate: r0.ate, modo: 'aproximado', min: piso, max: teto,
    dicaCustom: `No intervalo, só Investimento, CTR e o gráfico seguem o recorte exato. `
      + `ROAS, CPC, CPM, Alcance, Frequência, Cliques, campanhas, criativos e a IA `
      + `continuam na janela de ${ADS_WINDOW}.` });
  periodoBind(box, { id: 'per', de: r0.de, ate: r0.ate, min: piso, max: teto, onChange: (v, r) => {
    if (v === 'custom') {
      if (!r.de || !r.ate) { ADS_RANGE = { de: r.de, ate: r.ate }; bindAdsPeriods(); return; }
      ADS_RANGE = { de: r.de, ate: r.ate };
    } else { ADS_RANGE = null; ADS_WINDOW = v; }
    render(); bindAdsPeriods();
  } });
}

// Soma o gasto e tira a média do CTR da série diária da janela de 90d, no intervalo [de,ate].
function trendInRange(de, ate) {
  const t = (((ADS.windows && ADS.windows['90d']) || {}).trend) || [];
  return t.filter((r) => { const x = String(r.date).slice(0, 10); return x >= de && x <= ate; });
}

function render() {
  const custom = !!ADS_RANGE;
  // Janela ativa. O `|| ADS` de antes era mudo e mentia: a raiz de ADS é o corpo de 30d, então
  // quando a coleta não trazia a janela (o caso do 60d, que a Meta não aceita como preset) o
  // painel exibia número de 30 dias com o botão 60d aceso. Agora: sem `windows` é formato
  // antigo e a raiz vale; COM `windows` e a chave faltando, cai na default e AVISA.
  const temWindows = !!(ADS.windows && Object.keys(ADS.windows).length);
  let janelaAusente = false;
  if (temWindows) {
    ADSW = ADS.windows[ADS_WINDOW];
    if (!ADSW) {
      janelaAusente = true;
      ADSW = ADS.windows[ADS.default_window] || Object.values(ADS.windows)[0] || ADS;
    }
  } else {
    ADSW = ADS;
  }
  if (custom) {
    const tr = trendInRange(ADS_RANGE.de, ADS_RANGE.ate);
    const spend = tr.reduce((s, d) => s + (Number(d.spend) || 0), 0);
    const ctrs = tr.map((d) => Number(d.ctr)).filter((v) => !Number.isNaN(v));
    const ctr = ctrs.length ? ctrs.reduce((s, v) => s + v, 0) / ctrs.length : null;   // média simples (trend não traz impressões)
    ADSW = { ...ADSW, overview: { ...(ADSW.overview || {}), spend, ctr }, trend: tr };
  }
  const note = $('ads-range-note');   // o 'Limpar' saiu: o próprio chip de preset cancela o intervalo
  const motivoFalha = (ADS.janelas_falhas || {})[ADS_WINDOW];
  // Os dois avisos se SOMAM. Com ternário, o intervalo custom escondia o aviso de janela
  // ausente e ainda dizia que os KPIs seguiam numa janela que não foi coletada.
  const janelaReal = janelaAusente ? (ADS.default_window || '30d') : ADS_WINDOW;
  if (note) note.textContent = [
    janelaAusente
      ? `a janela ${ADS_WINDOW} não veio na última coleta${motivoFalha ? ` (${motivoFalha})` : ''} — os números abaixo são de ${janelaReal}`
      : '',
    custom
      ? `intervalo ${dmy(ADS_RANGE.de)} a ${dmy(ADS_RANGE.ate)} · só Investimento, CTR e o gráfico refletem o intervalo; demais KPIs e campanhas seguem na janela ${janelaReal}`
      : '',
  ].filter(Boolean).join(' · ');
  // Período no título: o da JANELA ativa (ADSW.period), não o da raiz. Com intervalo custom
  // quem manda é o aviso acima, então o título fica limpo para não dizer duas coisas.
  const per = $('ads-period');
  if (per) per.textContent = (!custom && ADSW && ADSW.period) ? ` · ${ADSW.period}` : '';
  const upTxt = 'Atualizado em ' + new Date(ADS.generated_at).toLocaleString('pt-BR');
  if ($('updated-at')) $('updated-at').textContent = upTxt;
  if ($('updated-at-m')) $('updated-at-m').textContent = upTxt;
  renderKPIs();
  renderTrend();
  renderCampaigns();
  renderCreatives();
  renderVideo();
  renderAudience();
  renderBridge();
  renderDiagnosis();
  renderRecs();
  if ($('ads-foot')) $('ads-foot').textContent = ADS.note || '';
  lucide.createIcons();
}

// ---------- 1 · visão geral ----------
function renderKPIs() {
  const o = ADSW.overview || {};
  const hasRoas = o.roas != null;
  const fCol = o.frequency != null && o.frequency >= 3.5 ? C.red : C.slate;
  const cards = [
    ['Investimento', brl(o.spend), 'banknote', C.green],
    hasRoas ? ['ROAS', (o.roas != null ? o.roas.toFixed(2) + '×' : '—'), 'trending-up', C.violet]
            : ['Resultados', nf(o.results), 'target', C.violet],
    ['CTR', o.ctr != null ? o.ctr.toFixed(2) + '%' : '—', 'mouse-pointer-click', C.blue],
    ['CPC', brl(o.cpc), 'coins', C.amber],
    ['CPM', brl(o.cpm), 'eye', C.cyan],
    ['Alcance', compact(o.reach), 'radar', C.pink],
    ['Frequência', o.frequency != null ? o.frequency.toFixed(1) + '×' : '—', 'repeat', fCol],
    ['Cliques', nf(o.clicks), 'pointer', C.blue],
  ];
  const wrap = $('ads-kpis'); wrap.innerHTML = '';
  cards.slice(0, 8).forEach(([t, v, ico, col]) => {
    const c = el('div', 'card rounded-2xl p-5');
    c.innerHTML = `<div class="flex items-center justify-between"><p class="text-sm text-slate-400">${t}</p>
        <div class="grid place-items-center w-9 h-9 rounded-xl" style="background:${col}0f"><i data-lucide="${ico}" class="w-4.5 h-4.5" style="color:${col}"></i></div></div>
      <p class="font-display text-2xl sm:text-3xl font-bold text-white tnum mt-3">${v}</p>`;
    wrap.appendChild(c);
  });
}

function renderTrend() {
  const t = ADSW.trend || [];
  mkChart('chart-ads-trend', 'bar', {
    labels: t.map((d) => dmd(d.date)),
    datasets: [
      { type: 'bar', label: 'Gasto (R$)', yAxisID: 'y', data: t.map((d) => d.spend), backgroundColor: barFill('rgba(16,185,129,0.5)'), borderRadius: 4, order: 2 },
      { type: 'line', label: 'CTR (%)', yAxisID: 'y1', data: t.map((d) => d.ctr), borderColor: C.blue, backgroundColor: 'transparent', tension: 0.35, pointRadius: 0, borderWidth: 2, order: 1 },
    ],
  }, { plugins: { legend: { display: true, labels: legendLabels() } }, scales: {
    x: axisXcat(), y: { ...axisY(), position: 'left' },
    y1: { ...axisY(), position: 'right', grid: { display: false }, ticks: { ...axisY().ticks, callback: (v) => v + '%' } },
  } });
}

// ---------- 2 · performance por campanha ----------
function _freqCol(f) { return f == null ? C.slate : (f >= 3.5 ? C.red : f >= 2.5 ? C.amber : C.slate); }

function renderCampaigns() {
  const arr = ADSW.by_campaign || [];
  if (!arr.length) { $('ads-campaigns').innerHTML = '<p class="text-sm text-slate-500">Sem campanhas no período.</p>'; return; }
  const rows = arr.slice(0, 20).map((c) => `<tr class="border-t border-line">
    <td class="py-2 pr-4 text-white">${campUrl(c.campaign_id)
      ? `<a href="${campUrl(c.campaign_id)}" target="_blank" rel="noopener" class="hover:text-brand-blue underline-offset-2 hover:underline">${esc(c.nome || '—')}</a>`
      : esc(c.nome || '—')}</td>
    <td class="py-2 pr-4"><span class="text-[11px] px-2 py-0.5 rounded-full ${c.status === 'ACTIVE' ? 'bg-brand-green/15 text-brand-green' : 'bg-slate-500/15 text-slate-400'}">${c.status || '—'}</span></td>
    <td class="py-2 pr-4 text-slate-300 tnum">${brl(c.spend)}</td>
    <td class="py-2 pr-4 text-slate-300 tnum">${c.results != null ? nf(c.results) : '—'}</td>
    <td class="py-2 pr-4 text-slate-300 tnum">${c.ctr != null ? c.ctr.toFixed(2) + '%' : '—'}</td>
    <td class="py-2 pr-4 text-slate-300 tnum">${brl(c.cpc)}</td>
    <td class="py-2 pr-4 text-slate-300 tnum">${c.roas != null ? c.roas.toFixed(2) + '×' : '—'}</td>
    <td class="py-2 pr-4 tnum" style="color:${_freqCol(c.frequency)}">${c.frequency != null ? c.frequency.toFixed(1) + '×' : '—'}</td>
    <td class="py-2 text-slate-300 tnum">${compact(c.reach)}</td></tr>`).join('');
  $('ads-campaigns').innerHTML = `<table class="w-full text-sm min-w-[720px]">
    <thead><tr class="text-left text-[11px] uppercase tracking-wide text-slate-500">
      <th class="pb-2 pr-4 font-medium">Campanha</th><th class="pb-2 pr-4 font-medium">Status</th>
      <th class="pb-2 pr-4 font-medium">Gasto</th><th class="pb-2 pr-4 font-medium">Result.</th>
      <th class="pb-2 pr-4 font-medium">CTR</th><th class="pb-2 pr-4 font-medium">CPC</th>
      <th class="pb-2 pr-4 font-medium">ROAS</th><th class="pb-2 pr-4 font-medium">Freq.</th>
      <th class="pb-2 font-medium">Alcance</th></tr></thead><tbody>${rows}</tbody></table>`;
}

// ---------- 3 · criativos ----------
function _rankChip(r) {
  if (!r) return '';
  const up = /ABOVE/i.test(r), down = /BELOW/i.test(r);
  const col = up ? C.green : down ? C.red : C.slate;
  const lbl = up ? 'qualidade acima' : down ? 'qualidade abaixo' : 'qualidade média';
  return `<span class="text-[10px] px-1.5 py-0.5 rounded-full" style="background:${col}0f;color:${col}">${lbl}</span>`;
}

function adCard(ad) {
  const thumb = ad.thumbnail
    ? `<img src="${esc(ad.thumbnail)}" alt="Criativo ${esc(ad.nome)}" class="w-full h-32 rounded-lg object-cover bg-ink-500" onerror="this.style.opacity=0.2;this.onerror=null">`
    : `<div class="w-full h-32 rounded-lg bg-ink-500 grid place-items-center"><i data-lucide="image-off" class="w-6 h-6 text-slate-500"></i></div>`;
  const fCol = _freqCol(ad.frequency);
  const roas = ad.roas != null ? ad.roas.toFixed(2) + '×' : '—';
  const url = adUrl(ad.ad_id);
  const c = el(url ? 'a' : 'div', 'card rounded-2xl p-3 space-y-2'
    + (url ? ' block hover:border-brand-blue/40 transition-colors cursor-pointer' : ''));
  if (url) { c.href = url; c.target = '_blank'; c.rel = 'noopener'; }
  c.innerHTML = `${thumb}
    <div class="flex items-center gap-1.5 flex-wrap">
      ${ad.is_video ? `<span class="text-[10px] px-1.5 py-0.5 rounded-full" style="background:${C.pink}0f;color:${C.pink}">vídeo</span>` : ''}
      ${ad.saturado ? `<span class="text-[10px] px-1.5 py-0.5 rounded-full" style="background:${C.red}0f;color:${C.red}">saturado</span>` : ''}
      ${_rankChip(ad.quality_ranking)}
    </div>
    <p class="text-sm font-medium text-white truncate" title="${esc(ad.nome)}">${esc(ad.nome || '(anúncio)')}</p>
    <p class="text-[11px] text-slate-500 truncate">${esc(ad.campanha || '')}</p>
    <div class="grid grid-cols-3 gap-1 pt-1">
      <div><p class="text-[10px] text-slate-500">ROAS</p><p class="font-display font-bold text-white tnum text-sm">${roas}</p></div>
      <div><p class="text-[10px] text-slate-500">CTR</p><p class="font-display font-bold text-white tnum text-sm">${ad.ctr != null ? ad.ctr.toFixed(2) + '%' : '—'}</p></div>
      <div><p class="text-[10px] text-slate-500">Freq.</p><p class="font-display font-bold tnum text-sm" style="color:${fCol}">${ad.frequency != null ? ad.frequency.toFixed(1) + '×' : '—'}</p></div>
    </div>
    <p class="text-[11px] text-slate-500">${brl(ad.spend)} gastos${ad.results ? ` · ${nf(ad.results)} result.` : ''}</p>`;
  return c;
}

function renderCreatives() {
  const arr = ADSW.by_ad || [];
  const top = $('ads-creatives-top'), sat = $('ads-creatives-sat');
  if (top) top.innerHTML = '';
  if (sat) sat.innerHTML = '';
  if (!arr.length) {
    if (top) top.innerHTML = '<p class="text-sm text-slate-500 col-span-full">Sem dados por criativo no período (a Meta libera o nível de anúncio quando há volume suficiente).</p>';
    if (sat) sat.innerHTML = '';
    return;
  }
  const ranked = arr.filter((a) => a.impressions >= 1000);
  const topList = (ranked.length ? ranked : arr).slice(0, 6);
  const satList = arr.filter((a) => a.saturado).slice(0, 6);
  topList.forEach((a) => top && top.appendChild(adCard(a)));
  if (sat) {
    if (satList.length) satList.forEach((a) => sat.appendChild(adCard(a)));
    else {
      // Plano 261: se nenhum criativo cruzou o limiar, mostramos os mais próximos
      // para a seção não esconder sinais de frequência que já merecem acompanhamento.
      const quase = arr.filter((a) => a.frequency >= 2.0 && a.impressions >= 1000)
        .sort((a, b) => b.frequency - a.frequency).slice(0, 3);
      if (quase.length) {
        sat.innerHTML = '<p class="text-sm text-slate-500 col-span-full">Nenhum criativo saturado (frequência ≥ 2,5 com ROAS abaixo da média). Os mais perto do limite:</p>';
        quase.forEach((a) => sat.appendChild(adCard(a)));
      } else {
        sat.innerHTML = '<p class="text-sm text-slate-500 col-span-full">Nenhum criativo saturado no período. 👏</p>';
      }
    }
  }
}

// ---------- 4 · retenção de vídeo ----------
function renderVideo() {
  const ov = ADSW.video_overview || {};
  const k = $('ads-video-kpis');
  if (k) {
    const cards = [
      ['Hook rate', ov.hook_rate != null ? ov.hook_rate + '%' : '—', 'zap', C.amber],
      ['Assistem até o fim', ov.p100_pct != null ? ov.p100_pct + '%' : '—', 'flag', C.green],
      ['Tempo médio', ov.avg_watch_s != null ? ov.avg_watch_s + 's' : '—', 'timer', C.cyan],
      ['Criativos de vídeo', nf(ov.video_ads), 'clapperboard', C.violet],
    ];
    k.innerHTML = '';
    cards.forEach(([t, v, ico, col]) => {
      const c = el('div', 'card rounded-2xl p-5');
      c.innerHTML = `<div class="flex items-center justify-between"><p class="text-sm text-slate-400">${t}</p>
          <div class="grid place-items-center w-9 h-9 rounded-xl" style="background:${col}0f"><i data-lucide="${ico}" class="w-4.5 h-4.5" style="color:${col}"></i></div></div>
        <p class="font-display text-2xl sm:text-3xl font-bold text-white tnum mt-3">${v}</p>`;
      k.appendChild(c);
    });
  }
  const list = $('ads-video-list');
  if (!list) return;
  const arr = ADSW.video || [];
  list.innerHTML = '';
  if (!arr.length) { list.innerHTML = '<p class="text-sm text-slate-500">Sem criativos de vídeo com dados de retenção no período.</p>'; return; }
  const fr = (pct, label, col) => `<div class="flex items-center gap-2 text-xs">
      <span class="w-9 text-slate-500 tnum">${label}</span>
      <div class="flex-1 h-2 rounded-full bg-ink-600 overflow-hidden"><div class="h-full rounded-full" style="width:${Math.max(0, Math.min(100, pct))}%;background:${col}"></div></div>
      <span class="w-9 text-right text-slate-300 tnum">${pct}%</span></div>`;
  arr.slice(0, 8).forEach((v) => {
    const thumb = v.thumbnail
      ? `<img src="${esc(v.thumbnail)}" alt="Criativo ${esc(v.nome)}" class="w-12 h-12 rounded-lg object-cover bg-ink-500 shrink-0" onerror="this.style.opacity=0.2;this.onerror=null">`
      : `<div class="w-12 h-12 rounded-lg bg-ink-500 grid place-items-center shrink-0"><i data-lucide="video" class="w-5 h-5 text-slate-500"></i></div>`;
    const c = el('div', 'card rounded-2xl p-4');
    c.innerHTML = `<div class="flex items-center gap-3 mb-3">${thumb}
        <div class="min-w-0 flex-1"><p class="text-sm font-medium text-white truncate">${esc(v.nome || '(vídeo)')}</p>
          <p class="text-[11px] text-slate-500">hook ${v.hook_rate}% · ${nf(v.impressions)} impressões · ${v.avg_watch_s}s médios</p></div></div>
      <div class="space-y-1.5">
        ${fr(v.p25_pct, '25%', C.cyan)}${fr(v.p50_pct, '50%', C.blue)}${fr(v.p75_pct, '75%', C.violet)}${fr(v.p100_pct, '100%', C.green)}
      </div>`;
    list.appendChild(c);
  });
}

// ---------- 5 · público-alvo ----------
function renderAudience() {
  const au = ADSW.audiencia || {};
  if (au.age) {
    const k = Object.keys(au.age);
    mkChart('chart-ads-age', 'bar', { labels: k, datasets: [{ data: k.map((x) => au.age[x]), backgroundColor: barFill(C.blue), borderRadius: 6 }] },
      { indexAxis: 'y', scales: { x: axisX(), y: axisYcat() } });
  }
  if (au.gender) {
    const map = { F: 'Feminino', M: 'Masculino', U: 'Não inf.' };
    const k = Object.keys(au.gender);
    mkChart('chart-ads-gender', 'doughnut', { labels: k.map((x) => map[x] || x), datasets: [{ data: k.map((x) => au.gender[x]), backgroundColor: [C.pink, C.blue, C.slate], borderWidth: 0 }] },
      { cutout: '62%', plugins: { legend: { display: true, position: 'bottom', labels: legendLabels() } }, scales: {} });
  }
  if (au.placement) {
    const k = Object.keys(au.placement);
    mkChart('chart-ads-placement', 'bar', { labels: k, datasets: [{ data: k.map((x) => au.placement[x]), backgroundColor: barFillArr(k.map(() => C.violet)), borderRadius: 6 }] },
      { indexAxis: 'y', scales: { x: axisX(), y: axisYcat() } });
  }
}

// ---------- 6 · orgânico → anúncio ----------
function bridgeCard(p) {
  const col = ADS_FMT_COLOR[p.format] || C.blue;
  const thumb = p.thumbnail
    ? `<img src="${p.thumbnail}" alt="Conteúdo de ${p.date_label || ''}" class="w-16 h-16 rounded-lg object-cover bg-ink-500 shrink-0" onerror="this.style.opacity=0.2;this.onerror=null">`
    : `<div class="w-16 h-16 rounded-lg bg-ink-500 grid place-items-center shrink-0"><i data-lucide="image-off" class="w-5 h-5 text-slate-500"></i></div>`;
  const a = el('a', 'card rounded-xl p-3 flex gap-3 items-center hover:border-brand-blue/40 transition-colors cursor-pointer');
  if (p.permalink) { a.href = p.permalink; a.target = '_blank'; a.rel = 'noopener'; }
  a.innerHTML = `${thumb}
    <div class="min-w-0 flex-1">
      <div class="flex items-center gap-2 flex-wrap">
        <span class="text-[10px] px-1.5 py-0.5 rounded" style="background:${col}0f;color:${col}">${p.format || '—'}</span>
        <span class="text-xs text-slate-500">${p.date_label || ''}</span>
        <span class="text-[11px] px-2 py-0.5 rounded-full font-semibold" style="background:${C.green}0f;color:${C.green}">score ${p.score != null ? p.score : '—'}</span>
      </div>
      <p class="text-sm text-slate-300 truncate mt-1">${esc(p.caption || '')}</p>
      <p class="text-xs text-slate-500 mt-0.5">${esc(p.motivo || '')}</p>
    </div>`;
  return a;
}

function renderBridge() {
  const arr = ADS.candidatos_anuncio || [];
  const wrap = $('ads-bridge'); if (!wrap) return;
  wrap.innerHTML = '';
  if (!arr.length) { wrap.innerHTML = '<p class="text-sm text-slate-500">Sem candidatos do orgânico no período (depende do dashboard.json do Orgânico).</p>'; return; }
  arr.forEach((p) => wrap.appendChild(bridgeCard(p)));
}

// ---------- 7 · diagnóstico ----------
function renderDiagnosis() {
  const ai = ADS.ai || {};
  const badge = $('ads-ai-badge');
  if (badge) badge.textContent = aiLabel(ai._source);
  const diag = ai.diagnostico || {};
  if ($('ads-diag-ok')) $('ads-diag-ok').innerHTML = (diag.funcionando || []).map(li).join('') || '<li class="text-slate-500">—</li>';
  if ($('ads-diag-bad')) $('ads-diag-bad').innerHTML = (diag.travando || []).map(li).join('') || '<li class="text-slate-500">—</li>';
  if ($('ads-diag-gap')) $('ads-diag-gap').textContent = diag.maior_gap || '—';
}

// ---------- 8 · recomendações ----------
function renderRecs() {
  const ai = ADS.ai || {};
  const wrap = $('ads-recs'); if (!wrap) return;
  wrap.innerHTML = '';
  const recs = ai.recomendacoes || [];
  if (!recs.length) { wrap.innerHTML = '<p class="text-sm text-slate-500">Recomendações serão geradas quando houver dados de campanha.</p>'; return; }
  recs.forEach((r, i) => {
    const col = ADS_IMP[r.impacto] || C.slate;
    const c = el('div', 'card rounded-2xl p-4 flex gap-4 items-start');
    c.innerHTML = `<div class="grid place-items-center w-8 h-8 rounded-lg shrink-0 font-display font-bold on-accent" style="background:${C.blue}">${i + 1}</div>
      <div class="min-w-0 flex-1"><div class="flex items-center gap-2 flex-wrap"><p class="font-semibold text-white">${esc(r.acao)}</p>
        <span class="text-[11px] px-2 py-0.5 rounded-full" style="background:${col}0f;color:${col}">impacto ${esc(r.impacto || '—')}</span></div>
        <p class="text-sm text-slate-400 mt-1">${esc(r.justificativa || '')}</p>
        ${r.economia_projetada ? `<p class="text-xs mt-1.5 inline-flex items-center gap-1.5" style="color:${C.green}"><i data-lucide="piggy-bank" class="w-3.5 h-3.5"></i>${esc(r.economia_projetada)}</p>` : ''}</div>`;
    wrap.appendChild(c);
  });
}

/* A seção 9 ("Criar anúncio", Plan 018) saiu no plano 158, junto com
   api/ads_publish.php — o painel não escreve mais na conta de anúncios da Meta.
   Não recrie sem reabrir a decisão: aquele endpoint criava campanha/adset/anúncio
   via Graph API, e um endpoint de escrita sem tela apontando para ele é a pior
   categoria de código órfão. Histórico: git log --all -- web/api/ads_publish.php */

// ---------- nav / spy ----------
function buildSectionNav(items) {
  [['nav', false], ['nav-mobile', true]].forEach(([cid, isMobile]) => {
    const nav = $(cid);
    if (!nav) return;
    nav.innerHTML = '';
    items.forEach(([id, label, ico]) => {
      const a = el('a', 'nav-link flex items-center gap-3 rounded-xl px-3 py-2.5 text-slate-400 hover:text-white hover:bg-ink-700/60 transition-colors cursor-pointer');
      a.href = '#' + id;
      a.dataset.target = id;
      a.innerHTML = `<i data-lucide="${ico}" class="nav-ico w-4 h-4"></i><span>${label}</span>`;
      if (isMobile) a.addEventListener('click', closeDrawer);
      nav.appendChild(a);
    });
  });
}

function setupSpy() {
  const links = document.querySelectorAll('#nav .nav-link, #nav-mobile .nav-link');
  const obs = new IntersectionObserver((entries) => {
    entries.forEach((e) => {
      if (e.isIntersecting) {
        links.forEach((l) => l.classList.remove('active'));
        document.querySelectorAll('#nav .nav-link[data-target="' + e.target.id + '"], #nav-mobile .nav-link[data-target="' + e.target.id + '"]')
          .forEach((l) => l.classList.add('active'));
      }
    });
  }, { rootMargin: '-20% 0px -70% 0px' });
  ADS_NAV.forEach(([id]) => { const s = $(id); if (s) obs.observe(s); });
}

boot();
