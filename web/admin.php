<?php
require __DIR__ . '/inc/guard.php';
$me   = require_role('admin');
$csrf = csrf_token();
$nav  = pages_for_role($me['role']);   // recursos visíveis no menu
?>
<!DOCTYPE html>
<html lang="pt-BR" class="dark">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Administração · Painel Emaús</title>
  <link rel="icon" type="image/png" href="assets/emaus-icon-white.png" />
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Space+Grotesk:wght@500;600;700&display=swap" rel="stylesheet" />
  <script src="https://cdn.tailwindcss.com/3.4.17"></script>
  <script src="https://unpkg.com/lucide@latest"></script>
  <script src="tailwind-config.js"></script>
  <link rel="stylesheet" href="theme.css" />
  <style>
    .inp{ width:100%; background:rgba(255,255,255,.05); border:1px solid var(--line,rgba(255,255,255,.12));
          border-radius:10px; padding:9px 12px; font-size:14px; color:#e2e8f0; outline:none; }
    .inp:focus{ border-color:#3b82f6; }
    html.light .inp{ background:#fff; color:#0b1220; border-color:rgba(15,23,42,.14); }
    .badge{ font-size:11px; font-weight:600; padding:2px 9px; border-radius:999px; }
    .b-admin{ background:rgba(139,92,246,.18); color:#c4b5fd; }
    .b-analitico{ background:rgba(59,130,246,.18); color:#93c5fd; }
    .b-loja{ background:rgba(16,185,129,.18); color:#6ee7b7; }
    .b-social{ background:rgba(236,72,153,.18); color:#f9a8d4; }
    .b-membro{ background:rgba(148,163,184,.18); color:#cbd5e1; }
    .b-ficha{ background:rgba(245,158,11,.18); color:#fcd34d; }
  </style>
</head>
<body class="font-sans text-slate-200 antialiased">
  <div id="aurora" aria-hidden="true"><span class="aur-a"></span><span class="aur-b"></span><span class="aur-c"></span><span class="aur-d"></span></div>
  <div id="stars" aria-hidden="true"></div>

  <div class="flex min-h-screen">
    <aside class="hidden lg:flex w-64 shrink-0 flex-col lg-strong sticky top-0 h-screen">
      <div class="flex items-center gap-3 px-6 h-20">
        <div class="grid place-items-center w-10 h-10 rounded-xl bg-ink-700 border border-line p-1.5">
          <img src="assets/emaus-icon-white.png" alt="Coletivo Emaús" class="brand-logo w-full h-full object-contain" />
        </div>
        <div><p class="font-display font-bold text-white leading-tight">Emaús</p><p class="text-xs text-slate-400 leading-tight">Painel</p></div>
      </div>
      <div class="px-3 pt-4 pb-2">
        <p class="px-3 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500">Páginas</p>
        <nav class="space-y-1 text-sm">
          <?php foreach ($nav as $res): [$file,$label,$ico] = PAGE_META[$res]; $on = $res==='admin'; ?>
            <a href="<?= h($file) ?>" class="nav-link flex items-center gap-3 rounded-xl px-3 py-2.5 transition-colors cursor-pointer <?= $on ? 'active' : 'text-slate-400 hover:text-white hover:bg-ink-700/60' ?>">
              <i data-lucide="<?= h($ico) ?>" class="nav-ico w-4 h-4"></i><span><?= h($label) ?></span>
            </a>
          <?php endforeach; ?>
        </nav>
      </div>
      <div class="mt-auto p-4">
        <a href="api/logout.php" class="glass flex items-center gap-2 rounded-xl px-3 py-2.5 text-sm text-slate-300 hover:text-white"><i data-lucide="log-out" class="w-4 h-4"></i> Sair</a>
      </div>
    </aside>

    <main class="flex-1 min-w-0">
      <header class="sticky top-0 z-30 lg-strong">
        <div class="px-4 sm:px-8 flex items-center gap-3 h-16 lg:h-20">
          <button id="hamburger" class="lg:hidden glass rounded-xl p-2 cursor-pointer text-white shrink-0" aria-label="Abrir menu" aria-expanded="false"><i data-lucide="menu" class="w-5 h-5"></i></button>
          <div class="min-w-0">
            <h1 class="font-display text-xl lg:text-2xl font-bold text-white flex items-center gap-2"><i data-lucide="shield" class="w-5 h-5 text-brand-violet"></i> Administração</h1>
            <p class="text-xs text-slate-400">Cadastro de usuários e permissões</p>
          </div>
          <div class="ml-auto flex items-center gap-2">
            <button id="btn-add" class="rounded-xl px-3 py-2 text-sm font-medium text-white bg-brand-blue/90 hover:bg-brand-blue flex items-center gap-2"><i data-lucide="user-plus" class="w-4 h-4"></i><span class="hidden sm:inline">Adicionar</span></button>
            <button id="theme-toggle" class="glass rounded-xl p-2 text-slate-300 hover:text-white" title="Tema"><span id="theme-icon-wrap"><i data-lucide="sun" class="w-5 h-5"></i></span></button>
            <a href="api/logout.php" class="glass inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-sm text-slate-300 hover:text-white"><i data-lucide="log-out" class="w-4 h-4"></i><span class="hidden md:inline">Sair</span></a>
          </div>
        </div>
      </header>

      <div class="px-4 sm:px-8 py-6 max-w-[1000px] mx-auto space-y-5">
        <div class="card rounded-2xl overflow-hidden">
          <div class="overflow-x-auto">
            <table class="w-full text-sm">
              <thead class="text-slate-400 border-b border-line">
                <tr class="text-left">
                  <th class="px-4 py-3 font-medium">Usuário</th>
                  <th class="px-4 py-3 font-medium">Papel</th>
                  <th class="px-4 py-3 font-medium">Status</th>
                  <th class="px-4 py-3 font-medium hidden sm:table-cell">Último acesso</th>
                  <th class="px-4 py-3 font-medium text-right">Ações</th>
                </tr>
              </thead>
              <tbody id="user-rows"></tbody>
            </table>
          </div>
        </div>
        <p class="text-xs text-slate-500 flex items-start gap-2"><i data-lucide="info" class="w-4 h-4 mt-0.5 shrink-0"></i>
          <span><b>admin</b> vê tudo · <b>analítico</b> vê tudo menos esta página · <b>loja</b> só a Gestão · <b>social</b> vê Orgânico, Anúncios e só a aba Tráfego×Vendas da Gestão · <b>membro</b> só o Orgânico · <b>vendedor</b> só Clientes &amp; Vendas e Produtos da Gestão · <b>ficha</b> só a Ficha Técnica e Produção. Cada login exige código no e-mail.</span></p>

        <?php
          // ---- Diagnóstico de sessão (só caminhos e booleanos — NUNCA segredos) ----
          $__c   = $GLOBALS['CFG'];
          $__sp  = (string)($__c['SESSION_PATH'] ?? '');
          $__eff = (string)session_save_path();
          $__ok  = ($__sp !== '' && @realpath($__eff) !== false && @realpath($__eff) === @realpath($__sp));
          $__privW = ($__c['PRIV_DIR'] ?? '') !== '' && is_writable($__c['PRIV_DIR']);
          $__dbDirW = is_writable(dirname((string)($__c['DB_PATH'] ?? '/')));
          $__dbEx  = is_file((string)($__c['DB_PATH'] ?? ''));
          $yn = function(bool $b){ return $b
            ? '<span class="badge b-loja">sim</span>'
            : '<span class="badge" style="background:rgba(239,68,68,.18);color:#fca5a5">não</span>'; };
        ?>
        <div class="card rounded-2xl p-5">
          <h2 class="font-display font-bold text-white flex items-center gap-2 mb-1"><i data-lucide="activity" class="w-4 h-4 text-brand-blue"></i> Diagnóstico de sessão</h2>
          <p class="text-xs text-slate-500 mb-3">Se “path próprio aplicado” estiver <b>não</b>, a sessão pode cair no dir compartilhado e desconectar cedo (ver Plano 037).</p>
          <div class="overflow-x-auto">
            <table class="w-full text-sm">
              <tbody class="divide-y divide-line">
                <tr><td class="py-2 pr-4 text-slate-400">Versão do PHP</td><td class="py-2 text-slate-200"><?= h(PHP_VERSION) ?></td></tr>
                <tr><td class="py-2 pr-4 text-slate-400">SESSION_PATH configurado</td><td class="py-2 text-slate-200 font-mono text-xs break-all"><?= h($__sp !== '' ? $__sp : '(vazio)') ?></td></tr>
                <tr><td class="py-2 pr-4 text-slate-400">save_path efetivo</td><td class="py-2 text-slate-200 font-mono text-xs break-all"><?= h($__eff) ?></td></tr>
                <tr><td class="py-2 pr-4 text-slate-400">path próprio aplicado</td><td class="py-2"><?= $yn($__ok) ?></td></tr>
                <tr><td class="py-2 pr-4 text-slate-400">PRIV_DIR gravável</td><td class="py-2"><?= $yn($__privW) ?></td></tr>
                <tr><td class="py-2 pr-4 text-slate-400">pasta do banco gravável</td><td class="py-2"><?= $yn($__dbDirW) ?></td></tr>
                <tr><td class="py-2 pr-4 text-slate-400">banco existe</td><td class="py-2"><?= $yn($__dbEx) ?></td></tr>
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </main>
  </div>

  <!-- ===== MENU MOBILE (drawer) ===== -->
  <div id="drawer" class="fixed inset-0 z-50 hidden lg:hidden" role="dialog" aria-modal="true" aria-label="Menu de navegação">
    <div id="drawer-backdrop" class="absolute inset-0 bg-black/50 backdrop-blur-sm"></div>
    <aside id="drawer-panel" class="lg-strong absolute left-0 top-0 h-full w-72 max-w-[82%] p-4 flex flex-col">
      <div class="flex items-center gap-3 mb-5">
        <div class="grid place-items-center w-10 h-10 rounded-xl bg-ink-700 border border-line p-1.5 shrink-0">
          <img src="assets/emaus-icon-white.png" alt="Coletivo Emaús" class="brand-logo w-full h-full object-contain" />
        </div>
        <div class="leading-tight"><p class="font-display font-bold text-white">Emaús</p><p class="text-xs text-slate-400">Painel</p></div>
        <button id="drawer-close" class="ml-auto glass rounded-lg p-2 cursor-pointer text-slate-300 hover:text-white" aria-label="Fechar menu"><i data-lucide="x" class="w-5 h-5"></i></button>
      </div>
      <p class="px-1 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500">Páginas</p>
      <nav class="space-y-1 text-sm pr-1">
        <?php foreach ($nav as $res): [$file,$label,$ico] = PAGE_META[$res]; $on = $res==='admin'; ?>
          <a href="<?= h($file) ?>" class="nav-link flex items-center gap-3 rounded-xl px-3 py-2.5 transition-colors cursor-pointer <?= $on ? 'active' : 'text-slate-400 hover:text-white hover:bg-ink-700/60' ?>">
            <i data-lucide="<?= h($ico) ?>" class="nav-ico w-4 h-4"></i><span><?= h($label) ?></span>
          </a>
        <?php endforeach; ?>
      </nav>
      <div class="mt-auto pt-3 border-t border-line">
        <a href="api/logout.php" class="glass flex items-center gap-2 rounded-xl px-3 py-2.5 text-sm text-slate-300 hover:text-white"><i data-lucide="log-out" class="w-4 h-4"></i> Sair</a>
      </div>
    </aside>
  </div>

  <!-- modal add/editar -->
  <div id="modal" class="fixed inset-0 z-50 hidden grid place-items-center px-4">
    <div id="modal-bg" class="absolute inset-0 bg-black/55 backdrop-blur-sm"></div>
    <div class="lg-strong relative rounded-2xl w-full max-w-md p-6 space-y-4">
      <h3 id="modal-title" class="font-display text-lg font-bold text-white">Adicionar usuário</h3>
      <input type="hidden" id="u-id" />
      <label class="block"><span class="text-xs font-semibold text-slate-400">E-mail</span><input id="u-email" type="email" class="inp mt-1" placeholder="pessoa@exemplo.com" /></label>
      <label class="block"><span class="text-xs font-semibold text-slate-400">Nome</span><input id="u-name" class="inp mt-1" placeholder="Nome da pessoa" /></label>
      <label class="block"><span class="text-xs font-semibold text-slate-400">Papel</span>
        <select id="u-role" class="inp mt-1">
          <option value="admin">Administrador — vê tudo</option>
          <option value="analitico">Analítico — tudo menos admin</option>
          <option value="loja">Loja — só a página de Gestão</option>
          <option value="social">Social Media — Orgânico, Anúncios e Tráfego×Vendas</option>
          <option value="membro">Membro — só o Orgânico</option>
          <option value="vendedor">Vendedor — só Clientes &amp; Vendas e Produtos (Gestão)</option>
          <option value="ficha">Ficha Técnica — só a Ficha e Produção</option>
        </select>
      </label>
      <label class="flex items-center gap-2 text-sm text-slate-300"><input type="checkbox" id="u-active" class="w-4 h-4" checked> Ativo (pode entrar)</label>
      <div id="modal-msg" class="text-sm text-brand-red hidden"></div>
      <div class="flex gap-2 pt-1">
        <button id="u-save" class="flex-1 rounded-xl px-4 py-2.5 text-sm font-medium text-white bg-brand-blue hover:bg-brand-blue/90">Salvar</button>
        <button id="u-cancel" class="rounded-xl px-4 py-2.5 text-sm text-slate-300 glass hover:text-white">Cancelar</button>
      </div>
    </div>
  </div>

  <script>window.__CSRF = <?= json_encode($csrf) ?>;</script>
  <script src="app-shared.js"></script>
  <script src="app-admin.js"></script>
</body>
</html>
