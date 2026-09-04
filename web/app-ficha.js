/* app-ficha.js — Ficha de Produção (Emaús / Walk), arte v3.
   A folha A4 usa a PLACA (arte fixa do PSD v3, sem placeholders) como fundo; este arquivo
   injeta os campos VIVOS por cima, posicionados nas coordenadas do PSD (canvas 2480×3508).
   Salvar/listar: servidor (window.__CSRF) ou localStorage como fallback.
   Carrega DEPOIS de app-shared.js (usa $, buildTopNav, bindShellControls, applyTheme, currentTheme). */

// Plano 154: tons da paleta `brand` (claros o bastante para fundo preto davam ~2:1 sobre branco).
const PRIO = { 1: ['Urgente', '#dc2626'], 2: ['Alta', '#b45309'], 3: ['Normal', '#6b7192'] };

const CANVAS = { w: 2480, h: 3508 };   // v3 (mesmo tamanho da v2)
const FZ_LG = 2.32;   // 19,49 pt — textos maiores (só o valor do Cliente, no overlay)
const FZ_SM = 1.59;   // 13,39 pt — textos menores (todo o resto)

// ---- valores de texto: caixa {l,t,w,h} em px do PSD v3 + tamanho de fonte (cqh) + alinhamento ----
const VALUES = {
  ref:          { l:340,  t:310,  w:1450, h:56, fz:FZ_SM, a:'left'   },
  cliente:      { l:490,  t:409,  w:540,  h:80, fz:FZ_LG, a:'left'   },
  nome:         { l:1064, t:409,  w:730,  h:80, fz:FZ_LG, a:'center' },
  data:         { l:1825, t:409,  w:430,  h:80, fz:FZ_LG, a:'center' },
  modelagem:    { l:495,  t:1748, w:355,  h:54, fz:FZ_SM, a:'left' },
  cor_tecido:   { l:447,  t:1830, w:403,  h:52, fz:FZ_SM, a:'left' },
  tipo_malha:   { l:522,  t:1915, w:330,  h:54, fz:FZ_SM, a:'left' },
  largura:      { l:377,  t:1997, w:475,  h:54, fz:FZ_SM, a:'left' },
  data_entrega: { l:1270, t:3222, w:690,  h:54, fz:FZ_SM, a:'left' },
  // Plano 201: a placa v3 NÃO tem o rótulo "data de envio" gravado (só "data de
  // entrega:"), então o rótulo é impresso JUNTO do valor — por isso a caixa começa
  // mais à esquerda (l=880) que a data_entrega (l=1270) e é mais larga.
  // COORDENADA CALIBRADA por pixel-scan da placa: a faixa y=3274..3399 em x=880..1960
  // está livre de tinta (a marca d'água diagonal não conta). Abaixo dela só o selo de
  // prioridade, em t=3396. Se a arte da placa mudar, remeça antes de confiar nisto.
  data_envio:   { l:880,  t:3300, w:1080, h:54, fz:FZ_SM, a:'left' },
  total1:       { l:2085, t:2444, w:200,  h:56, fz:FZ_SM, a:'left' },
  total2:       { l:2085, t:2563, w:200,  h:56, fz:FZ_SM, a:'left' },
};

// ---- caixas dos quadradinhos (X quando marcado) ----
const CHECKS = {
  morder:      { l:2228, t:1727, w:62, h:62 },
  tripinha:    { l:2228, t:1808, w:62, h:62 },
  quadrada:    { l:2228, t:1888, w:62, h:62 },
  branco:      { l:2228, t:1963, w:62, h:62 },
  preto:       { l:2228, t:2049, w:62, h:62 },
  cliente_etq: { l:2228, t:2128, w:62, h:62 },
  dtf:         { l:296,  t:3179, w:61, h:61 },
  fotolito:    { l:296,  t:3254, w:61, h:61 },
};

// ---- grade: box 917,2294 · 990×356 · 3 linhas (linha 0 = tamanhos, linhas 1-2 =
// quantidades). O número de COLUNAS depende do modelo (adulto 7, infantil 8), então
// a largura da coluna é calculada em cwDo(), logo abaixo de SIZE_SETS. As
// coordenadas batem ao pixel com a caixa desenhada na placa — ver
// deploy/gerar-placa-infantil.php. ----
const GRID = { x0:917, y0:2294, w:990, rh:356/3, rows:2 };

// ---- conjuntos de tamanho (adulto padrão / infantil) ----
// ESPELHO de web/inc/tamanhos.php (TAMANHOS_POR_MODELO) — PHP e JS não compartilham
// arquivo neste repo. Mudou aqui, muda lá. O 16 entrou em 2026-08-10 e fez o infantil
// ter 8 tamanhos contra 7 do adulto: a grade deixou de ter contagem fixa de colunas.
// ⚠️ Acrescente sempre no FIM — o índice é o que está gravado em
// producao_apontamentos.tamanho; inserir no meio remapeia todo o histórico.
const SIZE_SETS = {
  adulto:   ['PP','P','M','G','GG','XG','XG2'],
  infantil: ['2','4','6','8','10','12','14','16'],
};

// ⚠️ ORDEM IMPORTA: estes leem SIZE_SETS no load. Declarados junto do GRID (acima
// dele), estouram "Cannot access 'SIZE_SETS' before initialization" e derrubam
// ficha.php E painel.php — e `node --check` NÃO pega esse erro.
const GRID_MAXCOLS = Math.max(...Object.values(SIZE_SETS).map((s) => s.length));  // 8
const colsDo = (modelo) => (SIZE_SETS[modelo] || SIZE_SETS.adulto).length;
const cwDo   = (modelo) => GRID.w / colsDo(modelo);

// ---- caixas de imagem (frente/costas) na área branca ----
const IMAGES = {
  frente: { l:254,  t:533, w:971, h:1048 },
  costas: { l:1238, t:533, w:971, h:1048 },
};

// ---- logos dirigidos pela marca (não por upload) ----
const LOGOS = {
  header:  { l:2075, t:188,  w:178, h:178 },   // painel central do topo-direito
  tagless: { l:1030, t:1740, w:377, h:369 },   // painel central da caixa Tagless
};
const LOGO_SRC = { emaus:'assets/logo-emaus-black.png', walk:'assets/logo-walk-black.png' };

// ---- cores: 5 linhas (círculo hex + código da cor) ----
const CORES = [
  { top:2255 }, { top:2342 }, { top:2427 }, { top:2518 }, { top:2609 },
].map((r) => ({
  circle: { l:356, t:r.top+2, w:66,  h:66 },
  codigo: { l:480, t:r.top,   w:370, h:71 },
}));

const px2 = (b) => ({
  left:  (b.l / CANVAS.w * 100) + '%',
  top:   (b.t / CANVAS.h * 100) + '%',
  width: (b.w / CANVAS.w * 100) + '%',
  height:(b.h / CANVAS.h * 100) + '%',
});
const setBox = (elm, b) => { const p = px2(b); elm.style.left=p.left; elm.style.top=p.top; elm.style.width=p.width; elm.style.height=p.height; };

const freshCores = () => [0,1,2,3,4].map(() => ({ hex:'', codigo:'' }));

// ---- selo de prioridade impresso (RESOLVIDO, Plano 053): a posição do topo colidia
// com o título da placa; o operador decidiu em 2026-07-06 usar a margem branca
// inferior — banda confirmada 100% branca por pixel-scan da placa v3. Só imprime ≠ Normal. ----
const PRIO_BADGE = { l: 240, t: 3396, w: 2000, h: 68 };

// QR da OP (Plano 104): faixa branca acima do CNPJ (canto inferior-direito da
// placa v3). COORDENADA CALIBRÁVEL — ajuste medindo na placa se precisar.
const QR_BOX = { l: 1030, t: 2700, w: 420, h: 420 };   // centralizado no papel + maior (mais fácil de escanear)
// cobre "Retiradas" (rótulos gravados na placa) — o acompanhamento agora é pelo QR/scan
const RET_COVER = { l: 160, t: 2755, w: 560, h: 400 };

// estado atual da ficha em memória
const STATE = {
  brand:'emaus', modelo:'adulto', prioridade:3,
  vals:{}, checks:{},
  grade: [Array(GRID_MAXCOLS).fill(null), Array(GRID_MAXCOLS).fill(null)],
  images:{ frente:null, costas:null },
  cores: freshCores(),
};
let CURRENT_ID = null;
let CURRENT_OP_URL = null;
const LS_KEY = 'walk_fichas_v1';

// desenha (ou limpa) o QR num overlay pfx ('' = folha principal, 'pk-' = peek).
function renderQR(pfx, url) {
  const box = $(pfx + 'ov-qr'); if (!box) return;
  if (!url || typeof qrcode === 'undefined') { box.innerHTML = ''; return; }
  try {
    const qr = qrcode(0, 'M');
    qr.addData(url); qr.make();
    box.innerHTML = qr.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
  } catch (_) { box.innerHTML = ''; }
}

// ---- Plano 106: rascunho automático + aviso ao sair sem salvar ----
const DRAFT_KEY = 'walk_ficha_draft_v1';   // ≠ LS_KEY (que é o array de fichas salvas)
let DIRTY = false;
let BOOTED = false;
let DRAFT_TIMER = null;
let LEAVE_PROCEED = null;

function markDirty() {
  if (!BOOTED) return;
  DIRTY = true;
  clearTimeout(DRAFT_TIMER);
  DRAFT_TIMER = setTimeout(saveDraft, 1000);
}
function saveDraft() {
  try { localStorage.setItem(DRAFT_KEY, JSON.stringify({ id: CURRENT_ID, snap: snapshot(), at: Date.now() })); } catch (_) {}
}
function clearDraft() {
  DIRTY = false; clearTimeout(DRAFT_TIMER);
  try { localStorage.removeItem(DRAFT_KEY); } catch (_) {}
}

function closeLeave() { const m = $('modal-leave'); if (m) m.classList.add('hidden'); }
function guardLeave(proceed) {
  if (!DIRTY) { proceed(); return; }
  LEAVE_PROCEED = proceed;
  const m = $('modal-leave'); if (m) m.classList.remove('hidden'); else proceed();
}

// aplica um snapshot (mesma forma de snapshot()) no formulário/overlay.
// espelha o corpo de loadFicha de propósito, p/ não acoplar ao Plano 104.
function applyPayload(d) {
  if (!d) return;
  resetState(false);
  applyBrand(d.brand || 'emaus');
  applyModelo(d.modelo || 'adulto');
  applyPrioridade(Number(d.prioridade) || 3);
  Object.entries(d.vals || {}).forEach(([k, v]) => {
    const inp = document.querySelector(`[data-bind="${k}"]`);
    const isDate = EH_DATA(k);
    if (inp) inp.value = isDate ? toISO(v) : v;
    applyValue(k, isDate ? toISO(v) : v);
  });
  Object.entries(d.checks || {}).forEach(([k, on]) => {
    const c = document.querySelector(`[data-check="${k}"]`); if (c) c.checked = !!on; applyCheck(k, !!on);
  });
  STATE.grade = d.grade || STATE.grade;
  document.querySelectorAll('[data-grid]').forEach((inp) => {
    const [r, c] = inp.dataset.grid.split('-').map(Number);
    inp.value = (STATE.grade[r] && STATE.grade[r][c] != null) ? STATE.grade[r][c] : '';
  });
  recalcTotals();
  (d.cores || []).forEach((c, i) => {
    if (i > 4) return;
    STATE.cores[i] = { hex: c.hex || '', codigo: c.codigo || '' };
    const h = document.querySelector(`[data-cor-hex="${i}"]`);    if (h) h.value = c.hex || '#ffffff';
    const k = document.querySelector(`[data-cor-codigo="${i}"]`); if (k) k.value = c.codigo || '';
    applyCor(i, {});
  });
  setImage('frente', d.images?.frente || null);
  setImage('costas', d.images?.costas || null);
}

function offerRestore() {
  let d; try { d = JSON.parse(localStorage.getItem(DRAFT_KEY) || 'null'); } catch (_) { d = null; }
  if (!d || !d.snap) return;
  const when = d.at ? new Date(d.at).toLocaleString('pt-BR') : '';
  const bar = document.createElement('div');
  bar.className = 'fixed bottom-4 inset-x-4 sm:inset-x-auto sm:right-4 sm:w-96 z-40 lg-strong rounded-2xl p-4 flex items-center gap-3 no-print';
  bar.innerHTML = `<i data-lucide="history" class="w-5 h-5 text-brand-blue shrink-0"></i>
    <p class="flex-1 text-xs text-slate-300">Rascunho não salvo${when ? ' de ' + esc(when) : ''}. Restaurar?</p>
    <button id="draft-restore" class="rounded-lg px-2.5 py-1.5 text-xs font-medium text-white bg-brand-blue/90 hover:bg-brand-blue cursor-pointer">Restaurar</button>
    <button id="draft-discard" class="glass rounded-lg px-2.5 py-1.5 text-xs text-slate-300 hover:text-white cursor-pointer">Descartar</button>`;
  document.body.appendChild(bar);
  if (window.lucide) lucide.createIcons();
  $('draft-restore').addEventListener('click', () => {
    applyPayload(d.snap); CURRENT_ID = d.id || null; DIRTY = true; bar.remove(); setStatus('Rascunho restaurado (não salvo)');
  });
  $('draft-discard').addEventListener('click', () => { clearDraft(); bar.remove(); });
}

// ===================== construção do overlay =====================
function buildOverlay(sheet = $('sheet'), pfx = '', interactive = true) {

  for (const [k, b] of Object.entries(VALUES)) {
    const d = document.createElement('div');
    d.className = 'ov' + (k==='total1'||k==='total2' ? ' num' : (b.a==='center' ? ' center' : ''));
    d.id = pfx + 'ov-' + k;
    setBox(d, b);
    d.style.fontSize = b.fz + 'cqh';
    if (b.a === 'left') d.style.paddingLeft = '0.4cqw';
    sheet.appendChild(d);
  }

  for (const [k, b] of Object.entries(CHECKS)) {
    const x = document.createElement('div');
    x.className = 'ov-x'; x.id = pfx + 'ovx-' + k; x.textContent = '✕';
    setBox(x, b);
    x.style.fontSize = (b.h / CANVAS.h * 100 * 0.85) + 'cqh';
    sheet.appendChild(x);
  }

  // grade: linha de tamanhos (linha 0)
  // Plano 209: cria sempre o MÁXIMO de colunas (8) e NÃO as posiciona aqui — a
  // largura da coluna depende do modelo (adulto 141,4 px; infantil 123,75 px).
  // Quem posiciona e esconde as que sobram é layoutGrade().
  for (let c = 0; c < GRID_MAXCOLS; c++) {
    const d = document.createElement('div');
    d.className = 'ov num'; d.id = pfx + 'ovsize-' + c;
    d.style.fontSize = FZ_SM + 'cqh';
    sheet.appendChild(d);
  }

  // grade: células de quantidade (linhas 1-2)
  for (let r = 0; r < GRID.rows; r++) {
    for (let c = 0; c < GRID_MAXCOLS; c++) {
      const d = document.createElement('div');
      d.className = 'ov num'; d.id = pfx + `ovg-${r}-${c}`;
      d.style.fontSize = FZ_SM + 'cqh';
      sheet.appendChild(d);
    }
  }

  // imagens (frente/costas)
  for (const [k, b] of Object.entries(IMAGES)) {
    const d = document.createElement('div');
    d.className = 'ov-img'; d.id = pfx + 'ovimg-' + k;
    setBox(d, b);
    if (interactive) {
      d.innerHTML = `<div class="ph"><i data-lucide="image-plus" style="width:5cqh;height:5cqh"></i><span>${k}</span></div>`;
      d.addEventListener('click', () => document.querySelector(`[data-img="${k}"]`).click());
    }
    sheet.appendChild(d);
  }

  // logos (marca)
  for (const [k, b] of Object.entries(LOGOS)) {
    const d = document.createElement('div');
    d.className = 'ov-logo'; d.id = pfx + 'ovlogo-' + k;
    setBox(d, b);
    sheet.appendChild(d);
  }

  // cores (círculo + código)
  CORES.forEach((r, i) => {
    const c = document.createElement('div');
    c.className = 'ov-cor empty'; c.id = pfx + 'ovcor-' + i;
    setBox(c, r.circle);
    sheet.appendChild(c);

    const t = document.createElement('div');
    t.className = 'ov'; t.id = pfx + 'ovcod-' + i;
    setBox(t, r.codigo);
    t.style.fontSize = FZ_SM + 'cqh';
    t.style.paddingLeft = '0.4cqw';
    sheet.appendChild(t);
  });

  // selo de prioridade (margem branca inferior; conteúdo via applyPrioridade)
  const prio = document.createElement('div');
  prio.className = 'ov center'; prio.id = pfx + 'ov-prio';
  setBox(prio, PRIO_BADGE);
  prio.style.fontSize = '1.8cqh';
  sheet.appendChild(prio);

  // cobre a seção "Retiradas" da placa (removida — o acompanhamento é pelo QR/scan)
  const covRet = document.createElement('div');
  covRet.className = 'ov-cover'; covRet.id = pfx + 'ov-cover-ret';
  setBox(covRet, RET_COVER);
  sheet.appendChild(covRet);

  // QR da OP (vazio até renderQR receber a URL assinada do servidor)
  const qr = document.createElement('div');
  qr.className = 'ov-qr'; qr.id = pfx + 'ov-qr';
  setBox(qr, QR_BOX);
  sheet.appendChild(qr);

  layoutGrade('adulto', pfx);
}

// ===================== binding do formulário =====================
const fmtDate = (v) => { if (!v) return ''; const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v); return m ? `${m[3]}/${m[2]}/${m[1]}` : v; };
// Plano 201: o que sai IMPRESSO na linha da data de envio. Vazio quando a ficha não
// é Walk (ficha Emaús não tem envio) ou quando a data não foi preenchida — assim o
// campo não deixa um rótulo solto no papel.
const textoDataEnvio = (brand, v) => (brand === 'walk' && v) ? 'data de envio: ' + fmtDate(v) : '';
// Plano 201: quais chaves de `vals` são data. Estava copiada em 4 lugares
// (applyValue, paintSheet e os DOIS caminhos que carregam um payload salvo);
// esquecer um deles deixa o <input type="date"> vazio ao abrir a ficha.
const EH_DATA = (k) => k === 'data' || k === 'data_entrega' || k === 'data_envio';

function applyValue(key, raw) {
  STATE.vals[key] = raw;
  const ov = $('ov-' + key);
  if (!ov) return;
  if (key === 'data_envio')                       ov.textContent = textoDataEnvio(STATE.brand, raw);
  else if (key === 'data' || key === 'data_entrega') ov.textContent = fmtDate(raw);
  else                                             ov.textContent = raw;
}
function applyCheck(key, on) {
  STATE.checks[key] = on;
  const x = $('ovx-' + key);
  if (x) x.classList.toggle('on', on);
}
function applyBrand(brand) {
  STATE.brand = brand;
  const src = LOGO_SRC[brand] || LOGO_SRC.emaus;
  ['header','tagless'].forEach((k) => {
    const el = $('ovlogo-' + k);
    if (el) el.style.backgroundImage = `url('${src}')`;
  });
  document.querySelectorAll('[data-brand]').forEach((b) =>
    b.classList.toggle('active', b.dataset.brand === brand));
  // Plano 201: a data de envio só existe na Walk — o campo some do formulário e a
  // linha some do papel quando a marca muda. O VALOR não é apagado de STATE.vals de
  // propósito: quem alterna Walk → Emaús → Walk por engano não perde o que digitou.
  const wrap = $('envio-wrap');
  if (wrap) wrap.classList.toggle('hidden', brand !== 'walk');
  const ovEnvio = $('ov-data_envio');
  if (ovEnvio) ovEnvio.textContent = textoDataEnvio(brand, STATE.vals.data_envio);
}
function applyPrioridade(pr) {
  STATE.prioridade = pr;
  document.querySelectorAll('[data-prio]').forEach((b) =>
    b.classList.toggle('active', Number(b.dataset.prio) === pr));
  // selo impresso: só quando ≠ Normal (● colorido + texto preto, estático — sem dado de usuário)
  const ov = $('ov-prio');
  if (ov) ov.innerHTML = (pr === 1 || pr === 2)
    ? `<span style="color:${PRIO[pr][1]};margin-right:0.5cqw">●</span>PRIORIDADE: ${PRIO[pr][0].toUpperCase()}`
    : '';
}
/** Plano 209: posiciona (e esconde) as células da grade conforme o modelo.
    Adulto = 7 colunas de 141,4 px; infantil = 8 de 123,75 px — a placa impressa de
    cada modelo tem exatamente essas divisórias desenhadas. `pfx` é '' no editor e
    'pk-' no preview (mesmo esquema de buildOverlay). */
function layoutGrade(modelo, pfx = '') {
  const cols = colsDo(modelo), cw = cwDo(modelo);
  for (let c = 0; c < GRID_MAXCOLS; c++) {
    const dentro = c < cols;
    const cells = [$(pfx + 'ovsize-' + c)];
    for (let r = 0; r < GRID.rows; r++) cells.push($(pfx + `ovg-${r}-${c}`));
    cells.forEach((d, i) => {
      if (!d) return;
      d.style.display = dentro ? '' : 'none';
      if (!dentro) return;
      // i === 0 é a linha de tamanhos (linha 0); i >= 1 são as linhas de quantidade
      setBox(d, { l: GRID.x0 + c * cw, t: GRID.y0 + i * GRID.rh, w: cw, h: GRID.rh });
    });
  }
}

/** Plano 209: a placa impressa tem a grade DESENHADA — 7 colunas no adulto, 8 no
    infantil. Trocar só os rótulos deixaria o número fora da célula no papel. */
function setPlate(pfx, modelo) {
  const cont = $(pfx ? 'pk-sheet' : 'sheet');
  const img  = cont && cont.querySelector('img.plate');
  if (img) img.setAttribute('src', modelo === 'infantil'
    ? 'assets/ficha_walk_2026v3_plate_infantil.png'
    : 'assets/ficha_walk_2026v3_plate.png');
}

function applyModelo(modelo) {
  STATE.modelo = modelo;
  const sizes = SIZE_SETS[modelo] || SIZE_SETS.adulto;
  layoutGrade(modelo);
  setPlate('', modelo);
  // Plano 209: percorre os TAMANHOS, não os <th> que existem — iterar sobre os <th>
  // descartava em silêncio o 8º rótulo do infantil.
  document.querySelectorAll('#grade-form thead th.size-th').forEach((th, c) => {
    th.textContent = sizes[c] || '';
    th.classList.toggle('hidden', c >= sizes.length);
  });
  document.querySelectorAll('#grade-form tbody td.size-td').forEach((td) => {
    td.classList.toggle('hidden', Number(td.dataset.col) >= sizes.length);
  });
  // Plano 209: esconder a coluna NÃO apaga o que está nela. Sem isto, uma ficha
  // marcada adulto pode ser salva com 8 quantidades (o operador passou pelo infantil).
  for (let r = 0; r < GRID.rows; r++) {
    for (let c = sizes.length; c < GRID_MAXCOLS; c++) {
      STATE.grade[r][c] = null;
      const inp = document.querySelector(`#grade-form input[data-grid="${r}-${c}"]`);
      if (inp) inp.value = '';
    }
  }
  sizes.forEach((s, c) => { const el = $('ovsize-' + c); if (el) el.textContent = s; });
  document.querySelectorAll('[data-modelo]').forEach((b) =>
    b.classList.toggle('active', b.dataset.modelo === modelo));
  // Plano 209: sem isto, trocar de modelo deixa total1/total2 com a soma do modelo
  // ANTERIOR até alguém tocar num input — e é esse número que sai na impressão.
  recalcTotals();
}
function applyCor(i, patch) {
  Object.assign(STATE.cores[i], patch);
  const { hex, codigo } = STATE.cores[i];
  const circ = $('ovcor-' + i);
  if (circ) {
    const has = !!hex;
    circ.style.background = has ? hex : '#fff';
    circ.classList.toggle('empty', !has);
  }
  const cod = $('ovcod-' + i);
  if (cod) cod.textContent = codigo || '';
}
function recalcTotals() {
  for (let r = 0; r < GRID.rows; r++) {
    let sum = 0, any = false;
    for (let c = 0; c < colsDo(STATE.modelo); c++) {
      const n = STATE.grade[r][c];
      if (n != null && n !== '') { sum += Number(n) || 0; any = true; }
      const g = $(`ovg-${r}-${c}`); if (g) g.textContent = (n != null && n !== '') ? n : '';
    }
    applyValue('total' + (r+1), any ? String(sum) : '');
    const td = document.querySelector(`#grade-form tr[data-row="${r}"] td.total`);
    if (td) td.textContent = any ? sum : '';
  }
}

function buildGradeForm() {
  document.querySelectorAll('#grade-form tbody tr').forEach((tr) => {
    const r = Number(tr.dataset.row);
    for (let c = 0; c < GRID_MAXCOLS; c++) {
      const td = document.createElement('td'); td.className = 'py-1 size-td'; td.dataset.col = String(c);
      const inp = document.createElement('input');
      inp.type = 'number'; inp.min = '0'; inp.inputMode = 'numeric';
      inp.dataset.grid = `${r}-${c}`;
      inp.addEventListener('input', () => { STATE.grade[r][c] = inp.value; recalcTotals(); });
      td.appendChild(inp); tr.appendChild(td);
    }
    const tot = document.createElement('td'); tot.className = 'total py-1'; tr.appendChild(tot);
  });
}

function bindForm() {
  document.querySelectorAll('[data-bind]').forEach((inp) => {
    inp.addEventListener('input', () => applyValue(inp.dataset.bind, inp.value));
  });
  document.querySelectorAll('[data-check]').forEach((c) => {
    c.addEventListener('change', () => {
      /* Plano 231: DTF e FOTOLITO são EXCLUSIVOS — decisão do operador (13/08/2026):
         "nunca marco os dois juntos". Eles põem a estampa em momentos diferentes da
         esteira (fotolito depois do corte, DTF depois do arremate), então marcar os
         dois pediria duas passagens de estampa que a fábrica não faz.
         Desmarcar aqui, no clique, em vez de deixar o backend "decidir" com uma regra
         escondida (era o antigo "com ambos marcados, DTF vence") — assim o operador VÊ
         o que ficou valendo, em vez de descobrir depois pela ordem das etapas. */
      const par = { dtf: 'fotolito', fotolito: 'dtf' }[c.dataset.check];
      if (par && c.checked) {
        const outro = document.querySelector(`[data-check="${par}"]`);
        if (outro && outro.checked) { outro.checked = false; applyCheck(par, false); }
      }
      applyCheck(c.dataset.check, c.checked);
    });
  });
  document.querySelectorAll('[data-brand]').forEach((b) => {
    b.addEventListener('click', () => applyBrand(b.dataset.brand));
  });
  document.querySelectorAll('[data-prio]').forEach((b) => {
    b.addEventListener('click', () => applyPrioridade(Number(b.dataset.prio)));
  });
  document.querySelectorAll('[data-modelo]').forEach((b) => {
    b.addEventListener('click', () => applyModelo(b.dataset.modelo));
  });
  document.querySelectorAll('[data-cor-hex]').forEach((inp) => {
    inp.addEventListener('input', () => applyCor(Number(inp.dataset.corHex), { hex: inp.value }));
  });
  document.querySelectorAll('[data-cor-codigo]').forEach((inp) => {
    inp.addEventListener('input', () => applyCor(Number(inp.dataset.corCodigo), { codigo: inp.value }));
  });
  document.querySelectorAll('[data-pick]').forEach((b) => {
    b.addEventListener('click', () => document.querySelector(`[data-img="${b.dataset.pick}"]`).click());
  });
  document.querySelectorAll('[data-img]').forEach((f) => {
    f.addEventListener('change', () => { if (f.files && f.files[0]) loadImage(f.dataset.img, f.files[0]); });
  });
  document.querySelectorAll('[data-clear]').forEach((b) => {
    b.addEventListener('click', () => setImage(b.dataset.clear, null));
  });
}

// ===================== imagens (downscale p/ caber em localStorage e imprimir nítido) =====================
function loadImage(key, file) {
  const reader = new FileReader();
  reader.onload = () => {
    const img = new Image();
    img.onload = () => {
      const MAX = 1500;
      let { width: w, height: h } = img;
      const scale = Math.min(1, MAX / Math.max(w, h));
      w = Math.round(w * scale); h = Math.round(h * scale);
      const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
      cv.getContext('2d').drawImage(img, 0, 0, w, h);
      setImage(key, cv.toDataURL('image/jpeg', 0.88));
    };
    img.src = reader.result;
  };
  reader.readAsDataURL(file);
}
function setImage(key, dataUrl) {
  STATE.images[key] = dataUrl;
  const ov = $('ovimg-' + key);
  if (ov) { ov.style.backgroundImage = dataUrl ? `url('${dataUrl}')` : ''; ov.classList.toggle('filled', !!dataUrl); }
  const clr = document.querySelector(`[data-clear="${key}"]`);
  if (clr) clr.classList.toggle('hidden', !dataUrl);
  if (!dataUrl) { const f = document.querySelector(`[data-img="${key}"]`); if (f) f.value = ''; }
}

// ===================== salvar / listar / carregar =====================
const loadAll = () => { try { return JSON.parse(localStorage.getItem(LS_KEY) || '[]'); } catch { return []; } };
const saveAll = (arr) => localStorage.setItem(LS_KEY, JSON.stringify(arr));
const uid = () => 'f' + Date.now().toString(36) + Math.floor(Math.random()*1e4).toString(36);

function snapshot() {
  return JSON.parse(JSON.stringify({
    brand: STATE.brand, modelo: STATE.modelo, prioridade: STATE.prioridade,
    vals: STATE.vals, checks: STATE.checks, grade: STATE.grade,
    images: STATE.images, cores: STATE.cores,
  }));
}

// Servido via PHP com sessão (window.__CSRF presente) → salva no SERVIDOR; senão localStorage.
const SRV = !!window.__CSRF;
// editor manual de quantidade na ficha: só admin/gestor (o backend também barra)
// Plano 258: espelha o gate do back (api/ficha.php producao/ajustar: admin, gestor).
// Era ['admin','analitico'], sobra do 255.
const PODE_AJUSTAR = SRV && (temPapel('admin') || temPapel('gestor'));
const fichaTitle = (v) => (((v.cliente || '') + (v.nome ? ' · ' + v.nome : '')).trim()) || 'Sem nome';

async function srv(method, url, body) {
  const opt = { method, headers: { 'Content-Type': 'application/json' } };
  if (body) opt.body = JSON.stringify({ ...body, csrf: window.__CSRF });
  const r = await fetch(url, opt);
  if (r.status === 401) { location.href = 'login.php'; throw new Error('auth'); }
  return r.json();
}
// limit omitido → lista completa (usada pelo modal "Todas as fichas" e pela aba Produção).
async function listFichas(limit) {
  if (SRV) {
    const d = await srv('GET', 'api/ficha.php?action=list' + (limit ? '&limit=' + limit : ''));
    const items = (d.fichas || []).map((f) => ({ id: f.id, title: fichaTitle(f), ref: f.ref, prioridade: f.prioridade, status: f.status, updated_at: f.updated_at }));
    return { items, total: d.total ?? items.length };
  }
  const all = loadAll();
  const items = (limit ? all.slice(0, limit) : all).map((f) => ({ id: f.id, title: f.title, ref: f.ref, updated_at: f.savedAt }));
  return { items, total: all.length };
}
async function getFichaData(id) {
  if (SRV) { const d = await srv('GET', 'api/ficha.php?action=get&id=' + encodeURIComponent(id)); return d.ficha ? { payload: d.ficha.payload, op_url: d.ficha.op_url || null } : null; }
  const f = loadAll().find((x) => x.id === id); return f ? { payload: f.data, op_url: null } : null;
}

async function saveFicha() {
  const data = snapshot();
  if (SRV) {
    let d; try { d = await srv('POST', 'api/ficha.php', { action: 'save', id: CURRENT_ID || undefined, payload: data, prioridade: STATE.prioridade }); }
    catch (_) { return; }
    if (!d.ok) { setStatus(d.message || 'Erro ao salvar'); return; }
    CURRENT_ID = d.id;
    CURRENT_OP_URL = d.op_url || null;
    renderQR('', CURRENT_OP_URL);
  } else {
    const arr = loadAll();
    const entry = { id: CURRENT_ID || uid(), title: fichaTitle(STATE.vals), ref: STATE.vals.ref || '', savedAt: new Date().toISOString(), data };
    const i = arr.findIndex((x) => x.id === entry.id);
    if (i >= 0) arr[i] = entry; else arr.unshift(entry);
    saveAll(arr); CURRENT_ID = entry.id;
  }
  clearDraft();
  ALL_FICHAS_CACHE = null;
  renderSaved();
  setStatus('Salva ' + new Date().toLocaleString('pt-BR'));
}

// Exportar PDF: numa ficha nova ainda não salva não há id → não há link → não há
// QR. Salva primeiro (que gera o QR) e só então imprime. window.print() é síncrono.
async function exportPDF() {
  if (SRV && !CURRENT_ID) { await saveFicha(); }
  window.print();
}

async function loadFicha(id) {
  const g = await getFichaData(id);
  if (!g) return;
  const d = g.payload;
  if (!d) return;
  // Defeito relatado em 2026-08-11: clicando numa ficha salva com a aba Produção aberta,
  // a ficha era carregada em #ficha-pane — que está hidden — e nada parecia acontecer.
  // Fica aqui, e não nos dois cliques (sidebar e modal "Todas as fichas"), porque os dois
  // passam por esta função: um lugar só conserta os dois caminhos.
  setMode('ficha');
  resetState(false);
  // marca, modelo e prioridade
  applyBrand(d.brand || 'emaus');
  applyModelo(d.modelo || 'adulto');
  applyPrioridade(Number(d.prioridade) || 3);
  // valores
  Object.entries(d.vals || {}).forEach(([k, v]) => {
    const inp = document.querySelector(`[data-bind="${k}"]`);
    const isDate = EH_DATA(k);
    if (inp) inp.value = isDate ? toISO(v) : v;
    applyValue(k, isDate ? toISO(v) : v);
  });
  // checks
  Object.entries(d.checks || {}).forEach(([k, on]) => {
    const c = document.querySelector(`[data-check="${k}"]`); if (c) c.checked = !!on; applyCheck(k, !!on);
  });
  // grade
  STATE.grade = d.grade || STATE.grade;
  document.querySelectorAll('[data-grid]').forEach((inp) => {
    const [r, c] = inp.dataset.grid.split('-').map(Number);
    inp.value = (STATE.grade[r] && STATE.grade[r][c] != null) ? STATE.grade[r][c] : '';
  });
  recalcTotals();
  // cores
  (d.cores || []).forEach((c, i) => {
    if (i > 4) return;
    STATE.cores[i] = { hex: c.hex || '', codigo: c.codigo || '' };
    const h = document.querySelector(`[data-cor-hex="${i}"]`);    if (h) h.value = c.hex || '#ffffff';
    const k = document.querySelector(`[data-cor-codigo="${i}"]`); if (k) k.value = c.codigo || '';
    applyCor(i, {});
  });
  // imagens
  setImage('frente', d.images?.frente || null);
  setImage('costas', d.images?.costas || null);
  CURRENT_ID = id;
  CURRENT_OP_URL = g.op_url;
  renderQR('', CURRENT_OP_URL);
  renderSaved();
  setStatus('Ficha carregada');
}

// valor salvo já pode estar dd/mm/aaaa (overlay) — garante ISO p/ <input type=date>.
function toISO(v) { if (!v) return ''; const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(v); return m ? `${m[3]}-${m[2]}-${m[1]}` : v; }

async function deleteFicha(id, ev) {
  ev?.stopPropagation();
  if (!confirm('Excluir esta ficha salva?')) return;
  if (SRV) { try { await srv('POST', 'api/ficha.php', { action: 'delete', id }); } catch (_) { return; } }
  else saveAll(loadAll().filter((x) => x.id !== id));
  if (CURRENT_ID === id) { CURRENT_ID = null; setStatus('Nova ficha'); }
  ALL_FICHAS_CACHE = null;
  renderSaved();
}

// sidebar: só as 5 últimas (pra retocar rápido) — "Todas as fichas" abre o modal com a lista completa.
async function renderSaved() {
  let items = [], total = 0;
  try { ({ items, total } = await listFichas(5)); } catch (_) { return; }
  ['saved-list', 'saved-list-m'].forEach((id) => {
    const nav = $(id); if (!nav) return;
    nav.innerHTML = '';
    if (!items.length) { nav.innerHTML = '<p class="px-2 text-xs text-slate-500">Nenhuma ficha salva ainda.</p>'; return; }
    items.forEach((f) => {
      const row = document.createElement('div');
      row.className = 'saved-item' + (f.id === CURRENT_ID ? ' active' : '');
      row.innerHTML = `<i data-lucide="file-text" class="w-4 h-4 shrink-0"></i>
        <span class="flex-1 min-w-0 truncate">${esc(f.title)}${f.ref ? ` <span class="text-slate-500">· ${esc(f.ref)}</span>` : ''}</span>
        <button title="Excluir" class="del shrink-0 text-slate-500 hover:text-brand-red"><i data-lucide="trash-2" class="w-3.5 h-3.5"></i></button>`;
      row.addEventListener('click', () => guardLeave(() => { clearDraft(); loadFicha(f.id); }));
      row.querySelector('.del').addEventListener('click', (e) => deleteFicha(f.id, e));
      nav.appendChild(row);
    });
  });
  document.querySelectorAll('.all-fichas-label').forEach((el) => { el.textContent = `Todas as fichas (${total})`; });
  lucide.createIcons();
}

// ===================== modal "Todas as fichas" =====================
let ALL_FICHAS_CACHE = null;
let MODAL_FICHAS_SEARCH = '';

async function openFichasModal() {
  $('modal-fichas').classList.remove('hidden');
  $('modal-fichas-search').value = ''; MODAL_FICHAS_SEARCH = '';
  if (!ALL_FICHAS_CACHE) { try { ({ items: ALL_FICHAS_CACHE } = await listFichas()); } catch (_) { ALL_FICHAS_CACHE = []; } }
  renderFichasModal();
  $('modal-fichas-search').focus();
}
function closeFichasModal() { $('modal-fichas').classList.add('hidden'); }
function renderFichasModal() {
  const q = MODAL_FICHAS_SEARCH.toLowerCase();
  const items = (ALL_FICHAS_CACHE || []).filter((f) => !q || f.title.toLowerCase().includes(q) || (f.ref || '').toLowerCase().includes(q));
  const box = $('modal-fichas-list');
  box.innerHTML = items.length ? items.map((f) => {
    const [prioLabel, prioColor] = PRIO[f.prioridade] || [null, null];
    const statusTxt = f.status ? (f.status === 'concluida' ? 'concluída' : 'aberta') : '';
    const meta = [statusTxt, f.updated_at ? dmy(f.updated_at) : ''].filter(Boolean).join(' · ');
    return `<div class="saved-item" data-id="${esc(f.id)}">
      <i data-lucide="file-text" class="w-4 h-4 shrink-0"></i>
      <span class="flex-1 min-w-0 truncate">${esc(f.title)}${f.ref ? ` <span class="text-slate-500">· ${esc(f.ref)}</span>` : ''}</span>
      ${prioLabel ? `<span class="text-[10px] px-1.5 py-0.5 rounded-full shrink-0" style="background:${prioColor}0f;color:${prioColor}">${prioLabel}</span>` : ''}
      <span class="text-[10px] text-slate-500 shrink-0 whitespace-nowrap">${meta}</span>
      ${/* Plano 230: excluir também aqui, no mesmo idioma da sidebar. `fichas-del` e não
            `del` para o seletor do clique de ABRIR (que é `[data-id]` na linha de baixo)
            não capturar o botão — sem isso, clicar na lixeira abriria a ficha e apagaria
            ao mesmo tempo. O stopPropagation dentro de deleteFicha fecha o resto. */ ''}
      <button type="button" class="fichas-del shrink-0 p-1.5 rounded-lg text-slate-400 hover:text-brand-red cursor-pointer"
              data-del="${esc(f.id)}" title="Excluir esta ficha" aria-label="Excluir ${esc(f.title)}"><i data-lucide="trash-2" class="w-4 h-4"></i></button>
    </div>`;
  }).join('') : '<p class="text-xs text-slate-500 px-2">Nenhuma ficha encontrada.</p>';
  box.querySelectorAll('[data-id]').forEach((row) => row.addEventListener('click', (e) => {
    if (e.target.closest('.fichas-del')) return;      // o clique da lixeira não abre a ficha
    guardLeave(() => { clearDraft(); loadFicha(row.dataset.id); closeFichasModal(); });
  }));
  box.querySelectorAll('.fichas-del').forEach((b) => b.addEventListener('click', async (e) => {
    await deleteFicha(b.dataset.del, e);
    // a ficha saiu do banco: o cache do modal e a lista de produção precisam refletir isso
    ALL_FICHAS_CACHE = null;
    if (typeof loadProd === 'function') await loadProd();
    await openFichasModal();
  }));
  lucide.createIcons();
}

// ===================== Produção (acompanhamento por etapas) =====================
let PROD_FICHAS = [];
let PROD_FILTER = 'todas';   // todas | producao | concluidas
// ids expandidos na aba Produção (lista + acordeão, 2026-07-21): a linha abre
// as etapas SÓ daquela ficha. Set no módulo, clique alterna e re-renderiza.
const PROD_ABERTAS = new Set();
let PROD_SEARCH = '';

function setMode(mode) {
  // Este arquivo também é carregado pelo painel.php (só pelo preview da folha), onde os
  // botões de aba não existem. Sem esta guarda, chamar setMode() de lá quebraria com
  // "Cannot read properties of null" — mesma razão do guard de bootFicha(), linha ~1234.
  if (!$('mode-ficha') || !$('prod-pane')) return;
  const isProd = mode === 'prod';
  $('mode-ficha').classList.toggle('bg-brand-blue', !isProd);
  $('mode-ficha').classList.toggle('text-white', !isProd);
  $('mode-ficha').classList.toggle('text-slate-400', isProd);
  $('mode-prod').classList.toggle('bg-brand-blue', isProd);
  $('mode-prod').classList.toggle('text-white', isProd);
  $('mode-prod').classList.toggle('text-slate-400', !isProd);
  $('ficha-pane').classList.toggle('hidden', isProd);
  $('prod-pane').classList.toggle('hidden', !isProd);
  if (isProd) loadProd();
}

async function loadProd() {
  if (!SRV) { renderProdList(); return; }
  let d; try { d = await srv('GET', 'api/ficha.php?action=list'); } catch (_) { return; }
  PROD_FICHAS = d.fichas || [];
  renderProdList();
}

function ensureProdShell() {
  const pane = $('prod-pane'); if (!pane || pane.dataset.shell) return;
  pane.dataset.shell = '1';
  pane.innerHTML = `
    <div class="flex flex-wrap items-center gap-2">
      <div class="glass inline-flex max-w-full overflow-x-auto p-1 rounded-xl">
        <button type="button" data-filter="todas" class="prod-filter-btn px-3 py-1.5 text-xs rounded-lg">Todas</button>
        <button type="button" data-filter="producao" class="prod-filter-btn px-3 py-1.5 text-xs rounded-lg">Em produção</button>
        <button type="button" data-filter="concluidas" class="prod-filter-btn px-3 py-1.5 text-xs rounded-lg">Concluídas</button>
      </div>
      <input id="prod-search" class="inp flex-1 min-w-[160px] max-w-xs" placeholder="Buscar por cliente, nome ou referência..." />
    </div>
    <div id="prod-list" class="space-y-3 mt-3"></div>
  `;
  document.querySelectorAll('.prod-filter-btn').forEach((b) => {
    b.addEventListener('click', () => { PROD_FILTER = b.dataset.filter; renderProdList(); });
  });
  $('prod-search').addEventListener('input', (e) => { PROD_SEARCH = e.target.value; renderProdList(); });
}

function fmtWho(por) { return por ? esc(String(por).split('@')[0]) : ''; }

function prodCard(f) {
  const proc = f.processo || {};
  // Plano 199: as etapas dependem da ficha (Walk tem 'Pedido finalizado' + 'Envio';
  // DTF renomeia a Estamparia). `f.brand`/`f.dtf` vêm de api/ficha.php?action=list.
  const etapas = etapasDaFicha(f);
  const doneCount = etapas.filter(([k]) => proc[k]?.done).length;
  const concluida = f.status === 'concluida';
  const nextIdx = etapas.findIndex(([k]) => !proc[k]?.done);
  const [prioLabel, prioColor] = PRIO[f.prioridade] || PRIO[3];

  const steps = etapas.map(([k, label], i) => {
    const info = proc[k];
    const isDone = !!info?.done;
    const isNext = i === nextIdx && !isDone;
    const circleCls = isDone
      ? 'bg-emerald-500 border-emerald-500 text-white'
      : isNext
        ? 'border-brand-blue text-brand-blue animate-pulse ring-2 ring-brand-blue/40'
        : 'border-slate-600 text-slate-500 hover:border-slate-400';
    const icon = isDone ? '<i data-lucide="check" class="w-3.5 h-3.5"></i>' : String(i + 1);
    const who = isDone ? `<span class="text-[9px] text-slate-500 leading-tight text-center">${fmtWho(info.por)}${info.ts ? ' · ' + dmd(info.ts) : ''}</span>` : '';
    const hasObs = !!(info && info.obs);
    const edit = `<button type="button" class="prod-edit text-[9px] inline-flex items-center gap-0.5 leading-tight cursor-pointer ${hasObs ? 'text-brand-amber hover:text-amber-300' : 'text-slate-600 hover:text-slate-300'}" data-id="${esc(f.id)}" data-etapa="${k}" aria-label="Editar data e observação da etapa ${esc(label)}" title="${hasObs ? esc(info.obs) : 'Adicionar data / observação'}"><i data-lucide="${hasObs ? 'sticky-note' : 'pencil'}" class="w-2.5 h-2.5"></i>${hasObs ? 'obs' : ''}</button>`;
    const line = i < etapas.length - 1 ? `<div class="flex-1 h-0.5 mt-3.5 ${isDone ? 'bg-emerald-500/60' : 'bg-slate-700'}"></div>` : '';
    // Plano 210: quanto tinha que fazer × quanto fez, por etapa. `feito` vem do
    // api/ficha.php (action=list) e já embute a presunção "concluiu sem lançar =
    // fez o da ficha" — a mesma regra que a tela do QR usa.
    const metaEt  = Number(f.meta ?? 0);
    const feitoEt = Number(f.feito?.[k] ?? 0);
    const pecas = metaEt > 0
      ? `<span class="text-[9px] text-slate-500 tabular-nums leading-tight">${feitoEt} de ${metaEt}</span>`
      : '';
    return `<div class="flex flex-col items-center gap-1 w-16 shrink-0">
        <button type="button" class="prod-node w-7 h-7 rounded-full border-2 flex items-center justify-center text-[10px] font-bold cursor-pointer ${circleCls}" data-id="${esc(f.id)}" data-etapa="${k}" title="${esc(label)}">${icon}</button>
        <span class="text-[9px] text-slate-400 text-center leading-tight">${esc(label)}</span>
        ${pecas}
        ${who}
        ${edit}
      </div>${line}`;
  }).join('');

  // LISTA + ACORDEÃO (2026-07-21): a linha mostra o essencial; as etapas daquela ficha
  // (e só dela) abrem ao clicar. Mesmo padrão do PROC_ABERTAS/PAN_MAPA_ABERTAS: Set no
  // módulo, clique alterna e re-renderiza, listeners re-anexados.
  const aberta = PROD_ABERTAS.has(f.id);
  // fase = a última etapa marcada
  let fase = null;
  etapas.forEach(([k, label]) => { if (proc[k]?.done) fase = label; });

  const detalhe = aberta ? `
    <div class="mt-3 pt-3 border-t border-line space-y-3">
      <div class="flex items-start overflow-x-auto pb-1">${steps}</div>
      <div class="h-1 rounded-full bg-slate-700/60 overflow-hidden"><div class="h-full bg-emerald-500" style="width:${Math.round(doneCount / etapas.length * 100)}%"></div></div>
      <div class="flex flex-wrap items-center justify-between gap-2">
        <p class="text-[10px] text-slate-500">${doneCount}/${etapas.length} etapas${f.meta > 0 ? ` · meta ${f.meta} peças` : ''}</p>
        <div class="flex items-center gap-3">
          ${PODE_AJUSTAR ? `<button type="button" class="prod-ajuste text-[11px] inline-flex items-center gap-1 text-slate-400 hover:text-brand-blue cursor-pointer" data-id="${esc(f.id)}"><i data-lucide="sliders-horizontal" class="w-3 h-3"></i>Ajustar quantidade</button>` : ''}
          ${/* Plano 230: excluir a ficha daqui também. Fica DENTRO do acordeão aberto, não
                na linha fechada, de propósito: a linha inteira é o alvo de abrir/fechar, e
                uma lixeira ali seria clicada sem querer ao tentar expandir. Mesma permissão
                do ajuste (admin/analítico) — quem não pode mexer na quantidade não apaga
                a ficha inteira. */ ''}
          ${PODE_AJUSTAR ? `<button type="button" class="prod-del text-[11px] inline-flex items-center gap-1 text-slate-400 hover:text-brand-red cursor-pointer" data-id="${esc(f.id)}" title="Excluir esta ficha e os apontamentos dela"><i data-lucide="trash-2" class="w-3 h-3"></i>Excluir ficha</button>` : ''}
        </div>
      </div>
    </div>` : '';

  return `<div class="card rounded-2xl px-4 py-3${concluida ? ' opacity-60' : ''}">
    <div class="prod-toggle flex items-center gap-2.5 cursor-pointer" data-id="${esc(f.id)}" role="button" tabindex="0" aria-expanded="${aberta}" aria-label="${aberta ? 'Fechar' : 'Abrir'} as etapas de ${esc(fichaTitle(f))}">
      <i data-lucide="${aberta ? 'chevron-down' : 'chevron-right'}" class="w-4 h-4 shrink-0 text-slate-500"></i>
      <div class="min-w-0 flex-1">
        <button type="button" class="prod-peek inline-flex items-center gap-1 max-w-full text-left font-display font-semibold text-white hover:text-brand-blue hover:underline decoration-dotted underline-offset-2 cursor-pointer" data-id="${esc(f.id)}" title="Abrir a ficha">
          <i data-lucide="file-text" class="w-3.5 h-3.5 shrink-0 text-brand-blue"></i>
          <span class="truncate">${esc(fichaTitle(f))}</span>
        </button>
        <p class="text-[11px] text-slate-500 truncate">${f.ref ? esc(f.ref) + ' · ' : ''}${f.data_entrega ? 'entrega ' + dmy(f.data_entrega) : 'sem data de entrega'}${f.brand === 'walk' && f.data_envio ? ' · envio ' + dmy(f.data_envio) : ''}</p>
      </div>
      ${fase && !concluida ? `<span class="hidden sm:inline text-[10px] text-slate-400 shrink-0">${esc(fase)}</span>` : ''}
      <span class="text-[10px] text-slate-500 tabular-nums shrink-0">${doneCount}/${etapas.length}</span>
      <span class="text-[10px] px-2 py-0.5 rounded-full shrink-0" style="background:${concluida ? '#0478570f' : prioColor + '0f'};color:${concluida ? '#047857' : prioColor}">${concluida ? 'entregue ✓' : prioLabel}</span>
    </div>
    ${detalhe}
  </div>`;
}

function renderProdList() {
  const pane = $('prod-pane'); if (!pane) return;
  if (!SRV) { pane.innerHTML = '<p class="text-sm text-slate-400 py-10 text-center">Acompanhamento de produção precisa de sessão no servidor.</p>'; return; }
  ensureProdShell();
  document.querySelectorAll('.prod-filter-btn').forEach((b) => {
    const active = b.dataset.filter === PROD_FILTER;
    b.classList.toggle('bg-brand-blue', active); b.classList.toggle('text-white', active);
    b.classList.toggle('text-slate-400', !active);
  });

  let list = PROD_FICHAS.slice();
  if (PROD_FILTER === 'producao') list = list.filter((f) => f.status !== 'concluida');
  if (PROD_FILTER === 'concluidas') list = list.filter((f) => f.status === 'concluida');
  if (PROD_SEARCH) {
    const q = PROD_SEARCH.toLowerCase();
    list = list.filter((f) => fichaTitle(f).toLowerCase().includes(q) || (f.ref || '').toLowerCase().includes(q));
  }
  // ENTREGA manda, prioridade desempata — decisão do operador 2026-08-11, a mesma que o
  // plano 213 aplicou no servidor para o kanban e a lista "Pedidos em aberto". Antes era
  // prioridade → updated_at, e uma ficha Normal já atrasada afundava na lista.
  // Aberta antes de concluída continua sendo o primeiro critério: é outro eixo (o que
  // ainda dá trabalho vem primeiro), não prioridade.
  // ⚠️ Ficha sem data de entrega vai para o fim (sentinela '9999-99-99', mesmo formato das
  // datas reais para o comparador de string funcionar). Mesma consequência aceita do 213.
  list.sort((a, b) => {
    const aOpen = a.status !== 'concluida', bOpen = b.status !== 'concluida';
    if (aOpen !== bOpen) return aOpen ? -1 : 1;
    const ea = a.data_entrega || '9999-99-99', eb = b.data_entrega || '9999-99-99';
    if (ea !== eb) return ea < eb ? -1 : 1;
    if (a.prioridade !== b.prioridade) return a.prioridade - b.prioridade;
    return (b.updated_at || '').localeCompare(a.updated_at || '');
  });

  $('prod-list').innerHTML = list.length ? list.map(prodCard).join('') : '<p class="text-sm text-slate-500 text-center py-10">Nenhuma ficha encontrada.</p>';
  document.querySelectorAll('.prod-node').forEach((btn) => {
    btn.addEventListener('click', () => onNodeClick(btn.dataset.id, btn.dataset.etapa));
  });
  document.querySelectorAll('.prod-peek').forEach((btn) => {
    // o botão vive dentro da linha que abre/fecha → sem stopPropagation o clique
    // no nome abriria o preview E alternaria o acordeão ao mesmo tempo
    btn.addEventListener('click', (e) => { e.stopPropagation(); openPeek(btn.dataset.id); });
  });
  document.querySelectorAll('.prod-toggle').forEach((row) => {
    const alterna = () => {
      const id = row.dataset.id;
      if (PROD_ABERTAS.has(id)) PROD_ABERTAS.delete(id); else PROD_ABERTAS.add(id);
      renderProdList();
    };
    row.addEventListener('click', alterna);
    row.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); alterna(); }
    });
  });
  document.querySelectorAll('.prod-edit').forEach((btn) => {
    btn.addEventListener('click', () => openEtapaModal(btn.dataset.id, btn.dataset.etapa));
  });
  document.querySelectorAll('.prod-ajuste').forEach((btn) => {
    btn.addEventListener('click', () => openAjusteModal(btn.dataset.id));
  });
  // Plano 230: excluir da aba Produção. Recarrega a lista do servidor em vez de tirar a
  // linha do array em memória — a ficha sai de VÁRIAS listas (produção, sidebar, modal,
  // kanban) e recarregar é o que garante que nenhuma delas fique com um fantasma.
  document.querySelectorAll('.prod-del').forEach((btn) => {
    btn.addEventListener('click', async (e) => {
      await deleteFicha(btn.dataset.id, e);
      ALL_FICHAS_CACHE = null;
      await loadProd();
      renderProdList();
    });
  });
  lucide.createIcons();
  updateProdCount();
}

function updateProdCount() {
  const n = PROD_FICHAS.filter((f) => f.status !== 'concluida').length;
  const el = $('mode-prod-count');
  if (el) el.textContent = PROD_FICHAS.length ? `(${n})` : '';
}

// marca/desmarca um nó de etapa: otimista, reversível — sem confirm(). `done` é
// explícito (Plano 210): MARCAR passa pela caixa de conclusão antes de chamar isto;
// DESMARCAR chama direto, em um clique.
async function toggleEtapa(id, etapa, done) {
  const f = PROD_FICHAS.find((x) => x.id === id); if (!f) return;
  const snap = JSON.parse(JSON.stringify(f.processo || {}));

  f.processo = f.processo || {};
  const prevObs = f.processo[etapa] && f.processo[etapa].obs;
  if (done) {
    f.processo[etapa] = { done: true, ts: new Date().toISOString(), por: window.__USER?.name || window.__USER?.email || '' };
    if (prevObs) f.processo[etapa].obs = prevObs;
  } else if (prevObs) {
    f.processo[etapa] = { obs: prevObs };
  } else {
    delete f.processo[etapa];
  }
  f.status = statusDaFicha(f, f.processo);
  renderProdList();

  try {
    const d = await srv('POST', 'api/ficha.php', { action: 'processo', id, etapa, done });
    if (!d.ok) throw new Error(d.message || 'erro');
    f.processo = d.processo; f.status = d.status;
    // Plano 210: a presunção do servidor muda `feito`/`apontado` (some ao desmarcar,
    // aparece ao marcar) e o front só tem o que veio no último action=list. Recarrega
    // pra não deixar o card com o "X de Y" velho até a próxima troca de aba.
    await loadProd();
    return;
  } catch (_) {
    f.processo = snap;
    f.status = statusDaFicha(f, f.processo);
    setStatus('Erro ao atualizar etapa.');
  }
  renderProdList();
}

// Plano 210: MARCAR passa pela caixa (mostra meta × feito e aceita o número).
// DESMARCAR continua em um clique — é o desfazer.
// Quem não pode lançar quantidade (PODE_AJUSTAR, :474) segue no clique único de
// sempre: a presunção do servidor conta a ficha por ele.
function onNodeClick(id, etapa) {
  const f = PROD_FICHAS.find((x) => x.id === id); if (!f) return;
  if (f.processo?.[etapa]?.done) return toggleEtapa(id, etapa, false);
  if (!PODE_AJUSTAR)             return toggleEtapa(id, etapa, true);
  openConcluirModal(id, etapa);
}

// ---- preview read-only (Plano 054): pinta um payload salvo numa folha própria
// (#pk-sheet), sem mexer no STATE/editor. Reusa VALUES/CHECKS/GRID/… (módulo). ----
let PEEK_BUILT = false;
function buildPeekOverlay() {
  if (PEEK_BUILT) return;
  buildOverlay($('pk-sheet'), 'pk-', false);
  PEEK_BUILT = true;
}
function setPeekImage(pfx, key, dataUrl) {
  const ov = $(pfx + 'ovimg-' + key);
  if (ov) { ov.style.backgroundImage = dataUrl ? `url('${dataUrl}')` : ''; ov.classList.toggle('filled', !!dataUrl); }
}
function paintSheet(pfx, d) {
  d = d || {};
  const g = (id) => $(pfx + id);
  // Plano 054: limpa tudo antes de pintar — o overlay do #pk-sheet é construído
  // uma vez (PEEK_BUILT) e reusado a cada openPeek; sem isso, campos ausentes no
  // payload atual retêm o valor do preview anterior (vals/checks/cores).
  Object.keys(VALUES).forEach((k) => { const el = g('ov-' + k); if (el) el.textContent = ''; });
  Object.keys(CHECKS).forEach((k) => { const x = g('ovx-' + k); if (x) x.classList.remove('on'); });
  [0, 1, 2, 3, 4].forEach((i) => {
    const circ = g('ovcor-' + i); if (circ) { circ.style.background = '#fff'; circ.classList.add('empty'); }
    const cod  = g('ovcod-' + i); if (cod) cod.textContent = '';
  });
  const src = LOGO_SRC[d.brand] || LOGO_SRC.emaus;
  ['header', 'tagless'].forEach((k) => { const el = g('ovlogo-' + k); if (el) el.style.backgroundImage = `url('${src}')`; });
  layoutGrade(d.modelo || 'adulto', pfx);
  setPlate(pfx, d.modelo || 'adulto');
  const sizes = SIZE_SETS[d.modelo] || SIZE_SETS.adulto;
  sizes.forEach((s, c) => { const el = g('ovsize-' + c); if (el) el.textContent = s; });
  Object.entries(d.vals || {}).forEach(([k, v]) => {
    const el = g('ov-' + k);
    if (!el) return;
    if (k === 'data_envio')                    el.textContent = textoDataEnvio(d.brand, v);
    else if (k === 'data' || k === 'data_entrega') el.textContent = fmtDate(v);
    else                                        el.textContent = v;
  });
  Object.entries(d.checks || {}).forEach(([k, on]) => { const x = g('ovx-' + k); if (x) x.classList.toggle('on', !!on); });
  const grade = d.grade || [[], []];
  for (let r = 0; r < GRID.rows; r++) {
    let sum = 0, any = false;
    for (let c = 0; c < colsDo(d.modelo || 'adulto'); c++) {
      const n = grade[r] ? grade[r][c] : null;
      if (n != null && n !== '') { sum += Number(n) || 0; any = true; }
      const cell = g(`ovg-${r}-${c}`); if (cell) cell.textContent = (n != null && n !== '') ? n : '';
    }
    const tot = g('ov-total' + (r + 1)); if (tot) tot.textContent = any ? String(sum) : '';
  }
  (d.cores || []).forEach((c, i) => {
    if (i > 4) return;
    const circ = g('ovcor-' + i);
    if (circ) { const has = !!c.hex; circ.style.background = has ? c.hex : '#fff'; circ.classList.toggle('empty', !has); }
    const cod = g('ovcod-' + i); if (cod) cod.textContent = c.codigo || '';
  });
  setPeekImage(pfx, 'frente', d.images && d.images.frente || null);
  setPeekImage(pfx, 'costas', d.images && d.images.costas || null);
  const pr = Number(d.prioridade) || 3;
  const ov = g('ov-prio');
  if (ov) ov.innerHTML = (pr === 1 || pr === 2)
    ? `<span style="color:${PRIO[pr][1]};margin-right:0.5cqw">●</span>PRIORIDADE: ${PRIO[pr][0].toUpperCase()}`
    : '';
}

// abre o popup com a folha A4 da ficha salva (read-only), sem sair da aba Produção.
// `rotulo` (opcional) = {titulo, meta} — usado pelo Painel Geral, que carrega este
// arquivo só pelo preview e NÃO tem o PROD_FICHAS (que só o loadProd() da ficha enche).
async function openPeek(id, rotulo) {
  const f = PROD_FICHAS.find((x) => x.id === id);
  $('modal-peek-title').textContent = (rotulo && rotulo.titulo) || (f ? fichaTitle(f) : 'Ficha');
  $('modal-peek-meta').textContent = (rotulo && rotulo.meta) || (f
    ? [f.ref, f.data_entrega ? 'entrega ' + dmy(f.data_entrega) : ''].filter(Boolean).join(' · ')
    : '');
  $('modal-peek').classList.remove('hidden');           // remove ANTES de construir (container-type:size precisa de layout)
  const wrap = $('modal-peek-sheet-wrap'); if (wrap) wrap.classList.add('opacity-40');
  let peek = null;
  try { peek = await getFichaData(id); } catch (_) { /* deixa a folha vazia */ }
  buildPeekOverlay();
  paintSheet('pk-', peek?.payload || {});
  renderQR('pk-', peek?.op_url || null);
  if (wrap) wrap.classList.remove('opacity-40');
  lucide.createIcons();
}
function closePeek() { $('modal-peek').classList.add('hidden'); }

// ---- popover de etapa (Plano 054): data editável (só se concluída) + observação ----
let ETAPA_EDIT = null;   // { id, etapa }
function openEtapaModal(id, etapa) {
  const f = PROD_FICHAS.find((x) => x.id === id); if (!f) return;
  const info = (f.processo || {})[etapa] || {};
  const label = (etapasDaFicha(f).find(([k]) => k === etapa) || [null, etapa])[1];
  const done = !!info.done;
  ETAPA_EDIT = { id, etapa };
  $('modal-etapa-title').textContent = label;
  $('modal-etapa-datewrap').classList.toggle('hidden', !done);
  $('modal-etapa-date').value = done ? String(info.ts || '').slice(0, 10) : '';
  $('modal-etapa-hint').textContent = done ? '' : 'Marque a etapa como concluída para poder datar.';
  $('modal-etapa-obs').value = info.obs || '';
  $('modal-etapa').classList.remove('hidden');
  lucide.createIcons();
  $('modal-etapa-obs').focus();
}
function closeEtapaModal() { $('modal-etapa').classList.add('hidden'); ETAPA_EDIT = null; }

// ---- caixa de conclusão (Plano 210): MARCAR passa por aqui — mostra meta × já
// feito e aceita o número, pré-preenchido com a meta. Só quem tem PODE_AJUSTAR
// (onNodeClick) chega até aqui; os demais seguem no clique único de sempre. ----
let CONCLUIR = null;   // { id, etapa, apontado, meta }
function openConcluirModal(id, etapa) {
  const f = PROD_FICHAS.find((x) => x.id === id); if (!f) return;
  const label = (etapasDaFicha(f).find(([k]) => k === etapa) || [null, etapa])[1];
  const meta = Number(f.meta ?? 0);
  const feito = Number(f.feito?.[etapa] ?? 0);
  CONCLUIR = { id, etapa, apontado: Number(f.apontado?.[etapa] ?? 0), meta };
  $('modal-concluir-title').textContent = `${label} — ${fichaTitle(f)}`;
  $('modal-concluir-hint').textContent = meta > 0 ? `meta ${meta} · já feito ${feito}` : '';
  $('modal-concluir-msg').classList.add('hidden');
  // sem meta não há o que presumir nem o que pré-preencher: a caixa vira só confirmação.
  const qtdWrap = $('modal-concluir-qtd').closest('div');
  if (meta > 0) {
    if (qtdWrap) qtdWrap.classList.remove('hidden');
    $('modal-concluir-qtd').value = String(meta);
  } else if (qtdWrap) {
    qtdWrap.classList.add('hidden');
  }
  $('modal-concluir').classList.remove('hidden');
  lucide.createIcons();
}
function closeConcluirModal() { $('modal-concluir').classList.add('hidden'); CONCLUIR = null; }
async function saveConcluirModal() {
  if (!CONCLUIR) return;
  // O campo é o TOTAL que a etapa passa a ter (absoluto), igual à tela do QR
  // (web/op.php lerQtd()/delta()). Grava só a DIFERENÇA contra o APONTADO CRU —
  // nunca contra o `feito`, que já embute a presunção: usar o presumido como base
  // somaria em cima do que existe e o total dobraria (furo do commit 30bbfcd).
  const { id, etapa, apontado, meta } = CONCLUIR;
  const alvo  = parseInt($('modal-concluir-qtd').value, 10);
  const delta = (meta > 0 && Number.isFinite(alvo) && alvo >= 0) ? alvo - apontado : 0;

  // ⚠️ Reduzir não é suportado por esta caixa: o delta iria para o balde -1, e o piso 0
  // por tamanho de api/ficha.php clampa — a tela mostraria um número e o banco outro.
  // Para baixar, use "Ajustar quantidade" (#modal-ajuste), que edita por tamanho.
  if (delta < 0) {
    const msgEl = $('modal-concluir-msg');
    msgEl.textContent = 'Para reduzir, use "Ajustar quantidade" — esta caixa só soma.';
    msgEl.className = 'text-sm text-brand-amber';
    msgEl.classList.remove('hidden');
    return;
  }

  // 1) marca a etapa, reusando o caminho otimista com rollback (já recarrega ao final)
  await toggleEtapa(id, etapa, true);

  // 2) grava a diferença só se houver. Sem diferença, a presunção do servidor cobre.
  if (delta !== 0) {
    const d = await srv('POST', 'api/ficha.php',
      { action: 'ajustar', id, etapa, ajustes: { '-1': delta }, obs: 'concluído na ficha' });
    // ⚠️ Falhar aqui em silêncio é PIOR que o estado de hoje: a etapa fica marcada, o
    // número não entra, e a presunção passa a reportar a META mesmo que o operador
    // tenha digitado outro valor. O sistema mentiria com confiança.
    if (!d || d.ok === false) {
      setStatus('Etapa marcada, mas a quantidade NÃO foi gravada' + (d && d.message ? ': ' + d.message : '.'));
    }
    await loadProd();   // toggleEtapa já recarregou, mas o delta muda o número de novo
  }
  closeConcluirModal();
}

// ---- editor manual de quantidade (só admin/analítico) ----
let AJUSTE = null;   // { id, modelo, produzido:{etapa:{tamanho:total}}, grade, processo, meta }
async function openAjusteModal(id) {
  const f = PROD_FICHAS.find((x) => x.id === id); if (!f) return;
  $('modal-ajuste-title').textContent = 'Ajustar — ' + fichaTitle(f);
  $('modal-ajuste-msg').classList.add('hidden');
  $('modal-ajuste-obs').value = '';
  $('modal-ajuste-etapa').innerHTML = etapasDaFicha(f).map(([k, label]) => `<option value="${k}">${esc(label)}</option>`).join('');
  $('modal-ajuste-grid').innerHTML = '<p class="text-sm text-slate-500 py-2">Carregando…</p>';
  $('modal-ajuste').classList.remove('hidden');
  lucide.createIcons();
  let d;
  try { d = await srv('GET', 'api/ficha.php?action=producao&id=' + encodeURIComponent(id)); }
  catch (_) { d = null; }
  if (!d || d.ok === false) { $('modal-ajuste-grid').innerHTML = `<p class="text-sm text-brand-red py-2">${esc((d && d.message) || 'Erro ao carregar.')}</p>`; return; }
  // Plano 216: `grade`/`processo`/`meta` entram para o modal conseguir mostrar o número
  // presumido (etapa concluída à mão sem lançar tamanho). `f` vem de PROD_FICHAS, que é a
  // resposta de action=list — ela já traz processo e meta.
  AJUSTE = { id, modelo: d.modelo || 'adulto', produzido: d.produzido || {},
             grade: d.grade || [], processo: f.processo || {}, meta: Number(f.meta || 0) };
  renderAjusteGrid();
}
/** meta por tamanho: soma as LINHAS da grade na mesma coluna (mesma conta do QR). */
function ajusteMetaTams(sizes) {
  return sizes.map((_, c) =>
    (AJUSTE.grade || []).reduce((s, linha) => s + Number((linha || {})[c] ?? 0), 0));
}

/** Etapa CONCLUÍDA sem nenhum tamanho lançado = fez o que a ficha pede.
    ⚠️ TRIGÊMEA de conta_da_etapa() em web/inc/etapas.php (PHP, por totais) e de
    presumido() em web/op.php (JS, por tamanho). As três têm que concordar — se
    divergirem, é bug. Mudou aqui, confira nas outras duas.
    (Sem número de linha de propósito: o plano 215 desloca as linhas de op.php.) */
function ajustePresumido(etapa, sizes) {
  const prod = AJUSTE.produzido[etapa] || {};
  const porTam = sizes.reduce((s, _, c) => s + Number(prod[c] || 0), 0);
  return porTam === 0 && !!AJUSTE.processo?.[etapa]?.done
      && ajusteMetaTams(sizes).some((n) => n > 0);
}

function renderAjusteGrid() {
  if (!AJUSTE) return;
  const etapa = $('modal-ajuste-etapa').value;
  const sizes = SIZE_SETS[AJUSTE.modelo] || SIZE_SETS.adulto;
  const prod  = AJUSTE.produzido[etapa] || {};
  const presumido = ajustePresumido(etapa, sizes);
  const metaTams  = ajusteMetaTams(sizes);

  // Plano 216: o campo passou a ser o NÚMERO, não o quanto somar. `data-salvo` guarda o que
  // está GRAVADO (base do delta no salvamento); o `value` é o que a tela CONTA — que difere
  // do gravado exatamente no caso presumido. Mesmo desenho da tela do QR (web/op.php:275-296).
  const linha = (rot, c, hint, opts = {}) => {
    const salvo = Number(prod[c] || 0);
    const mostra = opts.mostra ?? salvo;
    return `<div class="flex items-center gap-3">
      <span class="w-20 shrink-0 text-sm font-semibold text-slate-300">${esc(rot)}</span>
      <input type="number" inputmode="numeric" min="0" step="1" class="inp aj-inp" data-c="${c}"
             data-salvo="${salvo}" data-mostra="${mostra}" value="${mostra}"
             ${opts.disabled ? 'disabled' : ''}
             aria-label="Quantidade em ${esc(hint || rot)}" />
    </div>`;
  };

  const aviso = presumido
    ? `<p class="text-[11px] text-brand-amber pb-1">Etapa concluída sem lançar tamanho — estamos
       contando a grade da ficha (${nf(AJUSTE.meta)} peças) como feita, e é ela que aparece abaixo.
       Se você salvar, esses números passam a valer no lugar da ficha: confira TODOS os tamanhos,
       não só o que você quer mudar. O "Total (QR)" é zerado junto, para não contar duas vezes.</p>`
    : '';

  $('modal-ajuste-grid').innerHTML = aviso
    // -1 = o balde "total sem tamanho" do QR antigo (2026-07-21 a 2026-08-10). Fica em cima e
    // separado, senão o admin não consegue corrigir aquele lançamento. Com a presunção em pé
    // ele é somente-leitura: editá-lo junto com a materialização daria dupla contagem.
    + linha('Total (QR)', -1, 'o total lançado pelo QR', { disabled: presumido })
    + '<p class="text-[11px] text-slate-500 pt-1">abaixo, por tamanho (escreva o total que a etapa passa a ter):</p>'
    + sizes.map((rot, c) => linha(rot, c, 'tamanho ' + rot,
        presumido ? { mostra: metaTams[c] } : {})).join('');
}
function closeAjusteModal() { $('modal-ajuste').classList.add('hidden'); AJUSTE = null; }
async function saveAjuste() {
  if (!AJUSTE) return;
  const etapa = $('modal-ajuste-etapa').value;
  const sizes = SIZE_SETS[AJUSTE.modelo] || SIZE_SETS.adulto;
  const presumido = ajustePresumido(etapa, sizes);
  const campos = [...document.querySelectorAll('.aj-inp')];

  // "mudou" se mede contra o que a tela MOSTRAVA, não contra o gravado: com a presunção em
  // pé os dois diferem, e comparar com o gravado acusaria mudança em campo que ninguém tocou.
  const mudou = campos.some((i) => {
    const n = parseInt(i.value, 10);
    return Number.isFinite(n) && n !== Number(i.dataset.mostra);
  });

  const msg = $('modal-ajuste-msg');
  msg.classList.remove('hidden');
  if (!mudou) { msg.textContent = 'Nada mudou — escreva o número novo em algum tamanho.'; msg.className = 'text-sm text-brand-amber'; return; }

  const ajustes = {};
  campos.forEach((i) => {
    const n = parseInt(i.value, 10);
    if (!Number.isFinite(n) || n < 0) return;
    // o servidor continua recebendo DELTA (piso 0, validação e append-only do histórico
    // vivem lá) — a conversão é aqui, igual à tela do QR (web/op.php deltaTams()).
    const delta = n - Number(i.dataset.salvo);
    if (delta !== 0) ajustes[i.dataset.c] = delta;
  });

  // ⚠️ MATERIALIZAÇÃO. Com a presunção em pé, gravar só o tamanho que o operador mexeu
  // derruba a presunção (por_tam deixa de ser 0) e TODOS os outros tamanhos passam a valer
  // 0: a ficha cairia de "21 de 21" para "3 de 21", em todas as telas, sem erro nenhum.
  // Então gravamos a grade INTEIRA que a tela mostrava, e zeramos o balde -1 junto — senão
  // conta_da_etapa() somaria o resíduo por cima e o número CRESCERIA sozinho.
  if (presumido) {
    campos.forEach((i) => {
      const c = i.dataset.c;
      if (c === '-1') return;
      const n = parseInt(i.value, 10);
      if (Number.isFinite(n) && n > 0) ajustes[c] = n - Number(i.dataset.salvo);
    });
    const resto = Number((AJUSTE.produzido[etapa] || {})['-1'] || 0);
    if (resto > 0) ajustes['-1'] = -resto;
  }

  if (!Object.keys(ajustes).length) { msg.textContent = 'Nada para ajustar.'; msg.className = 'text-sm text-brand-amber'; return; }
  $('modal-ajuste-save').disabled = true;
  let d;
  try { d = await srv('POST', 'api/ficha.php', { action: 'ajustar', id: AJUSTE.id, etapa, ajustes, obs: $('modal-ajuste-obs').value }); }
  catch (_) { d = null; }
  $('modal-ajuste-save').disabled = false;
  if (!d || d.ok === false) { msg.textContent = (d && d.message) || 'Erro ao salvar.'; msg.className = 'text-sm text-brand-red'; return; }
  AJUSTE.produzido[etapa] = d.totais || {};
  renderAjusteGrid();   // repinta com os valores novos (não limpe os campos: eles são o número)
  msg.textContent = `${d.aplicados} ajuste${d.aplicados === 1 ? '' : 's'} salvo${d.aplicados === 1 ? '' : 's'} — registrado no seu nome. O dashboard já reflete.`;
  msg.className = 'text-sm text-emerald-400';
}
async function saveEtapaModal() {
  if (!ETAPA_EDIT) return;
  const { id, etapa } = ETAPA_EDIT;
  const f = PROD_FICHAS.find((x) => x.id === id); if (!f) { closeEtapaModal(); return; }
  const done = !!(f.processo && f.processo[etapa] && f.processo[etapa].done);
  const body = { action: 'etapa_meta', id, etapa, texto: $('modal-etapa-obs').value };
  if (done) body.data = $('modal-etapa-date').value;
  try {
    const d = await srv('POST', 'api/ficha.php', body);
    if (!d.ok) throw new Error(d.message || 'erro');
    f.processo = d.processo; f.status = d.status;
    closeEtapaModal();
    renderProdList();
  } catch (e) {
    setStatus('Erro ao salvar a etapa.' + (e && e.message ? ' (' + e.message + ')' : ''));
  }
}

// ===================== nova ficha / reset =====================
function resetState(clearInputs = true) {
  STATE.brand = 'emaus'; STATE.modelo = 'adulto'; STATE.prioridade = 3;
  STATE.vals = {}; STATE.checks = {};
  STATE.grade = [Array(GRID_MAXCOLS).fill(null), Array(GRID_MAXCOLS).fill(null)];
  STATE.images = { frente:null, costas:null };
  STATE.cores = freshCores();
  document.querySelectorAll('.ov').forEach((e) => { if (!e.classList.contains('ov-img')) e.textContent = ''; });
  document.querySelectorAll('.ov-x').forEach((e) => e.classList.remove('on'));
  setImage('frente', null); setImage('costas', null);
  [0,1,2,3,4].forEach((i) => applyCor(i, {}));   // limpa círculos + código
  // Limpar os CAMPOS é incondicional desde 2026-08-11. Antes ficava inteiro dentro do
  // `if (clearInputs)`, e quem chama com `false` (loadFicha e applyPayload) repovoa só as
  // chaves PRESENTES no payload — então uma ficha sem `ref` herdava o `ref` da ficha
  // anterior no input. O papel saía certo (os `.ov` são limpos acima), só o formulário
  // mentia. Valia para os 10 campos com data-bind, inclusive `data_entrega`.
  document.querySelectorAll('[data-bind]').forEach((i) => i.value = '');
  document.querySelectorAll('[data-check]').forEach((c) => c.checked = false);
  document.querySelectorAll('[data-grid]').forEach((i) => i.value = '');
  document.querySelectorAll('[data-cor-hex]').forEach((i) => i.value = '#ffffff');
  document.querySelectorAll('[data-cor-codigo]').forEach((i) => i.value = '');
  if (clearInputs) {
    // só a ficha NOVA volta aos padrões e preenche a data de hoje; quem está carregando
    // uma ficha salva define marca/modelo/prioridade/data logo em seguida, com os valores dela.
    applyBrand('emaus'); applyModelo('adulto'); applyPrioridade(3);
    fillToday();
  }
  recalcTotals();
}
function newFicha() { resetState(true); CURRENT_ID = null; CURRENT_OP_URL = null; renderQR('', null); renderSaved(); setStatus('Nova ficha'); }

const setStatus = (t) => { const s = $('ficha-status'); if (s) s.textContent = t; };

// data = dia em que a ficha está sendo feita (auto-preenche hoje, editável)
function fillToday() {
  const today = new Date().toISOString().slice(0, 10);
  const di = document.querySelector('[data-bind="data"]');
  if (di) { di.value = today; applyValue('data', today); }
}

// ===================== boot =====================
// Renomeado de `boot` em 2026-07-21: o painel.php passou a carregar este arquivo
// (para reusar o PREVIEW da ficha) e o app-painel.js também declara `boot` —
// duas declarações no escopo global se sobrescreveriam silenciosamente.
// A guarda abaixo garante que, fora da página da ficha, nada aqui roda.
function bootFicha() {
  if (!$('sheet')) return;   // não estamos na Ficha Técnica (ex.: Painel Geral)
  buildOverlay();
  buildGradeForm();
  bindForm();
  applyBrand('emaus');
  applyModelo('adulto');
  applyPrioridade(3);
  fillToday();
  recalcTotals();
  renderSaved();

  // Plano 263: ações moram no topo em toda largura; a sidebar ficou só com Páginas + Fichas salvas.
  ['btn-new', 'btn-new-m'].forEach((id) => $(id) && $(id).addEventListener('click', () => guardLeave(() => { clearDraft(); newFicha(); })));
  ['btn-save', 'btn-save-m'].forEach((id) => $(id) && $(id).addEventListener('click', saveFicha));   // -m = barra do rodapé no telefone (04/09)
  ['btn-pdf', 'btn-pdf-m'].forEach((id) => $(id) && $(id).addEventListener('click', exportPDF));

  // Plano 263: "Caber na tela" (padrão) × "Largura cheia"; a escolha fica no navegador.
  const pane = $('preview-pane'), fitBtn = $('btn-fit');
  const syncFit = () => { const on = pane.classList.contains('fit');
    // o rótulo é a AÇÃO do clique, não o estado atual (o operador leu ao contrário, 03/09)
    $('btn-fit-label').textContent = on ? 'Largura cheia' : 'Caber na tela';
    fitBtn.querySelector('i,svg').outerHTML = `<i data-lucide="${on ? 'maximize-2' : 'minimize-2'}" class="w-3 h-3"></i>`;
    lucide.createIcons(); };
  if (pane && fitBtn) {
    try { if (localStorage.getItem('ficha:fit') === '1') pane.classList.add('fit'); } catch (_) {}   // padrão = largura cheia (03/09)
    fitBtn.addEventListener('click', () => { const on = pane.classList.toggle('fit');
      try { localStorage.setItem('ficha:fit', on ? '1' : '0'); } catch (_) {}
      syncFit(); });
    syncFit();
  }
  $('mode-ficha') && $('mode-ficha').addEventListener('click', () => setMode('ficha'));
  $('mode-prod')  && $('mode-prod').addEventListener('click', () => setMode('prod'));
  loadProd();   // pré-carrega p/ o contador "Produção (N)" aparecer sem precisar trocar de aba

  $('btn-all-fichas')      && $('btn-all-fichas').addEventListener('click', openFichasModal);
  $('btn-all-fichas-m')    && $('btn-all-fichas-m').addEventListener('click', openFichasModal);
  $('modal-fichas-close')  && $('modal-fichas-close').addEventListener('click', closeFichasModal);
  $('modal-fichas-bg')     && $('modal-fichas-bg').addEventListener('click', closeFichasModal);
  $('modal-peek-close') && $('modal-peek-close').addEventListener('click', closePeek);
  $('modal-peek-bg')    && $('modal-peek-bg').addEventListener('click', closePeek);
  $('modal-etapa-close')  && $('modal-etapa-close').addEventListener('click', closeEtapaModal);
  $('modal-etapa-bg')     && $('modal-etapa-bg').addEventListener('click', closeEtapaModal);
  $('modal-etapa-cancel') && $('modal-etapa-cancel').addEventListener('click', closeEtapaModal);
  $('modal-etapa-save')   && $('modal-etapa-save').addEventListener('click', saveEtapaModal);
  $('modal-concluir-close')  && $('modal-concluir-close').addEventListener('click', closeConcluirModal);
  $('modal-concluir-bg')     && $('modal-concluir-bg').addEventListener('click', closeConcluirModal);
  $('modal-concluir-cancel') && $('modal-concluir-cancel').addEventListener('click', closeConcluirModal);
  $('modal-concluir-ok')     && $('modal-concluir-ok').addEventListener('click', saveConcluirModal);
  $('modal-ajuste-close')  && $('modal-ajuste-close').addEventListener('click', closeAjusteModal);
  $('modal-ajuste-bg')     && $('modal-ajuste-bg').addEventListener('click', closeAjusteModal);
  $('modal-ajuste-cancel') && $('modal-ajuste-cancel').addEventListener('click', closeAjusteModal);
  $('modal-ajuste-save')   && $('modal-ajuste-save').addEventListener('click', saveAjuste);
  $('modal-ajuste-etapa')  && $('modal-ajuste-etapa').addEventListener('change', renderAjusteGrid);
  $('modal-fichas-search') && $('modal-fichas-search').addEventListener('input', (e) => { MODAL_FICHAS_SEARCH = e.target.value; renderFichasModal(); });

  // Plano 106: marca "sujo" em qualquer interação no formulário
  const fp = $('form-pane');
  if (fp) { ['input', 'change', 'click'].forEach((ev) => fp.addEventListener(ev, markDirty)); }

  window.addEventListener('beforeunload', (e) => { if (DIRTY) { e.preventDefault(); e.returnValue = ''; } });

  $('modal-leave-save')    && $('modal-leave-save').addEventListener('click', async () => { await saveFicha(); closeLeave(); const fn = LEAVE_PROCEED; LEAVE_PROCEED = null; fn && fn(); });
  $('modal-leave-discard') && $('modal-leave-discard').addEventListener('click', () => { clearDraft(); closeLeave(); const fn = LEAVE_PROCEED; LEAVE_PROCEED = null; fn && fn(); });
  $('modal-leave-cancel')  && $('modal-leave-cancel').addEventListener('click', () => { closeLeave(); LEAVE_PROCEED = null; });
  $('modal-leave-bg')      && $('modal-leave-bg').addEventListener('click', () => { closeLeave(); LEAVE_PROCEED = null; });

  // shell compartilhado
  buildTopNav('ficha');
  bindShellControls();
  applyTheme(currentTheme(), false);
  lucide.createIcons();

  BOOTED = true;

  /* Plano 232: `ficha.php?id=<id>` abre DIRETO naquela ficha, na aba Produção e com o
     acordeão dela expandido — pronta para editar as etapas.
     É o destino do link "Abrir na Ficha Técnica para editar" do popup do kanban: antes
     ele levava para a tela em branco, e o operador tinha de trocar de aba e procurar a
     ficha na lista de 32. Clicar em "editar" e cair em "Nova ficha" é o oposto do que o
     link promete.
     Vem ANTES de offerRestore() de propósito: quem chegou por link pediu uma ficha
     específica, e a caixa de "restaurar rascunho" por cima disso seria ruído. */
  const idDaUrl = new URLSearchParams(location.search).get('id');
  if (idDaUrl) {
    clearDraft();                       // o link manda mais que o rascunho pendente
    PROD_ABERTAS.add(idDaUrl);          // o acordeão daquela ficha já aberto
    /* A ORDEM aqui é o detalhe: `loadFicha()` termina chamando setMode('ficha') para
       mostrar o formulário que acabou de preencher. Chamar setMode('prod') ANTES dele
       não adianta — o load desfaz. Então a ficha é carregada primeiro (fica pronta para
       quem trocar de aba) e a Produção é escolhida DEPOIS, que é o que o link promete:
       cair onde se editam as etapas. Pego em navegador: com a ordem invertida, o link
       abria o formulário. */
    loadFicha(idDaUrl)
      .catch(() => {})
      .then(() => { setMode('prod'); return loadProd(); })
      .then(renderProdList)
      .catch(() => {});
    // tira o ?id= da barra: recarregar a página não deve reabrir a mesma ficha por cima
    // do que a pessoa estiver fazendo.
    history.replaceState(null, '', location.pathname);
    return;
  }

  offerRestore();
}
document.addEventListener('DOMContentLoaded', bootFicha);
