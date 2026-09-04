<?php
/* Plano 268: shell próprio da área Processos, sem o menu principal. */

function processos_nav_links(array $me, string $ativo, string $sufixo = ''): void {
  $links = [
    ['painel', 'painel.php', 'factory', 'Painel · Ficha técnica'],
  ];
  if (role_can((string) $me['role'], 'ficha')) {
    $links[] = ['ficha', 'ficha.php', 'clipboard-list', 'Ficha'];
    $links[] = ['producao', 'producao.php', 'workflow', 'Produção'];
  }
  foreach ($links as [$chave, $href, $icone, $rotulo]) {
    $classe = $ativo === $chave ? 'active' : 'text-slate-400 hover:text-white hover:bg-ink-700/60';
    ?>
    <a href="<?= h($href) ?>" class="nav-link flex items-center gap-3 rounded-xl px-3 py-2.5 min-h-11 <?= h($classe) ?>">
      <i data-lucide="<?= h($icone) ?>" class="nav-ico w-4 h-4"></i><span><?= h($rotulo) ?></span>
      <?php if ($chave === 'producao'): ?><span id="procnav-prod-count<?= h($sufixo) ?>" class="ml-auto text-[11px] text-slate-500"></span><?php endif; ?>
    </a>
    <?php
  }
}

function shell_sidebar_processos(array $me, string $ativo, string $classes = ''): void {
  $classes = trim('hidden lg:flex w-64 shrink-0 flex-col lg-strong sticky top-0 h-screen ' . $classes);
  ?>
  <aside class="<?= h($classes) ?>">
    <a href="<?= h(default_page_for($me['role'])) ?>" title="Voltar ao início" class="flex items-center gap-3 px-6 h-20 focus:outline-none focus:ring-2 focus:ring-brand-blue/40">
      <div class="grid place-items-center w-10 h-10 rounded-xl bg-ink-700 border border-line p-1.5">
        <img src="assets/emaus-icon-white.png" alt="Logo Coletivo Emaús" class="brand-logo w-full h-full object-contain" />
      </div>
      <div><p class="font-display font-bold text-white leading-tight">Emaús</p><p class="text-xs text-slate-400 leading-tight">Ficha técnica</p></div>
    </a>
    <div class="px-3 pt-3">
      <a id="proc-voltar" href="<?= h(default_page_for($me['role'])) ?>" class="nav-link flex items-center gap-3 rounded-xl px-3 py-2.5 min-h-11 text-slate-400 hover:text-white hover:bg-ink-700/60"><i data-lucide="arrow-left" class="nav-ico w-4 h-4"></i><span>Voltar ao painel</span></a>
    </div>
    <div class="px-3 pt-3 pb-2">
      <p class="px-3 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500">Ficha técnica</p>
      <nav id="procnav" class="space-y-1 text-sm"><?php processos_nav_links($me, $ativo); ?></nav>
    </div>
    <p class="px-6 pt-4 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500">Fichas salvas</p>
    <div class="px-3 pb-2"><input id="saved-search" class="inp" placeholder="Buscar ficha…" autocomplete="off" /></div>
    <nav id="saved-list" class="flex-1 min-h-0 overflow-y-auto px-3 space-y-0.5 text-sm"></nav>
    <div class="px-3 pb-4 pt-1"><button type="button" id="btn-all-fichas" class="all-fichas-btn w-full glass rounded-xl px-3 py-2 text-xs text-slate-300 hover:text-white flex items-center justify-center gap-1.5"><span class="all-fichas-label">Todas as fichas</span><i data-lucide="arrow-right" class="w-3.5 h-3.5"></i></button></div>
  </aside>
  <?php
}

function shell_drawer_processos(array $me, string $ativo): void {
  ?>
  <div id="drawer" class="fixed inset-0 z-50 hidden lg:hidden" role="dialog" aria-modal="true" aria-label="Menu de navegação">
    <div id="drawer-backdrop" class="absolute inset-0 bg-black/50 backdrop-blur-sm"></div>
    <aside id="drawer-panel" class="lg-strong absolute left-0 top-0 h-full w-72 max-w-[82%] p-4 flex flex-col">
      <div class="flex items-center gap-3 mb-5">
        <a href="<?= h(default_page_for($me['role'])) ?>" title="Voltar ao início" class="flex items-center gap-3 min-w-0 focus:outline-none focus:ring-2 focus:ring-brand-blue/40 rounded-lg">
          <div class="grid place-items-center w-10 h-10 rounded-xl bg-ink-700 border border-line p-1.5 shrink-0"><img src="assets/emaus-icon-white.png" alt="Logo Coletivo Emaús" class="brand-logo w-full h-full object-contain" /></div>
          <div class="leading-tight"><p class="font-display font-bold text-white">Emaús</p><p class="text-xs text-slate-400">Ficha técnica</p></div>
        </a>
        <button id="drawer-close" class="ml-auto glass rounded-lg p-2 min-h-11 min-w-11 cursor-pointer text-slate-300 hover:text-white" aria-label="Fechar menu"><i data-lucide="x" class="w-5 h-5"></i></button>
      </div>
      <a id="proc-voltar-m" href="<?= h(default_page_for($me['role'])) ?>" class="nav-link flex items-center gap-3 rounded-xl px-3 py-2.5 min-h-11 text-slate-400 hover:text-white hover:bg-ink-700/60"><i data-lucide="arrow-left" class="nav-ico w-4 h-4"></i><span>Voltar ao painel</span></a>
      <p class="px-3 pt-3 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500">Ficha técnica</p>
      <nav id="procnav-mobile" class="space-y-1 text-sm pr-1"><?php processos_nav_links($me, $ativo, '-m'); ?></nav>
      <div class="my-2 border-t border-line"></div>
      <p class="px-1 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500">Fichas salvas</p>
      <input id="saved-search-m" class="inp mb-2" placeholder="Buscar ficha…" autocomplete="off" />
      <nav id="saved-list-m" class="flex-1 min-h-0 overflow-y-auto space-y-0.5 text-sm pr-1"></nav>
      <button type="button" id="btn-all-fichas-m" class="all-fichas-btn w-full mt-2 glass rounded-xl px-3 py-2 text-xs text-slate-300 hover:text-white flex items-center justify-center gap-1.5"><span class="all-fichas-label">Todas as fichas</span><i data-lucide="arrow-right" class="w-3.5 h-3.5"></i></button>
    </aside>
  </div>
  <?php
}
