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
    .b-gestor{ background:rgba(91,75,224,.12); color:#5b4be0; }     /* Plano 255 */
    .b-vendedor{ background:rgba(4,120,87,.12); color:#047857; }
    .b-midia{ background:rgba(190,24,93,.12); color:#be185d; }
    .b-loja{ background:rgba(4,120,87,.12); color:#047857; }        /* usada pelo "sim" do diagnóstico */
    .b-ficha{ background:rgba(180,83,9,.12); color:#b45309; }
    .b-anuncios{ background:rgba(14,116,144,.12); color:#0e7490; }  /* Plano 257 */
    /* Varredura 24/09: o tema escuro (271) nasceu depois deste bloco — no escuro o crachá
       "Administrador" saía #6d28d9 sobre roxo-escuro (2,45:1). Os tokens --brand-* já
       trocam para o tom claro no escuro; o fundo acompanha. */
    html.dark .b-admin{ background:rgb(var(--brand-violet) / .16); color:rgb(var(--brand-violet)); }
    html.dark .b-gestor{ background:rgb(var(--brand-blue) / .16); color:rgb(var(--brand-blue)); }
    html.dark .b-vendedor, html.dark .b-loja{ background:rgb(var(--brand-green) / .14); color:rgb(var(--brand-green)); }
    html.dark .b-midia{ background:rgb(var(--brand-pink) / .14); color:rgb(var(--brand-pink)); }
    html.dark .b-ficha{ background:rgb(var(--brand-amber) / .14); color:rgb(var(--brand-amber)); }
    html.dark .b-anuncios{ background:rgb(var(--brand-cyan) / .14); color:rgb(var(--brand-cyan)); }
  </style>
</head>
<body class="font-sans text-slate-200 antialiased">

  <div class="flex min-h-screen">
    <?php shell_sidebar($me, 'Painel'); ?>

    <main class="flex-1 min-w-0">
      <?php shell_header($me, [
        'sub' => 'Painel',
        'title' => 'Administração',
        'subtitle' => 'Cadastro de usuários e permissões',
        'title_icon' => 'shield',
        'right' => <<<'HTML'
            <button id="btn-add" class="rounded-xl px-3 py-2 text-sm font-medium text-white bg-brand-blue/90 hover:bg-brand-blue flex items-center gap-2"><i data-lucide="user-plus" class="w-4 h-4"></i><span class="hidden sm:inline">Adicionar</span></button>
HTML,
        'marca_mobile' => false,
      ]); ?>

      <div class="px-4 sm:px-8 py-6 max-w-[1000px] mx-auto space-y-5">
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
          <?php /* Plano 257: varre ROLES — papel novo aparece aqui sozinho. Era escrito à
                    mão e por isso descrevia a mídia como "só o Tráfego" muito depois de ela
                    ter ganhado Clientes & Vendas e Produtos. */ ?>
          <span><?= implode(' · ', array_map(
            fn($r) => '<b>' . h(mb_strtolower(ROLE_LABEL[$r])) . '</b> ' . h(ROLE_DESC[$r] ?? ''),
            ROLES)) ?>. Pode marcar mais de um papel por pessoa. Cada login exige código no e-mail.</span></p>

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

  <?php shell_drawer($me, 'Painel'); ?>

  <!-- modal add/editar -->
  <div id="modal" class="fixed inset-0 z-50 hidden grid place-items-center px-4 py-6">
    <div id="modal-bg" class="absolute inset-0 bg-black/55 backdrop-blur-sm"></div>
    <div class="lg-strong relative rounded-2xl w-full max-w-md max-h-[calc(100dvh-3rem)] overflow-y-auto p-5 sm:p-6 space-y-4">
      <h3 id="modal-title" class="font-display text-lg font-bold text-white">Adicionar usuário</h3>
      <input type="hidden" id="u-id" />
      <label class="block"><span class="text-xs font-semibold text-slate-400">E-mail</span><input id="u-email" type="email" class="inp mt-1" placeholder="pessoa@exemplo.com" /></label>
      <label class="block"><span class="text-xs font-semibold text-slate-400">Nome</span><input id="u-name" class="inp mt-1" placeholder="Nome da pessoa" /></label>
      <?php /* Plano 255: checkboxes — o admin pode dar MAIS DE UM papel à pessoa.
               Plano 257: geradas de ROLES/ROLE_LABEL/ROLE_DESC. Escritas à mão, o papel
               `anuncios` nasceu SEM caixinha: existia em ROLES e entrava por URL, mas não
               havia como atribuí-lo por esta tela. */ ?>
      <div class="block"><span class="text-xs font-semibold text-slate-400">Papéis (pode marcar mais de um)</span>
        <div id="u-roles" class="mt-1.5 space-y-1.5 text-sm text-slate-300">
          <?php foreach (ROLES as $r): ?>
          <label class="flex items-start gap-2"><input type="checkbox" class="u-papel w-4 h-4 shrink-0 mt-0.5" value="<?= h($r) ?>"> <?= h(ROLE_LABEL[$r]) ?> — <?= h(ROLE_DESC[$r] ?? '') ?></label>
          <?php endforeach; ?>
        </div>
      </div>
      <label class="flex items-center gap-2 text-sm text-slate-300"><input type="checkbox" id="u-active" class="w-4 h-4 shrink-0" checked> Ativo (pode entrar)</label>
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
