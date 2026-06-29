/* app-ficha.js — Ficha de Produção (Walk).
   A folha A4 usa a PLACA (arte fixa do PSD, sem os placeholders) como fundo; este arquivo
   injeta os campos VIVOS por cima, posicionados nas coordenadas exatas do PSD (canvas 2480×3508).
   Salvar/listar usa localStorage por enquanto — migra para o backend PHP quando a auth entrar.
   Carrega DEPOIS de app-shared.js (usa $, buildTopNav, bindShellControls, applyTheme, currentTheme). */

const CANVAS = { w: 2480, h: 3508 };   // placa v2 (ficha_walk_2026v2) — coords dos bbox do PSD

// ---- valores de texto: caixa {l,t,w,h} em px do PSD + tamanho de fonte (cqh) + alinhamento ----
const VALUES = {
  ref:          { l:1320, t:200,  w:560, h:58, fz:1.5,  a:'left'   },
  cliente:      { l:487,  t:378,  w:700, h:59, fz:1.5,  a:'left'   },
  nome:         { l:1251, t:378,  w:693, h:59, fz:1.45, a:'center' },
  data:         { l:2031, t:378,  w:230, h:59, fz:1.35, a:'center' },
  modelagem:    { l:481,  t:1625, w:430, h:51, fz:1.3,  a:'left'   },
  cor_tecido:   { l:432,  t:1750, w:470, h:51, fz:1.3,  a:'left'   },
  tipo_malha:   { l:514,  t:1871, w:380, h:50, fz:1.3,  a:'left'   },
  largura:      { l:365,  t:1996, w:520, h:51, fz:1.3,  a:'left'   },
  cor1_name:    { l:302,  t:2373, w:465, h:41, fz:1.05, a:'left'   },
  cor2_name:    { l:302,  t:2476, w:465, h:41, fz:1.05, a:'left'   },
  cor3_name:    { l:301,  t:2582, w:465, h:41, fz:1.05, a:'left'   },
  total1:       { l:2125, t:2393, w:240, h:59, fz:1.5,  a:'left'   },
  total2:       { l:2125, t:2538, w:240, h:59, fz:1.5,  a:'left'   },
  retiradas:    { l:707,  t:2845, w:700, h:56, fz:1.3,  a:'left'   },
  corte:        { l:538,  t:2985, w:600, h:50, fz:1.3,  a:'left'   },
  costura:      { l:2089, t:2985, w:360, h:50, fz:1.3,  a:'left'   },
  estamparia:   { l:674,  t:3111, w:560, h:50, fz:1.3,  a:'left'   },
  arremate:     { l:2125, t:3113, w:340, h:50, fz:1.3,  a:'left'   },
  data_entrega: { l:1571, t:3257, w:690, h:58, fz:1.4,  a:'left'   },
};

// ---- caixas dos quadradinhos (X quando marcado) — etiquetas agora em COLUNA ÚNICA (x1928) ----
const CHECKS = {
  morder:      { l:1928, t:1628, w:62, h:62 },
  tripinha:    { l:1928, t:1704, w:62, h:62 },
  quadrada:    { l:1928, t:1782, w:62, h:62 },
  branco:      { l:1928, t:1863, w:62, h:62 },
  preto:       { l:1928, t:1955, w:62, h:62 },
  cliente_etq: { l:1928, t:2040, w:62, h:62 },
  cor1:        { l:171,  t:2363, w:72, h:73 },
  cor2:        { l:171,  t:2462, w:72, h:73 },
  cor3:        { l:171,  t:2566, w:72, h:73 },
  dtf:         { l:198,  t:3214, w:73, h:73 },
  fotolito:    { l:190,  t:3291, w:73, h:73 },
};

// ---- grade de tamanhos (PP P M G GG XG XG2): 7 colunas, 2 linhas de dados (linha 0 do grid é o cabeçalho) ----
const GRID = { x0:775, y0:2300, cw:990/7, rh:356/3, cols:7, rows:2 };

// ---- caixas de imagem (frente/costas) na área branca ----
const IMAGES = {
  frente: { l:150,  t:472, w:1055, h:1080 },
  costas: { l:1275, t:472, w:1055, h:1080 },
};

const px2 = (b) => ({
  left:  (b.l / CANVAS.w * 100) + '%',
  top:   (b.t / CANVAS.h * 100) + '%',
  width: (b.w / CANVAS.w * 100) + '%',
  height:(b.h / CANVAS.h * 100) + '%',
});
const setBox = (elm, b) => { const p = px2(b); elm.style.left=p.left; elm.style.top=p.top; elm.style.width=p.width; elm.style.height=p.height; };

// estado atual da ficha em memória
const STATE = { vals:{}, checks:{}, grade:[[null,null,null,null,null,null,null],[null,null,null,null,null,null,null]], images:{ frente:null, costas:null } };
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
    x.style.fontSize = (b.h / CANVAS.h * 100 * 0.85) + 'cqh';   // 0.85: X cabe na caixa (com overflow:hidden no .ov-x)
    sheet.appendChild(x);
  }

  // grade: células de quantidade
  for (let r = 0; r < GRID.rows; r++) {
    for (let c = 0; c < GRID.cols; c++) {
      const d = document.createElement('div');
      d.className = 'ov num'; d.id = `ovg-${r}-${c}`;
      setBox(d, { l: GRID.x0 + c*GRID.cw, t: GRID.y0 + (r+1)*GRID.rh, w: GRID.cw, h: GRID.rh });
      d.style.fontSize = '1.55cqh';
      sheet.appendChild(d);
    }
  }

  // imagens
  for (const [k, b] of Object.entries(IMAGES)) {
    const d = document.createElement('div');
    d.className = 'ov-img'; d.id = 'ovimg-' + k;
    setBox(d, b);
    d.innerHTML = `<div class="ph"><i data-lucide="image-plus" style="width:5cqh;height:5cqh"></i><span>${k}</span></div>`;
    d.addEventListener('click', () => document.querySelector(`[data-img="${k}"]`).click());
    sheet.appendChild(d);
  }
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
  const sizes = ['PP','P','M','G','GG','XG','XG2'];
  document.querySelectorAll('#grade-form tbody tr').forEach((tr) => {
    const r = Number(tr.dataset.row);
    sizes.forEach((_, c) => {
      const td = document.createElement('td'); td.className = 'py-1';
      const inp = document.createElement('input');
      inp.type = 'number'; inp.min = '0'; inp.inputMode = 'numeric';
      inp.dataset.grid = `${r}-${c}`;
      inp.addEventListener('input', () => { STATE.grade[r][c] = inp.value; recalcTotals(); });
      td.appendChild(inp); tr.appendChild(td);
    });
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

// ===================== salvar / listar / carregar (localStorage) =====================
const loadAll = () => { try { return JSON.parse(localStorage.getItem(LS_KEY) || '[]'); } catch { return []; } };
const saveAll = (arr) => localStorage.setItem(LS_KEY, JSON.stringify(arr));
const uid = () => 'f' + Date.now().toString(36) + Math.floor(Math.random()*1e4).toString(36);

function snapshot() { return JSON.parse(JSON.stringify({ vals: STATE.vals, checks: STATE.checks, grade: STATE.grade, images: STATE.images })); }

// Servido via PHP com sessão (window.__CSRF presente) → salva no SERVIDOR; senão localStorage.
const SRV = !!window.__CSRF;
const fichaTitle = (v) => ((v.cliente || '') + (v.nome ? ' · ' + v.nome : '')).trim() || 'Sem nome';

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
    let d; try { d = await srv('POST', 'api/ficha.php', { action: 'save', id: CURRENT_ID || undefined, payload: data }); }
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
  // valores
  Object.entries(d.vals || {}).forEach(([k, v]) => {
    const inp = document.querySelector(`[data-bind="${k}"]`);
    if (inp) inp.value = (k==='data'||k==='data_entrega') ? toISO(v) : v;
    applyValue(k, (k==='data'||k==='data_entrega') ? toISO(v) : v);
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
  // imagens
  setImage('frente', d.images?.frente || null);
  setImage('costas', d.images?.costas || null);
  CURRENT_ID = id;
  renderSaved();
  setStatus('Ficha carregada');
}

// valor salvo já pode estar dd/mm/aaaa (overlay) — mas guardamos o valor do input (ISO). Garante ISO p/ <input type=date>.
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
  STATE.vals = {}; STATE.checks = {};
  STATE.grade = [[null,null,null,null,null,null,null],[null,null,null,null,null,null,null]];
  STATE.images = { frente:null, costas:null };
  document.querySelectorAll('.ov').forEach((e) => { if (!e.classList.contains('ov-img')) e.textContent = ''; });
  document.querySelectorAll('.ov-x').forEach((e) => e.classList.remove('on'));
  setImage('frente', null); setImage('costas', null);
  if (clearInputs) {
    document.querySelectorAll('[data-bind]').forEach((i) => i.value = '');
    document.querySelectorAll('[data-check]').forEach((c) => c.checked = false);
    document.querySelectorAll('[data-grid]').forEach((i) => i.value = '');
  }
  recalcTotals();
}
function newFicha() { resetState(true); CURRENT_ID = null; renderSaved(); setStatus('Nova ficha'); }

const setStatus = (t) => { const s = $('ficha-status'); if (s) s.textContent = t; };

// ===================== boot =====================
function boot() {
  buildOverlay();
  buildGradeForm();
  bindForm();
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
