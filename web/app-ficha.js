/* app-ficha.js — Ficha de Produção (Emaús / Walk), arte v3.
   A folha A4 usa a PLACA (arte fixa do PSD v3, sem placeholders) como fundo; este arquivo
   injeta os campos VIVOS por cima, posicionados nas coordenadas do PSD (canvas 2480×3508).
   Salvar/listar: servidor (window.__CSRF) ou localStorage como fallback.
   Carrega DEPOIS de app-shared.js (usa $, buildTopNav, bindShellControls, applyTheme, currentTheme). */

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
  corte:        { l:446,  t:2867, w:740,  h:48, fz:FZ_SM, a:'left' },
  estamparia:   { l:581,  t:2935, w:605,  h:52, fz:FZ_SM, a:'left' },
  costura:      { l:500,  t:3005, w:686,  h:48, fz:FZ_SM, a:'left' },
  arremate:     { l:536,  t:3073, w:650,  h:48, fz:FZ_SM, a:'left' },
  data_entrega: { l:1270, t:3222, w:690,  h:54, fz:FZ_SM, a:'left' },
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

// ---- grade: box 917,2294 · 990×356 · 7 colunas · 3 linhas (linha 0 = tamanhos, linhas 1-2 = quantidades) ----
const GRID = { x0:917, y0:2294, cw:990/7, rh:356/3, cols:7, rows:2 };

// ---- conjuntos de tamanho (adulto padrão / infantil) ----
const SIZE_SETS = {
  adulto:   ['PP','P','M','G','GG','XG','XG2'],
  infantil: ['2','4','6','8','10','12','14'],
};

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

// ponytail: Plano 053 pedia um selo "PRIORIDADE: URGENTE" impresso na folha, em
// {l:1560,t:210,w:460,h:70}. Checado contra a placa v3 (crop de pixels) — a caixa
// cai em cima do final do título "Ficha de produção" (não há espaço livre naquela
// linha antes do painel do logo). Selo impresso NÃO implementado; a prioridade
// segue visível no formulário e na aba Produção. Reabrir só com nova arte/posição.

// estado atual da ficha em memória
const STATE = {
  brand:'emaus', modelo:'adulto', prioridade:3,
  vals:{}, checks:{},
  grade:[[null,null,null,null,null,null,null],[null,null,null,null,null,null,null]],
  images:{ frente:null, costas:null },
  cores: freshCores(),
};
let CURRENT_ID = null;
const LS_KEY = 'walk_fichas_v1';

// ===================== construção do overlay =====================
function buildOverlay() {
  const sheet = $('sheet');

  for (const [k, b] of Object.entries(VALUES)) {
    const d = document.createElement('div');
    d.className = 'ov' + (k==='total1'||k==='total2' ? ' num' : (b.a==='center' ? ' center' : ''));
    d.id = 'ov-' + k;
    setBox(d, b);
    d.style.fontSize = b.fz + 'cqh';
    if (b.a === 'left') d.style.paddingLeft = '0.4cqw';
    sheet.appendChild(d);
  }

  for (const [k, b] of Object.entries(CHECKS)) {
    const x = document.createElement('div');
    x.className = 'ov-x'; x.id = 'ovx-' + k; x.textContent = '✕';
    setBox(x, b);
    x.style.fontSize = (b.h / CANVAS.h * 100 * 0.85) + 'cqh';
    sheet.appendChild(x);
  }

  // grade: linha de tamanhos (linha 0)
  for (let c = 0; c < GRID.cols; c++) {
    const d = document.createElement('div');
    d.className = 'ov num'; d.id = 'ovsize-' + c;
    setBox(d, { l: GRID.x0 + c*GRID.cw, t: GRID.y0, w: GRID.cw, h: GRID.rh });
    d.style.fontSize = FZ_SM + 'cqh';
    sheet.appendChild(d);
  }

  // grade: células de quantidade (linhas 1-2)
  for (let r = 0; r < GRID.rows; r++) {
    for (let c = 0; c < GRID.cols; c++) {
      const d = document.createElement('div');
      d.className = 'ov num'; d.id = `ovg-${r}-${c}`;
      setBox(d, { l: GRID.x0 + c*GRID.cw, t: GRID.y0 + (r+1)*GRID.rh, w: GRID.cw, h: GRID.rh });
      d.style.fontSize = FZ_SM + 'cqh';
      sheet.appendChild(d);
    }
  }

  // imagens (frente/costas)
  for (const [k, b] of Object.entries(IMAGES)) {
    const d = document.createElement('div');
    d.className = 'ov-img'; d.id = 'ovimg-' + k;
    setBox(d, b);
    d.innerHTML = `<div class="ph"><i data-lucide="image-plus" style="width:5cqh;height:5cqh"></i><span>${k}</span></div>`;
    d.addEventListener('click', () => document.querySelector(`[data-img="${k}"]`).click());
    sheet.appendChild(d);
  }

  // logos (marca)
  for (const [k, b] of Object.entries(LOGOS)) {
    const d = document.createElement('div');
    d.className = 'ov-logo'; d.id = 'ovlogo-' + k;
    setBox(d, b);
    sheet.appendChild(d);
  }

  // cores (círculo + código)
  CORES.forEach((r, i) => {
    const c = document.createElement('div');
    c.className = 'ov-cor empty'; c.id = 'ovcor-' + i;
    setBox(c, r.circle);
    sheet.appendChild(c);

    const t = document.createElement('div');
    t.className = 'ov'; t.id = 'ovcod-' + i;
    setBox(t, r.codigo);
    t.style.fontSize = FZ_SM + 'cqh';
    t.style.paddingLeft = '0.4cqw';
    sheet.appendChild(t);
  });
}

// ===================== binding do formulário =====================
const fmtDate = (v) => { if (!v) return ''; const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v); return m ? `${m[3]}/${m[2]}/${m[1]}` : v; };

function applyValue(key, raw) {
  STATE.vals[key] = raw;
  const ov = $('ov-' + key);
  if (ov) ov.textContent = (key==='data'||key==='data_entrega') ? fmtDate(raw) : raw;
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
}
function applyPrioridade(pr) {
  STATE.prioridade = pr;
  document.querySelectorAll('[data-prio]').forEach((b) =>
    b.classList.toggle('active', Number(b.dataset.prio) === pr));
}
function applyModelo(modelo) {
  STATE.modelo = modelo;
  const sizes = SIZE_SETS[modelo] || SIZE_SETS.adulto;
  sizes.forEach((s, c) => { const el = $('ovsize-' + c); if (el) el.textContent = s; });
  document.querySelectorAll('#grade-form thead th.size-th').forEach((th, c) => { th.textContent = sizes[c] || ''; });
  document.querySelectorAll('[data-modelo]').forEach((b) =>
    b.classList.toggle('active', b.dataset.modelo === modelo));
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
    for (let c = 0; c < GRID.cols; c++) {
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
    for (let c = 0; c < GRID.cols; c++) {
      const td = document.createElement('td'); td.className = 'py-1';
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
    c.addEventListener('change', () => applyCheck(c.dataset.check, c.checked));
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
const fichaTitle = (v) => (((v.cliente || '') + (v.nome ? ' · ' + v.nome : '')).trim()) || 'Sem nome';

async function srv(method, url, body) {
  const opt = { method, headers: { 'Content-Type': 'application/json' } };
  if (body) opt.body = JSON.stringify({ ...body, csrf: window.__CSRF });
  const r = await fetch(url, opt);
  if (r.status === 401) { location.href = 'login.php'; throw new Error('auth'); }
  return r.json();
}
async function listFichas() {
  if (SRV) { const d = await srv('GET', 'api/ficha.php?action=list'); return (d.fichas || []).map((f) => ({ id: f.id, title: fichaTitle(f), ref: f.ref })); }
  return loadAll().map((f) => ({ id: f.id, title: f.title, ref: f.ref }));
}
async function getFichaData(id) {
  if (SRV) { const d = await srv('GET', 'api/ficha.php?action=get&id=' + encodeURIComponent(id)); return d.ficha ? d.ficha.payload : null; }
  const f = loadAll().find((x) => x.id === id); return f ? f.data : null;
}

async function saveFicha() {
  const data = snapshot();
  if (SRV) {
    let d; try { d = await srv('POST', 'api/ficha.php', { action: 'save', id: CURRENT_ID || undefined, payload: data, prioridade: STATE.prioridade }); }
    catch (_) { return; }
    if (!d.ok) { setStatus(d.message || 'Erro ao salvar'); return; }
    CURRENT_ID = d.id;
  } else {
    const arr = loadAll();
    const entry = { id: CURRENT_ID || uid(), title: fichaTitle(STATE.vals), ref: STATE.vals.ref || '', savedAt: new Date().toISOString(), data };
    const i = arr.findIndex((x) => x.id === entry.id);
    if (i >= 0) arr[i] = entry; else arr.unshift(entry);
    saveAll(arr); CURRENT_ID = entry.id;
  }
  renderSaved();
  setStatus('Salva ' + new Date().toLocaleString('pt-BR'));
}

async function loadFicha(id) {
  const d = await getFichaData(id);
  if (!d) return;
  resetState(false);
  // marca, modelo e prioridade
  applyBrand(d.brand || 'emaus');
  applyModelo(d.modelo || 'adulto');
  applyPrioridade(d.prioridade || 3);
  // valores
  Object.entries(d.vals || {}).forEach(([k, v]) => {
    const inp = document.querySelector(`[data-bind="${k}"]`);
    const isDate = (k==='data'||k==='data_entrega');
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
  renderSaved();
}

async function renderSaved() {
  let arr = [];
  try { arr = await listFichas(); } catch (_) { return; }
  ['saved-list', 'saved-list-m'].forEach((id) => {
    const nav = $(id); if (!nav) return;
    nav.innerHTML = '';
    if (!arr.length) { nav.innerHTML = '<p class="px-2 text-xs text-slate-500">Nenhuma ficha salva ainda.</p>'; return; }
    arr.forEach((f) => {
      const row = document.createElement('div');
      row.className = 'saved-item' + (f.id === CURRENT_ID ? ' active' : '');
      row.innerHTML = `<i data-lucide="file-text" class="w-4 h-4 shrink-0"></i>
        <span class="flex-1 min-w-0 truncate">${f.title}${f.ref ? ` <span class="text-slate-500">· ${f.ref}</span>` : ''}</span>
        <button title="Excluir" class="del shrink-0 text-slate-500 hover:text-brand-red"><i data-lucide="trash-2" class="w-3.5 h-3.5"></i></button>`;
      row.addEventListener('click', () => loadFicha(f.id));
      row.querySelector('.del').addEventListener('click', (e) => deleteFicha(f.id, e));
      nav.appendChild(row);
    });
  });
  lucide.createIcons();
}

// ===================== nova ficha / reset =====================
function resetState(clearInputs = true) {
  STATE.brand = 'emaus'; STATE.modelo = 'adulto'; STATE.prioridade = 3;
  STATE.vals = {}; STATE.checks = {};
  STATE.grade = [[null,null,null,null,null,null,null],[null,null,null,null,null,null,null]];
  STATE.images = { frente:null, costas:null };
  STATE.cores = freshCores();
  document.querySelectorAll('.ov').forEach((e) => { if (!e.classList.contains('ov-img')) e.textContent = ''; });
  document.querySelectorAll('.ov-x').forEach((e) => e.classList.remove('on'));
  setImage('frente', null); setImage('costas', null);
  [0,1,2,3,4].forEach((i) => applyCor(i, {}));   // limpa círculos + código
  if (clearInputs) {
    document.querySelectorAll('[data-bind]').forEach((i) => i.value = '');
    document.querySelectorAll('[data-check]').forEach((c) => c.checked = false);
    document.querySelectorAll('[data-grid]').forEach((i) => i.value = '');
    document.querySelectorAll('[data-cor-hex]').forEach((i) => i.value = '#ffffff');
    document.querySelectorAll('[data-cor-codigo]').forEach((i) => i.value = '');
    applyBrand('emaus'); applyModelo('adulto'); applyPrioridade(3);
    fillToday();
  }
  recalcTotals();
}
function newFicha() { resetState(true); CURRENT_ID = null; renderSaved(); setStatus('Nova ficha'); }

const setStatus = (t) => { const s = $('ficha-status'); if (s) s.textContent = t; };

// data = dia em que a ficha está sendo feita (auto-preenche hoje, editável)
function fillToday() {
  const today = new Date().toISOString().slice(0, 10);
  const di = document.querySelector('[data-bind="data"]');
  if (di) { di.value = today; applyValue('data', today); }
}

// ===================== boot =====================
function boot() {
  buildOverlay();
  buildGradeForm();
  bindForm();
  applyBrand('emaus');
  applyModelo('adulto');
  applyPrioridade(3);
  fillToday();
  recalcTotals();
  renderSaved();

  $('btn-new')   && $('btn-new').addEventListener('click', newFicha);
  $('btn-save')  && $('btn-save').addEventListener('click', saveFicha);
  $('btn-pdf')   && $('btn-pdf').addEventListener('click', () => window.print());
  $('btn-save-top') && $('btn-save-top').addEventListener('click', saveFicha);
  $('btn-pdf-top')  && $('btn-pdf-top').addEventListener('click', () => window.print());

  // shell compartilhado
  buildTopNav('ficha');
  bindShellControls();
  applyTheme(currentTheme(), false);
  lucide.createIcons();
}
document.addEventListener('DOMContentLoaded', boot);
