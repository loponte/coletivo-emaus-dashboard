<?php
require_once __DIR__ . '/inc/bootstrap.php';
// já logado? vai direto pro painel.
$me = current_user();
if ($me) { header('Location: ' . default_page_for($me['role'])); exit; }
// Login com Google DESATIVADO: o app OAuth está como "Interno" (org_internal) e bloqueia Gmail comum.
// Para reativar: deixe o consent screen como "Externo" no Google Cloud e troque '' por $GLOBALS['CFG']['GOOGLE_CLIENT_ID'].
$googleId = '';   // '' = só login por e-mail (botão Google + script GIS não são renderizados)
?>
<!DOCTYPE html>
<html lang="pt-BR" class="dark">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Entrar · Painel Coletivo Emaús</title>
  <link rel="icon" type="image/png" href="assets/emaus-icon-white.png" />
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Space+Grotesk:wght@500;600;700&display=swap" rel="stylesheet" />
  <script src="https://cdn.tailwindcss.com/3.4.17"></script>
  <script src="https://unpkg.com/lucide@latest"></script>
  <script src="tailwind-config.js"></script>
  <link rel="stylesheet" href="theme.css" />
  <?php if ($googleId): ?><script src="https://accounts.google.com/gsi/client" async defer></script><?php endif; ?>
  <style>
    .inp{ width:100%; background:rgba(255,255,255,.05); border:1px solid rgba(255,255,255,.12);
          border-radius:12px; padding:12px 14px; font-size:15px; color:#e2e8f0; outline:none; transition:.15s; }
    .inp:focus{ border-color:#3b82f6; background:rgba(59,130,246,.07); }
    .code-inp{ letter-spacing:.5em; text-align:center; font-size:24px; font-weight:700; font-variant-numeric:tabular-nums; }
    .btn{ width:100%; border-radius:12px; padding:12px 16px; font-weight:600; font-size:15px; cursor:pointer;
          transition:.15s; display:flex; align-items:center; justify-content:center; gap:8px; }
    .btn-primary{ background:#3b82f6; color:#fff; } .btn-primary:hover{ background:#2f73e6; }
    .btn-primary:disabled{ opacity:.55; cursor:not-allowed; }
    .btn-ghost{ background:rgba(255,255,255,.05); color:#cbd5e1; border:1px solid rgba(255,255,255,.12); }
    .btn-ghost:hover{ color:#fff; background:rgba(255,255,255,.09); }
    .msg{ font-size:13px; border-radius:10px; padding:9px 12px; margin-top:4px; display:none; }
    .msg.err{ display:block; background:rgba(239,68,68,.12); color:#fca5a5; border:1px solid rgba(239,68,68,.25); }
    .msg.ok{ display:block; background:rgba(16,185,129,.12); color:#6ee7b7; border:1px solid rgba(16,185,129,.25); }
  </style>
</head>
<body class="font-sans text-slate-200 antialiased min-h-screen grid place-items-center px-4">
  <div id="aurora" aria-hidden="true"><span class="aur-a"></span><span class="aur-b"></span><span class="aur-c"></span><span class="aur-d"></span></div>
  <div id="stars" aria-hidden="true"></div>

  <main class="w-full max-w-sm">
    <div class="lg-strong rounded-3xl p-7 sm:p-8">
      <div class="flex flex-col items-center text-center mb-6">
        <div class="grid place-items-center w-14 h-14 rounded-2xl bg-ink-700 border border-line p-2 mb-3">
          <img src="assets/emaus-icon-white.png" alt="Coletivo Emaús" class="brand-logo w-full h-full object-contain" />
        </div>
        <h1 class="font-display text-xl font-bold text-white">Painel Coletivo Emaús</h1>
        <p class="text-sm text-slate-400 mt-1" id="subtitle">Entre com seu e-mail autorizado</p>
      </div>

      <?php if ($googleId): ?>
      <div id="google-wrap" class="mb-4">
        <div id="g_id_onload" data-client_id="<?= h($googleId) ?>" data-callback="onGoogle" data-auto_prompt="false"></div>
        <div class="g_id_signin flex justify-center" data-type="standard" data-theme="filled_black" data-shape="pill" data-text="signin_with" data-width="320"></div>
        <div class="flex items-center gap-3 my-4 text-xs text-slate-500"><span class="flex-1 border-t border-line"></span>ou<span class="flex-1 border-t border-line"></span></div>
      </div>
      <?php endif; ?>

      <!-- etapa 1: e-mail -->
      <form id="form-email" class="space-y-3">
        <div>
          <label class="block text-xs font-semibold text-slate-400 mb-1.5" for="email">E-mail</label>
          <input id="email" type="email" autocomplete="email" required class="inp" placeholder="voce@exemplo.com" />
        </div>
        <button type="submit" id="btn-send" class="btn btn-primary"><i data-lucide="mail" class="w-4 h-4"></i> Enviar código</button>
      </form>

      <!-- etapa 2: código -->
      <form id="form-code" class="space-y-3 hidden">
        <div>
          <label class="block text-xs font-semibold text-slate-400 mb-1.5" for="code">Código de 6 dígitos</label>
          <input id="code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" required class="inp code-inp" placeholder="••••••" />
        </div>
        <button type="submit" id="btn-verify" class="btn btn-primary"><i data-lucide="log-in" class="w-4 h-4"></i> Entrar</button>
        <button type="button" id="btn-back" class="btn btn-ghost"><i data-lucide="arrow-left" class="w-4 h-4"></i> Usar outro e-mail</button>
      </form>

      <div id="msg" class="msg" role="alert"></div>
    </div>
    <p class="text-center text-[11px] text-slate-500 mt-5">Acesso restrito · cada acesso recebe um código no e-mail.</p>
  </main>

  <script>
    const $ = (id) => document.getElementById(id);
    const msg = (t, kind) => { const m = $('msg'); m.textContent = t; m.className = 'msg ' + kind; };
    let EMAIL = '';
    if (new URLSearchParams(location.search).has('out')) msg('Você saiu com segurança. Entre de novo quando quiser.', 'ok');

    async function post(url, body) {
      const r = await fetch(url, { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify(body) });
      let data = {}; try { data = await r.json(); } catch(_) {}
      return { ok: r.ok, status: r.status, data };
    }

    $('form-email').addEventListener('submit', async (e) => {
      e.preventDefault();
      EMAIL = $('email').value.trim();
      const b = $('btn-send'); b.disabled = true; b.innerHTML = 'Enviando…';
      const { ok, data } = await post('api/auth_start.php', { email: EMAIL });
      b.disabled = false; b.innerHTML = '<i data-lucide="mail" class="w-4 h-4"></i> Enviar código'; lucide.createIcons();
      if (ok) {
        msg(data.message || 'Código enviado.', 'ok');
        $('form-email').classList.add('hidden'); $('form-code').classList.remove('hidden');
        $('subtitle').textContent = 'Enviamos um código para ' + EMAIL;
        $('code').focus();
      } else { msg(data.message || 'Não foi possível enviar o código.', 'err'); }
    });

    $('form-code').addEventListener('submit', async (e) => {
      e.preventDefault();
      const b = $('btn-verify'); b.disabled = true; b.innerHTML = 'Entrando…';
      const { ok, data } = await post('api/auth_verify.php', { email: EMAIL, code: $('code').value.trim() });
      if (ok && data.redirect) { location.href = data.redirect; return; }
      b.disabled = false; b.innerHTML = '<i data-lucide="log-in" class="w-4 h-4"></i> Entrar'; lucide.createIcons();
      msg(data.message || 'Código inválido.', 'err');
    });

    $('btn-back').addEventListener('click', () => {
      $('form-code').classList.add('hidden'); $('form-email').classList.remove('hidden');
      $('subtitle').textContent = 'Entre com seu e-mail autorizado'; $('msg').className = 'msg';
    });

    // Google (fase 2): recebe o ID token e manda pro backend verificar.
    window.onGoogle = async (resp) => {
      const { ok, data } = await post('api/auth_google.php', { id_token: resp.credential });
      if (ok && data.step === 'otp') {
        EMAIL = data.email; msg(data.message || 'Enviamos um código por e-mail.', 'ok');
        $('form-email').classList.add('hidden'); $('form-code').classList.remove('hidden');
        $('subtitle').textContent = 'Confirme o código enviado para ' + EMAIL; $('code').focus();
      } else if (ok && data.redirect) { location.href = data.redirect; }
      else { msg(data.message || 'Este Google não está autorizado.', 'err'); }
    };

    lucide.createIcons();
  </script>
</body>
</html>
