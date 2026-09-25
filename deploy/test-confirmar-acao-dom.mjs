/* Plano 282: confirmação própria, sem dependências de navegador. */
import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const src = fs.readFileSync(new URL('../web/app-shared.js', import.meta.url), 'utf8');
const listeners = new Map();
let box = null;
const opener = { focus() { document.activeElement = opener; } };
const document = {
  documentElement: { classList: { contains: () => false } }, activeElement: opener,
  body: { appendChild(el) { box = el; } },
  createElement() {
    const cancel = { focus() { document.activeElement = cancel; }, hasAttribute: () => false, closest(s) { return s === '[data-confirmar-cancelar]' ? cancel : null; } };
    const accept = { focus() { document.activeElement = accept; }, hasAttribute: () => false, closest(s) { return s === '[data-confirmar-continuar]' ? accept : null; } };
    const el = { attrs: {}, events: {}, cancel, accept, removed: false,
      setAttribute(k, v) { this.attrs[k] = v; },
      addEventListener(k, fn) { this.events[k] = fn; },
      querySelector(s) { return s === '[data-confirmar-cancelar]' ? cancel : null; },
      querySelectorAll(s) { return s === 'button:not(:disabled)' ? [cancel, accept] : []; },
      remove() { this.removed = true; },
    };
    return el;
  },
  addEventListener(k, fn) { listeners.set(k, fn); },
  removeEventListener(k, fn) { if (listeners.get(k) === fn) listeners.delete(k); },
};
const ctx = { document, window: { __ROLE: '' }, console }; ctx.window = ctx;
vm.createContext(ctx); vm.runInContext(src, ctx);
const click = (target) => { let stopped = false; box.events.click({ target, stopPropagation() { stopped = true; } }); assert.equal(stopped, true); };
const key = (k, shiftKey = false) => { let prevented = false, stopped = false;
  listeners.get('keydown')({ key: k, shiftKey, preventDefault() { prevented = true; }, stopPropagation() { stopped = true; } });
  return { prevented, stopped };
};

let p = ctx.confirmarAcao({ titulo: '<Perigo>', texto: 'Emite nota', perigo: true });
assert.equal(box.attrs.role, 'dialog'); assert.equal(box.attrs['aria-modal'], 'true');
assert.match(box.innerHTML, /lg-strong rounded-2xl/);
assert.match(box.innerHTML, /max-h-\[calc\(100dvh-3rem\)\] overflow-y-auto/, 'diálogo cabe no viewport móvel com rolagem');
assert.match(box.innerHTML, /bg-black\/55 backdrop-blur-sm/);
assert.match(box.innerHTML, /bg-brand-red/);
assert.match(box.innerHTML, /&lt;Perigo&gt;/); assert.doesNotMatch(box.innerHTML, /<Perigo>/);
assert.equal(document.activeElement, box.cancel, 'foco inicial no Cancelar');
key('Tab', true); assert.equal(document.activeElement, box.accept, 'foco preso ao voltar');
key('Tab'); assert.equal(document.activeElement, box.cancel, 'foco preso ao avançar');
click(box.accept); assert.equal(await p, true); assert.equal(document.activeElement, opener);
assert.equal(listeners.has('keydown'), false, 'listener removido');

// Plano 303 — `nota` opcional: linha discreta abaixo do texto, escapada; sem nota, não existe
assert.doesNotMatch(box.innerHTML, /data-confirmar-nota/, 'sem nota: nenhum parágrafo de nota');
p = ctx.confirmarAcao({ titulo: 'Salvar tudo', texto: 'Estoque G: 12 → 20 un', nota: 'Passa a ter <estoque> próprio' });
assert.match(box.innerHTML, /<p data-confirmar-nota class="text-xs text-slate-400[^"]*">Passa a ter &lt;estoque&gt; próprio<\/p>/, 'nota: parágrafo discreto e escapado');
click(box.cancel); assert.equal(await p, false);

p = ctx.confirmarAcao({ titulo: 'Situação', texto: 'Muda situação' });
click(box.cancel); assert.equal(await p, false); assert.equal(document.activeElement, opener);

p = ctx.confirmarAcao({ titulo: 'Situação', texto: 'Muda situação' });
const bg = { hasAttribute: (x) => x === 'data-confirmar-fundo', closest: () => null };
click(bg); assert.equal(await p, false); assert.equal(document.activeElement, opener);

p = ctx.confirmarAcao({ titulo: 'Situação', texto: 'Muda situação' });
const esc = key('Escape'); assert.equal(esc.prevented, true); assert.equal(esc.stopped, true);
assert.equal(await p, false); assert.equal(document.activeElement, opener);

console.log('test-confirmar-acao-dom: TODOS OS CHECKS PASSARAM');
