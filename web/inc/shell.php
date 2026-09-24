<?php
/* Plano 264: shell compartilhado das 14 páginas protegidas. Os fragmentos HTML
   recebidos aqui são montados pelas próprias páginas e, por isso, já são confiáveis. */

/** Sidebar do desktop. $sub = rótulo sob "Emaús"; $extra = HTML depois do nav #topnav. */
function shell_sidebar(array $me, string $sub, string $extra = '', string $classes = ''): void {
  $classes = trim('hidden lg:flex w-64 shrink-0 flex-col lg-strong sticky top-0 h-screen ' . $classes);
  ?>
  <aside class="<?= h($classes) ?>">
    <a href="<?= h(default_page_for($me['role'])) ?>" title="Voltar ao início" class="flex items-center gap-3 px-6 h-20 focus:outline-none focus:ring-2 focus:ring-brand-blue/40">
      <div class="grid place-items-center w-10 h-10 rounded-xl bg-ink-700 border border-line p-1.5">
        <img src="assets/emaus-icon-white.png" alt="Logo Coletivo Emaús" class="brand-logo w-full h-full object-contain" />
      </div>
      <div>
        <p class="font-display font-bold text-white leading-tight">Emaús</p>
        <p class="text-xs text-slate-400 leading-tight"><?= h($sub) ?></p>
      </div>
    </a>
    <div class="px-3 pt-4 pb-2">
      <p class="px-3 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500">Páginas</p>
      <nav class="space-y-1 text-sm" id="topnav"></nav>
    </div>
    <?= $extra ?>
  </aside>
  <?php
}

/** Drawer mobile (#drawer + #drawer-panel). $extra = HTML depois de #topnav-mobile. */
function shell_drawer(array $me, string $sub, string $extra = '', string $classes = ''): void {
  $classes = trim('fixed inset-0 z-50 hidden lg:hidden ' . $classes);
  ?>
  <div id="drawer" class="<?= h($classes) ?>" role="dialog" aria-modal="true" aria-label="Menu de navegação">
    <div id="drawer-backdrop" class="absolute inset-0 bg-black/50 backdrop-blur-sm"></div>
    <aside id="drawer-panel" class="lg-strong absolute left-0 top-0 h-full w-72 max-w-[82%] p-4 flex flex-col">
      <div class="flex items-center gap-3 mb-5">
        <a href="<?= h(default_page_for($me['role'])) ?>" title="Voltar ao início" class="flex items-center gap-3 min-w-0 focus:outline-none focus:ring-2 focus:ring-brand-blue/40 rounded-lg">
          <div class="grid place-items-center w-10 h-10 rounded-xl bg-ink-700 border border-line p-1.5 shrink-0">
            <img src="assets/emaus-icon-white.png" alt="Logo Coletivo Emaús" class="brand-logo w-full h-full object-contain" />
          </div>
          <div class="leading-tight">
            <p class="font-display font-bold text-white">Emaús</p>
            <p class="text-xs text-slate-400"><?= h($sub) ?></p>
          </div>
        </a>
        <button id="drawer-close" class="ml-auto glass rounded-lg p-2 min-h-11 min-w-11 cursor-pointer text-slate-300 hover:text-white" aria-label="Fechar menu">
          <i data-lucide="x" class="w-5 h-5"></i>
        </button>
      </div>
      <p class="px-1 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500">Páginas</p>
      <nav id="topnav-mobile" class="space-y-1 text-sm pr-1"></nav>
      <?= $extra ?>
    </aside>
  </div>
  <?php
}

/** Header. $o: 'sub' (marca mobile), 'title', 'subtitle', 'subtitle_id', 'title_icon'
 *  (nome lucide), 'middle' (HTML que substitui o título), 'right' (HTML antes do
 *  chip), 'sair' (bool), 'classes' (extra no <header>) e 'marca_mobile' (bool).
 *  Plano 264: `middle` e `right` são fragmentos confiáveis da própria página. */
function shell_header(array $me, array $o = []): void {
  $o += [
    'sub' => '', 'title' => '', 'subtitle' => '', 'subtitle_id' => '',
    'title_icon' => '', 'middle' => '', 'right' => '', 'sair' => true,
    'classes' => '', 'marca_mobile' => true,
  ];
  $classes = trim('sticky top-0 z-30 lg-strong ' . (string) $o['classes']);
  $titleClass = $o['marca_mobile'] ? 'min-w-0 hidden lg:block' : 'min-w-0';
  ?>
  <header class="<?= h($classes) ?>">
    <div class="px-4 sm:px-8">
      <!-- min-h-16 (Rodada 7, achado 8 da auditoria): h-16 fixo cortava o título+subtítulo
           quando o texto quebrava em 2 linhas em 375px (ex.: "Produção (20)" em Processos) —
           a altura FIXA não cresce com o conteúdo, então o excesso vazava pra fora da faixa
           sticky, pra cima do topo do viewport. min-h ainda mantém 64px no caso normal (1
           linha), só cresce quando precisa. lg:h-20 fica intacto: o override de faixa
           compacta (Plano 263, theme.css ~192) força height:var(--hdr-h) só nesse breakpoint,
           e min-height ali competiria com o encolhimento proposital pra 64px. -->
      <div class="flex items-center gap-2 sm:gap-3 min-h-16 lg:h-20">
        <button id="hamburger" class="lg:hidden glass inline-flex items-center justify-center rounded-xl p-2 min-h-11 min-w-11 cursor-pointer text-white shrink-0 focus:outline-none focus:ring-2 focus:ring-brand-blue/40" aria-label="Abrir menu" aria-expanded="false">
          <i data-lucide="menu" class="w-5 h-5"></i>
        </button>
        <?php if ($o['marca_mobile']): ?>
          <a href="<?= h(default_page_for($me['role'])) ?>" title="Voltar ao início" class="lg:hidden flex items-center gap-2 min-w-0 min-h-11 focus:outline-none focus:ring-2 focus:ring-brand-blue/40">
            <img src="assets/emaus-icon-white.png" alt="Logo Coletivo Emaús" class="brand-logo w-7 h-7 object-contain shrink-0" />
            <div class="leading-tight min-w-0">
              <p class="font-display font-bold text-white text-sm leading-tight truncate">Emaús</p>
              <p class="text-[10px] text-slate-400 leading-tight"><?= h((string) $o['sub']) ?></p>
            </div>
          </a>
        <?php endif; ?>
        <?php if ($o['middle'] !== ''): ?>
          <?= $o['middle'] ?>
        <?php else: ?>
          <div class="<?= h($titleClass) ?>">
            <h1 class="font-display <?= $o['marca_mobile'] ? 'text-2xl' : 'text-xl lg:text-2xl' ?> font-bold text-white<?= $o['title_icon'] !== '' ? ' flex items-center gap-2' : '' ?>">
              <?php if ($o['title_icon'] !== ''): ?><i data-lucide="<?= h((string) $o['title_icon']) ?>" class="w-5 h-5 text-brand-violet"></i><?php endif; ?><?= h((string) $o['title']) ?>
            </h1>
            <?php if ($o['subtitle'] !== ''): ?><p class="text-xs text-slate-400"<?= $o['subtitle_id'] !== '' ? ' id="' . h((string) $o['subtitle_id']) . '"' : '' ?>><?= h((string) $o['subtitle']) ?></p><?php endif; ?>
          </div>
        <?php endif; ?>
        <div class="flex items-center gap-2 sm:gap-3 ml-auto shrink-0">
          <button type="button" data-tema-btn class="glass inline-flex items-center justify-center rounded-xl p-2 min-h-11 min-w-11 cursor-pointer text-slate-300 hover:text-white shrink-0 focus:outline-none focus:ring-2 focus:ring-brand-blue/40" aria-label="Alternar tema claro/escuro" title="Tema claro/escuro"><i data-lucide="moon" class="w-4 h-4"></i></button>
          <?= $o['right'] ?>
          <div class="hidden sm:block"><?= user_chip($me) ?></div>
          <?php if ($o['sair']): ?>
            <a href="api/logout.php" id="logout-btn" class="glass inline-flex items-center justify-center gap-1.5 min-h-11 min-w-11 rounded-xl px-2.5 sm:px-3 py-2 text-sm text-slate-300 hover:text-white shrink-0 focus:outline-none focus:ring-2 focus:ring-brand-red/40" title="Encerrar sessão">
              <i data-lucide="log-out" class="w-4 h-4"></i><span class="hidden md:inline">Sair</span>
            </a>
          <?php endif; ?>
        </div>
      </div>
    </div>
  </header>
  <?php
}
