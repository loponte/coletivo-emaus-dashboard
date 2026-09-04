<?php
/* Plano 268: modais compartilhados pelas três páginas da área Processos. */

function modal_fichas(): void { ?>
  <!-- modal "todas as fichas" -->
  <div id="modal-fichas" class="fixed inset-0 z-50 hidden grid place-items-center px-4 no-print" role="dialog" aria-modal="true" aria-label="Todas as fichas">
    <div id="modal-fichas-bg" class="absolute inset-0 bg-black/55 backdrop-blur-sm"></div>
    <div class="lg-strong relative rounded-2xl w-full max-w-lg p-6 space-y-4 max-h-[80vh] flex flex-col">
      <div class="flex items-center justify-between gap-3"><h3 class="font-display text-lg font-bold text-white">Todas as fichas</h3><button type="button" id="modal-fichas-close" class="glass rounded-lg p-1.5 text-slate-300 hover:text-white"><i data-lucide="x" class="w-4 h-4"></i></button></div>
      <input id="modal-fichas-search" class="inp" placeholder="Buscar por cliente, nome ou referência..." />
      <div id="modal-fichas-list" class="flex-1 overflow-y-auto space-y-1 text-sm"></div>
    </div>
  </div>
<?php }

function modal_peek(): void { ?>
  <!-- Plano 054/268: preview read-only da ficha a partir da produção. -->
  <div id="modal-peek" class="fixed inset-0 z-50 hidden grid place-items-center px-4 py-6 no-print" role="dialog" aria-modal="true" aria-label="Ficha">
    <div id="modal-peek-bg" class="absolute inset-0 bg-black/55 backdrop-blur-sm"></div>
    <div class="lg-strong relative rounded-2xl w-full max-w-md p-5 space-y-3 max-h-[92vh] flex flex-col">
      <div class="flex items-start justify-between gap-3"><div class="min-w-0"><h3 id="modal-peek-title" class="font-display text-base font-bold text-white truncate">Ficha</h3><p id="modal-peek-meta" class="text-[11px] text-slate-400 truncate"></p></div><button type="button" id="modal-peek-close" aria-label="Fechar" class="glass rounded-lg p-1.5 text-slate-300 hover:text-white shrink-0 cursor-pointer"><i data-lucide="x" class="w-4 h-4"></i></button></div>
      <div id="modal-peek-sheet-wrap" class="overflow-y-auto transition-opacity"><div class="ficha-sheet" id="pk-sheet"><img class="plate" src="assets/ficha_walk_2026v3_plate.png" alt="Ficha de produção" /></div></div>
    </div>
  </div>
<?php }

function modal_etapa(): void { ?>
  <!-- Plano 054/268: editar etapa (data + observação). -->
  <div id="modal-etapa" class="fixed inset-0 z-50 hidden grid place-items-center px-4 no-print" role="dialog" aria-modal="true" aria-label="Editar etapa">
    <div id="modal-etapa-bg" class="absolute inset-0 bg-black/55 backdrop-blur-sm"></div>
    <div class="lg-strong relative rounded-2xl w-full max-w-sm p-6 space-y-4">
      <div class="flex items-center justify-between gap-3"><h3 id="modal-etapa-title" class="font-display text-lg font-bold text-white">Etapa</h3><button type="button" id="modal-etapa-close" aria-label="Fechar" class="glass rounded-lg p-2.5 text-slate-300 hover:text-white cursor-pointer"><i data-lucide="x" class="w-5 h-5"></i></button></div>
      <div id="modal-etapa-datewrap"><label class="lbl" for="modal-etapa-date">Data em que foi concluída</label><input type="date" id="modal-etapa-date" class="inp" /></div>
      <p id="modal-etapa-hint" class="text-[11px] text-slate-500"></p>
      <div><label class="lbl" for="modal-etapa-obs">Observação</label><textarea id="modal-etapa-obs" rows="3" maxlength="500" class="inp" style="resize:none" placeholder="Ex.: faltou linha preta, cliente pediu ajuste na estamparia…"></textarea></div>
      <div class="flex items-center justify-end gap-2"><button type="button" id="modal-etapa-cancel" class="glass rounded-xl px-3 py-2 text-sm text-slate-300 hover:text-white cursor-pointer">Cancelar</button><button type="button" id="modal-etapa-save" class="rounded-xl px-3 py-2 text-sm font-medium text-white bg-brand-blue/90 hover:bg-brand-blue cursor-pointer">Salvar</button></div>
    </div>
  </div>
<?php }

function modal_concluir(): void { ?>
  <!-- Plano 210/268: concluir etapa com a meta pré-preenchida. -->
  <div id="modal-concluir" class="fixed inset-0 z-50 hidden grid place-items-center px-4 no-print" role="dialog" aria-modal="true" aria-label="Concluir etapa">
    <div id="modal-concluir-bg" class="absolute inset-0 bg-black/55 backdrop-blur-sm"></div>
    <div class="lg-strong relative rounded-2xl w-full max-w-sm p-6 space-y-4">
      <div class="flex items-center justify-between gap-3"><h3 id="modal-concluir-title" class="font-display text-lg font-bold text-white">Concluir etapa</h3><button type="button" id="modal-concluir-close" aria-label="Fechar" class="glass rounded-lg p-2.5 text-slate-300 hover:text-white cursor-pointer"><i data-lucide="x" class="w-5 h-5"></i></button></div>
      <p id="modal-concluir-hint" class="text-[11px] text-slate-500"></p>
      <div><label class="lbl" for="modal-concluir-qtd">Quantidade feita</label><input type="number" min="0" step="1" id="modal-concluir-qtd" class="inp" /><p class="text-[11px] text-slate-500 mt-1">Deixe como está se você concluiu o que a ficha pede.</p></div>
      <p id="modal-concluir-msg" class="hidden text-sm"></p>
      <div class="flex items-center justify-end gap-2"><button type="button" id="modal-concluir-cancel" class="glass rounded-xl px-3 py-2 text-sm text-slate-300 hover:text-white cursor-pointer">Cancelar</button><button type="button" id="modal-concluir-ok" class="rounded-xl px-3 py-2 text-sm font-medium text-white bg-brand-blue/90 hover:bg-brand-blue cursor-pointer">Confirmar</button></div>
    </div>
  </div>
<?php }

function modal_ajuste(): void { ?>
  <!-- Plano 268: editor manual de quantidade (só admin/analítico). -->
  <div id="modal-ajuste" class="fixed inset-0 z-50 hidden grid place-items-center px-4 no-print" role="dialog" aria-modal="true" aria-label="Ajustar quantidade">
    <div id="modal-ajuste-bg" class="absolute inset-0 bg-black/55 backdrop-blur-sm"></div>
    <?php /* Plano 228 — o grid infantil chega a nove linhas; o invólucro rolável
             mantém "Salvar ajuste" alcançável em telas pequenas. */ ?>
    <div class="lg-strong relative rounded-2xl w-full max-w-md p-6 space-y-4 max-h-[85vh] overflow-y-auto">
      <div class="flex items-center justify-between gap-3"><h3 id="modal-ajuste-title" class="font-display text-lg font-bold text-white">Ajustar quantidade</h3><button type="button" id="modal-ajuste-close" aria-label="Fechar" class="glass rounded-lg p-2.5 text-slate-300 hover:text-white cursor-pointer"><i data-lucide="x" class="w-5 h-5"></i></button></div>
      <p class="text-[11px] text-slate-500">Escreva o total que cada tamanho passa a ter. Fica registrado quem alterou. Nunca abaixo de 0.</p>
      <div><label class="lbl" for="modal-ajuste-etapa">Etapa</label><select id="modal-ajuste-etapa" class="inp"></select></div>
      <div id="modal-ajuste-grid" class="space-y-1.5"></div>
      <div><label class="lbl" for="modal-ajuste-obs">Motivo (fica no registro)</label><input type="text" id="modal-ajuste-obs" maxlength="200" class="inp" placeholder="Ex.: recontagem, peça perdida, erro de apontamento…" /></div>
      <p id="modal-ajuste-msg" class="hidden text-sm"></p>
      <div class="flex items-center justify-end gap-2"><button type="button" id="modal-ajuste-cancel" class="glass rounded-xl px-3 py-2 text-sm text-slate-300 hover:text-white cursor-pointer">Cancelar</button><button type="button" id="modal-ajuste-save" class="rounded-xl px-3 py-2 text-sm font-medium text-white bg-brand-blue/90 hover:bg-brand-blue cursor-pointer">Salvar ajuste</button></div>
    </div>
  </div>
<?php }

function modal_leave(): void { ?>
  <!-- Plano 106/268: aviso de ficha não salva ao trocar/criar ficha. -->
  <div id="modal-leave" class="fixed inset-0 z-50 hidden grid place-items-center px-4 no-print" role="dialog" aria-modal="true" aria-label="Ficha não salva">
    <div id="modal-leave-bg" class="absolute inset-0 bg-black/55 backdrop-blur-sm"></div>
    <div class="lg-strong relative rounded-2xl w-full max-w-sm p-6 space-y-4">
      <div class="flex items-center gap-2"><i data-lucide="alert-triangle" class="w-5 h-5 text-brand-amber"></i><h3 class="font-display text-lg font-bold text-white">Ficha não salva</h3></div>
      <p class="text-sm text-slate-400">Você tem alterações não salvas nesta ficha. Se sair, elas se perdem.</p>
      <div class="flex flex-col gap-2"><button type="button" id="modal-leave-save" class="rounded-xl px-3 py-2.5 text-sm font-medium text-white bg-brand-blue/90 hover:bg-brand-blue cursor-pointer">Salvar e continuar</button><button type="button" id="modal-leave-discard" class="glass rounded-xl px-3 py-2.5 text-sm text-slate-300 hover:text-white cursor-pointer">Sair sem salvar</button><button type="button" id="modal-leave-cancel" class="rounded-xl px-3 py-2.5 text-sm text-slate-400 hover:text-white cursor-pointer">Cancelar</button></div>
    </div>
  </div>
<?php }

function modal_arquivo(): void { ?>
  <!-- Plano 268: arquivo das fichas concluídas. -->
  <div id="modal-arquivo" class="fixed inset-0 z-50 hidden grid place-items-center px-4 py-6 no-print" role="dialog" aria-modal="true" aria-label="Fichas concluídas">
    <div id="modal-arquivo-bg" class="absolute inset-0 bg-black/55 backdrop-blur-sm"></div>
    <div class="lg-strong relative rounded-2xl w-full max-w-3xl p-5 space-y-3 max-h-[88vh] flex flex-col">
      <div class="flex items-start justify-between gap-3"><div class="min-w-0"><h3 class="font-display text-base font-bold text-white">Fichas concluídas</h3><p id="modal-arquivo-sub" class="text-[11px] text-slate-400"></p></div><button type="button" id="modal-arquivo-close" aria-label="Fechar" class="glass rounded-lg p-2.5 text-slate-300 hover:text-white shrink-0 cursor-pointer"><i data-lucide="x" class="w-5 h-5"></i></button></div>
      <div id="modal-arquivo-lista" class="overflow-y-auto"></div>
    </div>
  </div>
<?php }

function modal_proc(): void { ?>
  <?php /* Plano 268 — processo editável no Painel, usando o mesmo prodCard(). */ ?>
  <div id="modal-proc" class="fixed inset-0 z-50 hidden grid place-items-center px-4 py-6 no-print" role="dialog" aria-modal="true" aria-label="Processo da ficha">
    <div id="modal-proc-bg" class="absolute inset-0 bg-black/55 backdrop-blur-sm"></div>
    <div class="lg-strong relative rounded-2xl w-full max-w-2xl p-5 space-y-3 max-h-[88vh] flex flex-col">
      <div class="flex items-start justify-between gap-3"><div class="min-w-0"><h3 id="modal-proc-title" class="font-display text-base font-bold text-white truncate">Processo</h3><p id="modal-proc-meta" class="text-[11px] text-slate-400 truncate"></p></div><button type="button" id="modal-proc-close" aria-label="Fechar" class="glass rounded-lg p-2.5 text-slate-300 hover:text-white shrink-0 cursor-pointer"><i data-lucide="x" class="w-5 h-5"></i></button></div>
      <div id="modal-proc-body" class="overflow-y-auto"></div>
      <div class="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-line"><a id="modal-proc-abrir" href="ficha.php" class="text-[12px] text-brand-blue hover:underline">Abrir a ficha →</a><button type="button" id="modal-proc-del" class="text-[12px] inline-flex items-center gap-1 text-slate-400 hover:text-brand-red cursor-pointer"><i data-lucide="trash-2" class="w-3.5 h-3.5"></i>Excluir esta ficha</button></div>
    </div>
  </div>
<?php }
