/* app-studio.js — Studio de carrossel (Plan 017, Fases 1→2).
   Editor 100% client-side. Render fiel ao design system Emaús (mesma composição dos kits
   yhwh/jesus-king/folha-cana via engine/studio-carousel.js). Depende de app-shared.js.
   Export PNG/ZIP no navegador (html-to-image + JSZip). Persistência em localStorage.
   Regra de marca: a peça no corpo é sempre FOTO REAL (upload), nunca IA. */

const ACCENT = { red: 'var(--red)', gold: 'var(--gold)', blue: 'var(--blue)', sepia: 'var(--sepia)', white: 'var(--white)' };
const MARK_FG = { red: '#fff', gold: '#0d0d0d', blue: '#fff', sepia: '#0d0d0d', white: '#0d0d0d' };
const HEX = { ink: '#0d0d0d', red: '#ee2b22', gold: '#f2b127', blue: '#8fb6ce', sepia: '#c7a77a', white: '#ffffff' };
const ACCENTS = ['red', 'gold', 'blue', 'sepia', 'white'];
const VEIL_SW = ['ink', 'red', 'gold', 'blue', 'sepia', 'white'];
const SCRIMS = ['bottom', 'top', 'strong', 'soft', 'none'];
const HSIZES = { P: 46, M: 64, G: 84, GG: 104 };
const CROPS = ['full', '1:1', '4:5', '3:4'];
const AR = { '1:1': '1 / 1', '4:5': '4 / 5', '3:4': '3 / 4' };
const LS_KEY = 'emaus_studio_proj_v1';
const LOGO = 'assets/emaus-icon-white.png';

// accent aceita chave nomeada OU hex (#rrggbb) — cor custom.
const accentVal = (a) => ACCENT[a] || a || ACCENT.red;
const fgFor = (a) => {
  if (MARK_FG[a]) return MARK_FG[a];
  const h = String(a || '').replace('#', '');
  if (h.length === 6) {
    const r = parseInt(h.slice(0, 2), 16), g = parseInt(h.slice(2, 4), 16), b = parseInt(h.slice(4, 6), 16);
    return (0.299 * r + 0.587 * g + 0.114 * b) > 150 ? '#0d0d0d' : '#fff';
  }
  return '#fff';
};
const op = (s, k) => { const o = s.opacity || {}; return o[k] == null ? 1 : o[k]; };

const blankSlide = (o = {}) => ({
  kicker: '', headline: '', mark: '', markStyle: 'block', sub: '', accent: 'red',
  vpos: 'bottom', hpos: 'left', headlinePx: 64, scrim: 'bottom',
  image: '', imagePosition: 'center', footer: true, cta: null,
  offset: { x: 0, y: 0 },                              // ajuste fino (nudge) do bloco de texto
  bgSize: 100, bgPosY: 50, bgBlur: 0, crop: 'full',    // enquadramento da foto de fundo
  veil: { color: '#0d0d0d', alpha: 0 },                // camada de cor sólida (véu)
  glyph: { kind: 'none', accent: 'gold', size: 220, vpos: 'top', hpos: 'right', alpha: 1 }, // aspas/cruz
  opacity: {},                                         // opacidade por camada
  ...o,
});

// Projeto novo já nasce com a ESTRUTURA dos carrosséis aprovados (9 slides: capa → história → produto).
function defaultProject() {
  return {
    nome: 'Novo carrossel',
    slides: [
      blankSlide({ kicker: '01 · gancho', headline: 'a frase que abre\ne fisga', mark: 'fisga', vpos: 'bottom' }),
      blankSlide({ kicker: '02 · contexto', headline: 'prepara a cena', sub: 'uma linha de contexto que situa a história.' }),
      blankSlide({ kicker: '03 · símbolo', headline: 'primeiro símbolo', accent: 'gold' }),
      blankSlide({ kicker: '04 · símbolo', headline: 'segundo símbolo', accent: 'gold' }),
      blankSlide({ kicker: '05 · símbolo', headline: 'terceiro símbolo', accent: 'blue' }),
      blankSlide({ kicker: '06 · clímax', headline: 'o pico\nemocional', mark: 'pico', vpos: 'center' }),
      blankSlide({ kicker: '07 · resumo', headline: 'a ideia central\nem uma frase', mark: 'central' }),
      blankSlide({ kicker: '08 · recado', headline: 'o convite', sub: 'a mensagem que leva pro fecho.' }),
      blankSlide({ kicker: '09 · produto', headline: 'garanta a sua', sub: 'foto real da peça vestida.', cta: { text: 'no site coletivoemaus.com' }, vpos: 'bottom', hpos: 'center' }),
    ],
  };
}

// 3 presets aprovados (estrutura/voz). Texto representativo — a foto da peça entra por upload.
const PRESETS = {
  'yhwh': { nome: 'YHWH · o Deus presente', slides: [
    blankSlide({ kicker: 'yhwh', headline: 'a presença que\nnão foi embora', mark: 'presença' }),
    blankSlide({ kicker: 'a sarça', headline: 'a chama que\nnão consome', mark: 'não consome', accent: 'gold' }),
    blankSlide({ kicker: 'o candelabro', headline: 'a luz que\npermanece acesa', accent: 'gold' }),
    blankSlide({ kicker: 'a pomba', headline: 'o espírito que\nveio habitar', accent: 'blue' }),
    blankSlide({ kicker: 'o sopro', headline: 'iavé, iavé, iavé', mark: 'iavé', markStyle: 'color', vpos: 'center' }),
    blankSlide({ kicker: 'clímax', headline: 'a presença que\ntransforma sem\ndestruir', mark: 'transforma' }),
    blankSlide({ kicker: 'resumo', headline: 'quanto mais perto\nda luz, mais\nvocê se revela' }),
    blankSlide({ kicker: 'recado', headline: 'o deus presente', sub: 'a chama não se apaga.' }),
    blankSlide({ kicker: 'produto', headline: 'camiseta yhwh', sub: 'foto real · peça vestida.', cta: { text: 'coletivoemaus.com' }, hpos: 'center', glyph: { kind: 'cross', accent: 'gold', size: 200, vpos: 'top', hpos: 'right', alpha: 1 } }),
  ] },
  'jesus-king': { nome: 'Jesus · King of Kings', slides: [
    blankSlide({ kicker: 'king of kings', headline: 'jesus pode\njogar bola?', mark: 'jogar bola' }),
    blankSlide({ kicker: 'pergunta', headline: 'ou é você que\nnão deixa?', mark: 'não deixa', accent: 'gold' }),
    blankSlide({ kicker: 'dúvida', headline: 'a fé cabe na\nquebrada' }),
    blankSlide({ kicker: 'real', headline: 'no campinho\nde terra', accent: 'sepia' }),
    blankSlide({ kicker: 'sem caixinha', headline: 'ele não fica\nnuma caixinha', mark: 'caixinha', vpos: 'center' }),
    blankSlide({ kicker: 'todo lugar', headline: 'tá em todo\nlugar' }),
    blankSlide({ kicker: 'convite', headline: 'vem como você é' }),
    blankSlide({ kicker: 'coração', headline: 'rei dos reis', accent: 'gold' }),
    blankSlide({ kicker: 'produto', headline: 'oversized jesus 33', sub: 'foto real · costas.', cta: { text: 'coletivoemaus.com' }, hpos: 'center' }),
  ] },
  'folha-cana': { nome: 'Folha de Caná', slides: [
    blankSlide({ kicker: 'folha de caná', headline: 'jesus já foi\nnum pagode', mark: 'pagode', accent: 'sepia' }),
    blankSlide({ kicker: 'pergunta', headline: 'o primeiro\nmilagre' }),
    blankSlide({ kicker: 'quebrada', headline: 'água virou\nvinho', mark: 'vinho', accent: 'red' }),
    blankSlide({ kicker: 'problema', headline: 'a festa ia\nacabar', accent: 'sepia' }),
    blankSlide({ kicker: 'milagre', headline: 'ele virou\no jogo', mark: 'virou', vpos: 'center' }),
    blankSlide({ kicker: 'festa', headline: 'a alegria\ncontinuou' }),
    blankSlide({ kicker: 'recado', headline: 'milagre na\nquebrada' }),
    blankSlide({ kicker: 'drop', headline: 'folha de caná', accent: 'gold' }),
    blankSlide({ kicker: 'produto', headline: 'camiseta folha de caná', sub: 'foto real · estampa jornal.', cta: { text: 'coletivoemaus.com' }, hpos: 'center' }),
  ] },
};

let PROJ = null;
let CUR = 0;
let SEL = 'headline';

// ---------- render do slide (fiel ao studio-carousel.js) ----------
function richHTML(text, mark, markStyle, accentKey) {
  const lines = String(text == null ? '' : text).split(/\n|<br\s*\/?>/i);
  const accent = accentVal(accentKey);
  const fg = fgFor(accentKey);
  return lines.map((line) => {
    const idx = mark ? line.toLowerCase().indexOf(String(mark).toLowerCase()) : -1;
    if (idx < 0) return esc(line);
    const before = esc(line.slice(0, idx)), hit = esc(line.slice(idx, idx + mark.length)), after = esc(line.slice(idx + mark.length));
    const m = markStyle === 'color'
      ? `<span style="color:${accent};font-weight:700">${hit}</span>`
      : `<span class="ds-mark" style="background:${accent};color:${fg}">${hit}</span>`;
    return before + m + after;
  }).join('<br>');
}

function bgHTML(s) {
  if (!s.image) {
    return `<div class="bg el" data-el="image" style="background:repeating-linear-gradient(45deg,#161616,#161616 22px,#1c1c1c 22px,#1c1c1c 44px);display:grid;place-items:center;color:#555;font-size:24px">sem imagem — clique e suba a foto</div>`;
  }
  const blur = s.bgBlur ? `filter:blur(${Number(s.bgBlur)}px);` : '';
  const zoom = s.bgSize && Number(s.bgSize) !== 100 ? `transform:scale(${Number(s.bgSize) / 100});` : '';
  const imgStyle = `width:100%;height:100%;object-fit:cover;object-position:50% ${s.bgPosY == null ? 50 : Number(s.bgPosY)}%;opacity:${op(s, 'image')};${zoom}${blur}`;
  const crop = s.crop || 'full';
  if (crop === 'full') {
    return `<img class="bg el" data-el="image" src="${esc(s.image)}" style="${imgStyle}">`;
  }
  // crop com moldura de aspecto fixo (padroniza fotos de tamanhos diferentes)
  const ar = AR[crop] || '3 / 4';
  return `<div class="bg el" data-el="image" style="display:grid;place-items:center;background:${(s.veil && s.veil.alpha > 0) ? esc(s.veil.color) : '#0d0d0d'}">
    <div style="width:86%;aspect-ratio:${ar};max-height:92%;overflow:hidden">
      <img src="${esc(s.image)}" style="${imgStyle}"></div></div>`;
}

function glyphHTML(s) {
  const g = s.glyph; if (!g || g.kind === 'none') return '';
  const ch = g.kind === 'quote' ? '“' : '✝';
  const pos = [], tx = [];
  if (g.vpos === 'bottom') pos.push('bottom:110px'); else if (g.vpos === 'center') { pos.push('top:50%'); tx.push('translateY(-50%)'); } else pos.push('top:80px');
  if (g.hpos === 'right') pos.push('right:90px'); else if (g.hpos === 'center') { pos.push('left:50%'); tx.push('translateX(-50%)'); } else pos.push('left:90px');
  const transform = tx.length ? `transform:${tx.join(' ')};` : '';
  return `<div class="el" data-el="glyph" style="position:absolute;${pos.join(';')};${transform}font-size:${Number(g.size) || 220}px;line-height:.8;color:${accentVal(g.accent)};opacity:${g.alpha == null ? 1 : g.alpha};font-family:Georgia,'Times New Roman',serif;text-shadow:0 2px 24px rgba(0,0,0,.5);cursor:pointer">${ch}</div>`;
}

function renderSheet() {
  const s = PROJ.slides[CUR];
  const accent = accentVal(s.accent);
  const ta = s.hpos === 'right' ? 'right' : s.hpos === 'center' ? 'center' : 'left';
  const vstyle = s.vpos === 'top' ? 'margin-bottom:auto' : s.vpos === 'center' ? 'margin:auto 0' : 'margin-top:auto';
  const off = s.offset || { x: 0, y: 0 };
  const offStyle = (off.x || off.y) ? `transform:translate(${off.x || 0}px,${off.y || 0}px)` : '';
  const subMargin = ta === 'center' ? 'margin-left:auto;margin-right:auto' : ta === 'right' ? 'margin-left:auto' : '';
  const scrimDiv = s.scrim && s.scrim !== 'none' ? `<div class="scrim scrim-${s.scrim}"></div>` : '';
  const veilDiv = s.veil && s.veil.alpha > 0 ? `<div class="scrim" style="background:${esc(s.veil.color)};opacity:${s.veil.alpha}"></div>` : '';
  const html = `
    ${bgHTML(s)}${veilDiv}${scrimDiv}${glyphHTML(s)}
    <div class="content">
      <div class="block" style="${vstyle};text-align:${ta};${offStyle}">
        ${s.kicker ? `<p class="ds-kicker el" data-el="kicker" style="color:${accent};opacity:${op(s, 'kicker')}">${esc(s.kicker)}</p>` : ''}
        ${s.headline ? `<h1 class="ds-headline el" data-el="headline" style="font-size:${Number(s.headlinePx) || 64}px;margin-top:${s.kicker ? 12 : 0}px;opacity:${op(s, 'headline')}">${richHTML(s.headline, s.mark, s.markStyle, s.accent)}</h1>` : ''}
        ${s.sub ? `<p class="ds-sub el" data-el="sub" style="${subMargin};opacity:${op(s, 'sub')}">${richHTML(s.sub, null, null, s.accent)}</p>` : ''}
        ${s.cta && s.cta.text ? `<div style="text-align:${ta};opacity:${op(s, 'cta')}"><span class="ds-cta el" data-el="cta">${esc(s.cta.text)}</span></div>` : ''}
      </div>
    </div>
    ${s.footer !== false ? `<div class="footer"><img src="${LOGO}" alt=""><span>coletivo emaús</span></div>` : ''}`;
  const wrap = $('sheet-wrap');
  wrap.innerHTML = `<div class="sheet" id="sheet">${html}</div>`;
  scaleSheet();
  wrap.querySelectorAll('.el').forEach((e) => e.addEventListener('click', (ev) => {
    ev.stopPropagation();
    SEL = e.dataset.el;
    if (SEL === 'image' && !PROJ.slides[CUR].image) $('img-input').click();
    renderControls();
    wrap.querySelectorAll('.el').forEach((x) => x.classList.remove('sel')); e.classList.add('sel');
  }));
  lucide.createIcons();
}

function scaleSheet() {
  const sheet = $('sheet'); const stage = $('stage'); const wrap = $('sheet-wrap');
  if (!sheet || !stage || !wrap) return;
  const pad = 32;
  // Altura disponível medida pela VIEWPORT (do topo do palco até o fim da tela), NÃO por
  // stage.clientHeight — o palco não tem altura fixa e cresceria pra caber a folha sem escala,
  // criando dependência circular que inflava a escala (folha gigante estourando a tela).
  const top = stage.getBoundingClientRect().top;
  const availW = stage.clientWidth - pad;
  const availH = Math.max(180, window.innerHeight - top - pad);
  const sc = Math.max(0.1, Math.min(availW / 1080, availH / 1440));
  sheet.style.transform = `scale(${sc})`;
  wrap.style.width = (1080 * sc) + 'px';
  wrap.style.height = (1440 * sc) + 'px';
}

// ---------- strip de slides ----------
function addSlideAfter() { PROJ.slides.splice(CUR + 1, 0, blankSlide({ kicker: 'novo slide' })); CUR++; save(); renderAll(); }
// Renderiza em DOIS lugares: sidebar vertical (desktop, #slide-strip) e tira horizontal (mobile, #slide-strip-m).
function renderStrip() {
  const goto = (i) => () => { CUR = i; SEL = 'headline'; renderAll(); };
  const label = (s, n) => (s.headline || s.kicker || 'slide').replace(/\n/g, ' ').slice(0, n);
  const wrap = $('slide-strip');
  if (wrap) {
    wrap.innerHTML = '';
    PROJ.slides.forEach((s, i) => {
      const d = el('button', 'w-full text-left rounded-lg px-3 py-2 border ' + (i === CUR ? 'bg-brand-red/15 border-brand-red/40 text-white' : 'border-line text-slate-400 hover:text-white'));
      d.innerHTML = `<span class="text-[10px] text-slate-500">${i + 1}</span> <span class="text-sm">${esc(label(s, 22))}</span>`;
      d.addEventListener('click', goto(i));
      wrap.appendChild(d);
    });
  }
  const m = $('slide-strip-m');
  if (m) {
    m.innerHTML = '';
    PROJ.slides.forEach((s, i) => {
      const d = el('button', 'shrink-0 rounded-lg px-3 py-2 border text-sm ' + (i === CUR ? 'bg-brand-red/15 border-brand-red/40 text-white' : 'border-line text-slate-400'));
      d.textContent = (i + 1) + ' · ' + label(s, 14);
      d.addEventListener('click', goto(i));
      m.appendChild(d);
    });
    const add = el('button', 'shrink-0 rounded-lg px-3 py-2 border border-line text-slate-300');
    add.textContent = '+';
    add.addEventListener('click', addSlideAfter);
    m.appendChild(add);
  }
}

// ---------- painel de controles ----------
function ctlGroup(title, inner) {
  return `<div class="space-y-2"><p class="text-[11px] font-semibold uppercase tracking-wide text-slate-500">${title}</p>${inner}</div>`;
}
function ptGrid(cls, vpos, hpos) {
  return `<div class="grid grid-cols-3 gap-1 w-20 shrink-0">${['top', 'center', 'bottom'].map((v) => ['left', 'center', 'right'].map((h) =>
    `<button class="ctl-btn ${cls} ${vpos === v && hpos === h ? 'on' : ''}" data-v="${v}" data-h="${h}" style="padding:0;height:22px"></button>`).join('')).join('')}</div>`;
}
function renderControls() {
  const s = PROJ.slides[CUR];
  const c = $('controls');
  const inputCls = 'w-full bg-ink-700/60 border border-line rounded-lg px-2.5 py-1.5 text-sm text-white outline-none focus:border-brand-red';
  const els = [['kicker', 'kicker'], ['headline', 'headline'], ['sub', 'sub'], ['cta', 'cta'], ['image', 'imagem'], ['glyph', 'ícone']];
  const isText = ['kicker', 'headline', 'sub', 'cta'].includes(SEL);
  const txtVal = SEL === 'cta' ? (s.cta && s.cta.text || '') : (s[SEL] || '');
  const veil = s.veil || { color: '#0d0d0d', alpha: 0 };
  const glyph = s.glyph || { kind: 'none' };
  const layers = [];
  if (s.image) layers.push(['image', 'imagem']);
  ['kicker', 'headline', 'sub', 'cta'].forEach((k) => { const has = k === 'cta' ? (s.cta && s.cta.text) : s[k]; if (has) layers.push([k, k]); });

  c.innerHTML = `
    ${ctlGroup('Elemento', `<div class="flex gap-1.5 flex-wrap">${els.map(([k, l]) => `<button class="ctl-btn sel-el ${SEL === k ? 'on' : ''}" data-el="${k}">${l}</button>`).join('')}</div>`)}
    ${isText ? ctlGroup('Texto', `<textarea id="ctl-text" rows="3" class="${inputCls}" placeholder="texto (enter = quebra de linha)">${esc(txtVal)}</textarea>`) : ''}
    ${SEL === 'headline' ? ctlGroup('Destaque (palavra)', `<input id="ctl-mark" class="${inputCls}" placeholder="palavra a destacar" value="${esc(s.mark || '')}">
      <div class="flex gap-1.5 mt-1.5">${['block', 'color'].map((m) => `<button class="ctl-btn mk-style ${s.markStyle === m ? 'on' : ''}" data-m="${m}">${m === 'block' ? 'bloco' : 'cor'}</button>`).join('')}</div>`) : ''}
    ${SEL === 'headline' ? ctlGroup('Tamanho da manchete', `<div class="flex gap-1.5">${Object.keys(HSIZES).map((k) => `<button class="ctl-btn hsize ${Number(s.headlinePx) === HSIZES[k] ? 'on' : ''}" data-px="${HSIZES[k]}">${k}</button>`).join('')}</div>`) : ''}
    ${ctlGroup('Cor de destaque', `<div class="flex items-center gap-2 flex-wrap"><div class="flex gap-1.5">${ACCENTS.map((a) => `<span class="sw acc ${s.accent === a ? 'on' : ''}" data-a="${a}" style="background:var(--${a})" title="${a}"></span>`).join('')}</div>
      <input type="color" id="ctl-accent-custom" value="${esc(HEX[s.accent] || (String(s.accent).startsWith('#') ? s.accent : '#ee2b22'))}" class="w-7 h-7 rounded bg-transparent border border-line cursor-pointer" title="outra cor"></div>`)}
    ${ctlGroup('Posição (9 pontos + ajuste fino)', `<div class="flex gap-3 items-start">${ptGrid('pt', s.vpos, s.hpos)}
      <div class="grid grid-cols-3 gap-1">
        <span></span><button class="ctl-btn nudge" data-x="0" data-y="-10">↑</button><span></span>
        <button class="ctl-btn nudge" data-x="-10" data-y="0">←</button><button class="ctl-btn nudge-reset" title="centralizar">○</button><button class="ctl-btn nudge" data-x="10" data-y="0">→</button>
        <span></span><button class="ctl-btn nudge" data-x="0" data-y="10">↓</button><span></span>
      </div></div>`)}
    ${ctlGroup('Véu', `<p class="text-[10px] text-slate-500">degradê (legibilidade)</p>
      <div class="flex gap-1.5 flex-wrap">${SCRIMS.map((sc) => `<button class="ctl-btn scrim ${s.scrim === sc ? 'on' : ''}" data-s="${sc}">${sc}</button>`).join('')}</div>
      <p class="text-[10px] text-slate-500 mt-2">cor sólida (vira véu)</p>
      <div class="flex items-center gap-2"><input type="color" id="ctl-veil-color" value="${esc(veil.color || '#0d0d0d')}" class="w-7 h-7 rounded bg-transparent border border-line cursor-pointer">
        <div class="flex gap-1.5">${VEIL_SW.map((a) => `<span class="sw veil-sw" data-a="${a}" style="background:${HEX[a]}"></span>`).join('')}</div></div>
      <p class="text-[10px] text-slate-500 mt-1">intensidade <span id="lbl-veil">${Math.round((veil.alpha || 0) * 100)}%</span></p>
      <input type="range" id="ctl-veil-alpha" min="0" max="100" value="${Math.round((veil.alpha || 0) * 100)}" class="w-full">`)}
    ${SEL === 'image' ? ctlGroup('Imagem · enquadramento', `<button id="ctl-upload" class="ctl-btn w-full inline-flex items-center justify-center gap-1.5"><i data-lucide="upload" class="w-4 h-4"></i> Subir / trocar foto</button>
      ${s.image ? `<p class="text-[10px] text-slate-500 mt-2">crop (padroniza o tamanho)</p>
      <div class="flex gap-1.5 flex-wrap">${CROPS.map((cr) => `<button class="ctl-btn crop ${(s.crop || 'full') === cr ? 'on' : ''}" data-c="${cr}">${cr === 'full' ? 'cheio' : cr}</button>`).join('')}</div>
      <p class="text-[10px] text-slate-500 mt-2">tamanho (zoom) <span id="lbl-bgsize">${s.bgSize == null ? 100 : s.bgSize}%</span></p>
      <input type="range" id="ctl-bgsize" min="100" max="220" value="${s.bgSize == null ? 100 : s.bgSize}" class="w-full">
      <p class="text-[10px] text-slate-500">posição vertical <span id="lbl-bgposy">${s.bgPosY == null ? 50 : s.bgPosY}%</span></p>
      <input type="range" id="ctl-bgposy" min="0" max="100" value="${s.bgPosY == null ? 50 : s.bgPosY}" class="w-full">
      <p class="text-[10px] text-slate-500">blur <span id="lbl-bgblur">${s.bgBlur || 0}px</span></p>
      <input type="range" id="ctl-bgblur" min="0" max="24" value="${s.bgBlur || 0}" class="w-full">
      <button id="ctl-rmimg" class="ctl-btn w-full mt-1.5">remover imagem</button>` : ''}`) : ''}
    ${SEL === 'glyph' ? ctlGroup('Decoração (ícone)', `<div class="flex gap-1.5">${[['none', 'nenhum'], ['quote', '“ aspas'], ['cross', '✝ cruz']].map(([k, l]) => `<button class="ctl-btn gk ${(glyph.kind || 'none') === k ? 'on' : ''}" data-k="${k}">${l}</button>`).join('')}</div>
      ${glyph.kind && glyph.kind !== 'none' ? `<p class="text-[10px] text-slate-500 mt-2">posição</p>${ptGrid('gpt', glyph.vpos, glyph.hpos)}
      <p class="text-[10px] text-slate-500 mt-2">tamanho <span id="lbl-gsize">${glyph.size || 220}px</span></p>
      <input type="range" id="ctl-gsize" min="80" max="520" value="${glyph.size || 220}" class="w-full">
      <p class="text-[10px] text-slate-500">cor</p>
      <div class="flex gap-1.5">${ACCENTS.map((a) => `<span class="sw gacc ${glyph.accent === a ? 'on' : ''}" data-a="${a}" style="background:var(--${a})"></span>`).join('')}</div>
      <p class="text-[10px] text-slate-500 mt-1">opacidade <span id="lbl-galpha">${Math.round((glyph.alpha == null ? 1 : glyph.alpha) * 100)}%</span></p>
      <input type="range" id="ctl-galpha" min="0" max="100" value="${Math.round((glyph.alpha == null ? 1 : glyph.alpha) * 100)}" class="w-full">` : ''}`) : ''}
    ${layers.length ? ctlGroup('Camadas · opacidade', layers.map(([k, l]) => `<div class="flex items-center gap-2"><span class="text-[11px] text-slate-400 w-16 shrink-0">${l}</span><input type="range" class="layer-op w-full" data-k="${k}" min="0" max="100" value="${Math.round(op(s, k) * 100)}"></div>`).join('')) : ''}
    ${ctlGroup('Slide', `<div class="flex gap-1.5"><button id="ctl-dup" class="ctl-btn flex-1">duplicar</button><button id="ctl-del" class="ctl-btn flex-1 text-brand-red">apagar</button></div>`)}`;
  bindControls();
  lucide.createIcons();
}

function setSlide(patch) { Object.assign(PROJ.slides[CUR], patch); save(); renderSheet(); renderStrip(); }
function patchVeil(p) { setSlide({ veil: Object.assign({ color: '#0d0d0d', alpha: 0 }, PROJ.slides[CUR].veil || {}, p) }); }
function patchGlyph(p) { setSlide({ glyph: Object.assign({ kind: 'none', accent: 'gold', size: 220, vpos: 'top', hpos: 'right', alpha: 1 }, PROJ.slides[CUR].glyph || {}, p) }); }
function patchOpacity(k, v) { const o = Object.assign({}, PROJ.slides[CUR].opacity || {}); o[k] = v; setSlide({ opacity: o }); }
function patchOffset(dx, dy) { const o = PROJ.slides[CUR].offset || { x: 0, y: 0 }; setSlide({ offset: { x: (o.x || 0) + dx, y: (o.y || 0) + dy } }); }
const onRange = (id, fn) => { const e = $(id); if (e) e.addEventListener('input', () => fn(Number(e.value))); };

function bindControls() {
  const s = PROJ.slides[CUR];
  document.querySelectorAll('.sel-el').forEach((b) => b.addEventListener('click', () => { SEL = b.dataset.el; if (SEL === 'image' && !s.image) $('img-input').click(); renderControls(); }));
  const txt = $('ctl-text');
  if (txt) txt.addEventListener('input', () => {
    if (SEL === 'cta') PROJ.slides[CUR].cta = txt.value ? { text: txt.value } : null;
    else PROJ.slides[CUR][SEL] = txt.value;
    save(); renderSheet(); renderStrip();
  });
  const mk = $('ctl-mark'); if (mk) mk.addEventListener('input', () => setSlide({ mark: mk.value }));
  document.querySelectorAll('.mk-style').forEach((b) => b.addEventListener('click', () => { setSlide({ markStyle: b.dataset.m }); renderControls(); }));
  document.querySelectorAll('.hsize').forEach((b) => b.addEventListener('click', () => { setSlide({ headlinePx: Number(b.dataset.px) }); renderControls(); }));
  document.querySelectorAll('.acc').forEach((b) => b.addEventListener('click', () => { setSlide({ accent: b.dataset.a }); renderControls(); }));
  const ac = $('ctl-accent-custom'); if (ac) ac.addEventListener('input', () => { setSlide({ accent: ac.value }); });
  // posição 9 pontos + nudge
  document.querySelectorAll('.pt').forEach((b) => b.addEventListener('click', () => { setSlide({ vpos: b.dataset.v, hpos: b.dataset.h }); renderControls(); }));
  document.querySelectorAll('.nudge').forEach((b) => b.addEventListener('click', () => patchOffset(Number(b.dataset.x), Number(b.dataset.y))));
  const nr = document.querySelector('.nudge-reset'); if (nr) nr.addEventListener('click', () => setSlide({ offset: { x: 0, y: 0 } }));
  // véu
  document.querySelectorAll('.scrim').forEach((b) => b.addEventListener('click', () => { setSlide({ scrim: b.dataset.s }); renderControls(); }));
  const vc = $('ctl-veil-color'); if (vc) vc.addEventListener('input', () => patchVeil({ color: vc.value }));
  document.querySelectorAll('.veil-sw').forEach((b) => b.addEventListener('click', () => { patchVeil({ color: HEX[b.dataset.a] }); renderControls(); }));
  onRange('ctl-veil-alpha', (v) => { patchVeil({ alpha: v / 100 }); const l = $('lbl-veil'); if (l) l.textContent = v + '%'; });
  // imagem · enquadramento
  const up = $('ctl-upload'); if (up) up.addEventListener('click', () => $('img-input').click());
  const rm = $('ctl-rmimg'); if (rm) rm.addEventListener('click', () => setSlide({ image: '' }));
  document.querySelectorAll('.crop').forEach((b) => b.addEventListener('click', () => { setSlide({ crop: b.dataset.c }); renderControls(); }));
  onRange('ctl-bgsize', (v) => { setSlide({ bgSize: v }); const l = $('lbl-bgsize'); if (l) l.textContent = v + '%'; });
  onRange('ctl-bgposy', (v) => { setSlide({ bgPosY: v }); const l = $('lbl-bgposy'); if (l) l.textContent = v + '%'; });
  onRange('ctl-bgblur', (v) => { setSlide({ bgBlur: v }); const l = $('lbl-bgblur'); if (l) l.textContent = v + 'px'; });
  // decoração (ícone)
  document.querySelectorAll('.gk').forEach((b) => b.addEventListener('click', () => { patchGlyph({ kind: b.dataset.k }); renderControls(); }));
  document.querySelectorAll('.gpt').forEach((b) => b.addEventListener('click', () => { patchGlyph({ vpos: b.dataset.v, hpos: b.dataset.h }); renderControls(); }));
  document.querySelectorAll('.gacc').forEach((b) => b.addEventListener('click', () => { patchGlyph({ accent: b.dataset.a }); renderControls(); }));
  onRange('ctl-gsize', (v) => { patchGlyph({ size: v }); const l = $('lbl-gsize'); if (l) l.textContent = v + 'px'; });
  onRange('ctl-galpha', (v) => { patchGlyph({ alpha: v / 100 }); const l = $('lbl-galpha'); if (l) l.textContent = v + '%'; });
  // camadas · opacidade
  document.querySelectorAll('.layer-op').forEach((r) => r.addEventListener('input', () => patchOpacity(r.dataset.k, Number(r.value) / 100)));
  // slide
  const dup = $('ctl-dup'); if (dup) dup.addEventListener('click', () => { PROJ.slides.splice(CUR + 1, 0, JSON.parse(JSON.stringify(s))); CUR++; save(); renderAll(); });
  const del = $('ctl-del'); if (del) del.addEventListener('click', () => { if (PROJ.slides.length <= 1) return; PROJ.slides.splice(CUR, 1); CUR = Math.max(0, CUR - 1); save(); renderAll(); });
}

// ---------- imagem (upload) ----------
function bindImageInput() {
  $('img-input').addEventListener('change', (e) => {
    const f = e.target.files && e.target.files[0]; if (!f) return;
    const r = new FileReader();
    r.onload = () => { SEL = 'image'; setSlide({ image: r.result }); renderControls(); };
    r.readAsDataURL(f);
    e.target.value = '';
  });
}

// ---------- export (html-to-image + JSZip) ----------
async function renderSlideToPng(i) {
  const prev = CUR; CUR = i; renderSheet();
  const sheet = $('sheet');
  const t = sheet.style.transform; sheet.style.transform = 'none';   // export em 1080×1440 reais
  await document.fonts.ready;
  const url = await htmlToImage.toPng(sheet, { width: 1080, height: 1440, pixelRatio: 1, cacheBust: true });
  sheet.style.transform = t; CUR = prev;
  return url;
}
async function exportPng() {
  const url = await renderSlideToPng(CUR);
  const a = document.createElement('a'); a.href = url; a.download = `${slugify(PROJ.nome)}-slide-${CUR + 1}.png`; a.click();
  renderSheet();
}
async function exportZip() {
  const zip = new JSZip();
  for (let i = 0; i < PROJ.slides.length; i++) {
    const url = await renderSlideToPng(i);
    zip.file(`slide-${String(i + 1).padStart(2, '0')}.png`, url.split(',')[1], { base64: true });
  }
  const blob = await zip.generateAsync({ type: 'blob' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `${slugify(PROJ.nome)}.zip`; a.click();
  renderSheet();
}
const slugify = (s) => String(s || 'carrossel').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'carrossel';

// ---------- persistência ----------
let saveT = null;
function save() { clearTimeout(saveT); saveT = setTimeout(() => { try { localStorage.setItem(LS_KEY, JSON.stringify(PROJ)); } catch (_) {} }, 400); }
function load() { try { const r = localStorage.getItem(LS_KEY); return r ? JSON.parse(r) : null; } catch (_) { return null; } }

function renderAll() { renderStrip(); renderSheet(); renderControls(); }

// ---------- boot ----------
function boot() {
  buildTopNav('studio');
  bindShellControls();
  applyTheme(currentTheme(), false);
  PROJ = load() || defaultProject();
  $('proj-nome').value = PROJ.nome || 'Novo carrossel';
  $('proj-nome').addEventListener('input', () => { PROJ.nome = $('proj-nome').value; save(); });
  $('add-slide').addEventListener('click', addSlideAfter);
  $('add-slide-m') && $('add-slide-m').addEventListener('click', () => { addSlideAfter(); if (typeof closeDrawer === 'function') closeDrawer(); });
  document.querySelectorAll('.preset-btn').forEach((b) => b.addEventListener('click', () => {
    const p = PRESETS[b.dataset.preset]; if (!p) return;
    if (!confirm(`Aplicar o preset "${p.nome}"? Isso substitui os slides atuais.`)) return;
    PROJ = JSON.parse(JSON.stringify(p)); CUR = 0; SEL = 'headline'; $('proj-nome').value = PROJ.nome; save(); renderAll();
  }));
  $('export-png').addEventListener('click', () => exportPng().catch((e) => alert('Falha ao exportar: ' + e)));
  $('export-zip').addEventListener('click', () => exportZip().catch((e) => alert('Falha ao exportar: ' + e)));
  bindImageInput();
  window.addEventListener('resize', scaleSheet);
  window.addEventListener('load', scaleSheet);   // re-escala após o layout assentar
  renderAll();
  requestAnimationFrame(scaleSheet);              // garante escala correta no 1º paint
  lucide.createIcons();
}
document.addEventListener('DOMContentLoaded', boot);
