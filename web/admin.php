<?php
require __DIR__ . '/inc/guard.php';
$me   = require_role('admin');
?>
<!DOCTYPE html>
<html lang="pt-BR">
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
    /* Plano 154: tema claro único. Estas regras eram escuras na base com um
       `html.light` sobrescrevendo; a variante deixou de existir, então o valor
       claro virou a base. As cores de badge eram texto CLARO sobre fundo
       translúcido (#c4b5fd etc.) — sobre branco ficariam ilegíveis; agora usam o
       mesmo tom da paleta `brand`, que passa 4,5:1. */
    .inp{ width:100%; background:#fff; border:1px solid var(--hairline);
          border-radius:10px; padding:9px 12px; font-size:14px; color:#14122b; outline:none; }
    .inp:focus{ border-color:#5b4be0; }
    .badge{ font-size:11px; font-weight:600; padding:2px 9px; border-radius:999px; }
    .b-admin{ background:rgba(109,40,217,.12); color:#6d28d9; }
    .b-analitico{ background:rgba(91,75,224,.12); color:#5b4be0; }
    .b-loja{ background:rgba(4,120,87,.12); color:#047857; }
    .b-social{ background:rgba(190,24,93,.12); color:#be185d; }
    .b-membro{ background:rgba(107,113,146,.14); color:#6b7192; }
    .b-ficha{ background:rgba(180,83,9,.12); color:#b45309; }
  </style>
</head>
<body class="font-sans text-slate-200 antialiased">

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
        <nav class="space-y-1 text-sm" id="topnav"></nav>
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
            <?php /* Nasce ESCONDIDO e só aparece se app-admin.js confirmar que quem está
                     logado é o dono. O contrário (nascer visível e sumir depois) faz o
                     botão piscar na tela de todo admin a cada carregamento — e um botão
                     que aparece e some convida a clicar rápido nele. */ ?>
            <button id="btn-add" class="hidden rounded-xl px-3 py-2 text-sm font-medium text-white bg-brand-blue/90 hover:bg-brand-blue flex items-center gap-2"><i data-lucide="user-plus" class="w-4 h-4"></i><span class="hidden sm:inline">Adicionar</span></button>
            <?= user_chip($me) ?>
            <a href="api/logout.php" class="glass inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-sm text-slate-300 hover:text-white"><i data-lucide="log-out" class="w-4 h-4"></i><span class="hidden md:inline">Sair</span></a>
          </div>
        </div>
      </header>

      <div class="px-4 sm:px-8 py-6 max-w-[1000px] mx-auto space-y-5">
        <?php /* Explica ao admin por que ele não tem os botões — sem isto a tela parece
                 quebrada para quem lembra deles ali. Nasce escondido e app-admin.js o
                 revela só para quem NÃO é o dono. */ ?>
        <div id="so-dono-aviso" class="hidden card rounded-2xl p-4 flex items-start gap-3">
          <i data-lucide="lock" class="w-4 h-4 mt-0.5 shrink-0 text-brand-amber"></i>
          <p class="text-sm text-slate-300">Esta lista está em <b>somente leitura</b> para você.
            Incluir, alterar e remover usuários é do dono do painel — fale com ele se
            alguém precisar de acesso. Todo o resto da Administração continua disponível.</p>
        </div>
        <div class="card rounded-2xl overflow-hidden">
          <div class="overflow-x-auto">
            <table class="w-full text-sm">
              <thead class="border-b border-line">
                <tr class="text-left text-[11px] uppercase tracking-wide text-slate-500">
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
      <nav class="space-y-1 text-sm pr-1" id="topnav-mobile"></nav>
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

  <?php nav_script($me); ?>
  <script src="app-shared.js"></script>
  <script src="app-admin.js"></script>
</body>
</html>
