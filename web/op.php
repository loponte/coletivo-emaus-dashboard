<?php /* op.php — página PÚBLICA de confirmação de etapa da OP (Plano 105).
   SEM login. Lê ?id=&t= da URL (client-side) e fala com api/op.php.
   Mesmo docroot do painel → reusa theme.css/tailwind-config.js/assets. */ ?>
<!DOCTYPE html>
<html lang="pt-BR" class="dark">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Emaús · Confirmar etapa da OP</title>
  <link rel="icon" type="image/png" href="assets/emaus-icon-white.png" />
  <link rel="apple-touch-icon" href="assets/emaus-icon-white.png" />
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Space+Grotesk:wght@500;600;700&display=swap" rel="stylesheet" />
  <script src="https://cdn.tailwindcss.com/3.4.17"></script>
  <script src="https://unpkg.com/lucide@latest"></script>
  <script src="tailwind-config.js"></script>
  <link rel="stylesheet" href="theme.css" />
  <style>
    .inp{ width:100%; background:rgba(255,255,255,.04); border:1px solid var(--line,rgba(255,255,255,.10));
          border-radius:12px; padding:12px 14px; font-size:16px; color:#e2e8f0; outline:none; }
    .opt-btn{ width:100%; text-align:left; border:1px solid var(--line,rgba(255,255,255,.12));
              border-radius:12px; padding:14px 16px; font-size:16px; color:#cbd5e1; background:rgba(255,255,255,.03);
              cursor:pointer; display:flex; align-items:center; gap:10px; min-height:52px; }
    .opt-btn.active{ border-color:#3b82f6; background:rgba(59,130,246,.16); color:#fff; }
    .opt-btn:disabled{ opacity:.55; cursor:default; }
    .btn-primary{ width:100%; border-radius:12px; padding:14px 16px; font-size:16px; font-weight:600; color:#fff;
                  background:#2563eb; cursor:pointer; min-height:52px; }
    .btn-primary:disabled{ opacity:.5; cursor:not-allowed; }
  </style>
</head>
<body class="font-sans text-slate-200 antialiased min-h-screen grid place-items-start sm:place-items-center px-4 py-8">
  <main class="w-full max-w-md space-y-5">
    <div class="flex items-center gap-3">
      <div class="grid place-items-center w-11 h-11 rounded-xl bg-ink-700 border border-line p-1.5">
        <img src="assets/emaus-icon-white.png" alt="Emaús" class="w-full h-full object-contain" />
      </div>
      <div><p class="font-display font-bold text-white text-lg leading-tight">Ordem de Produção</p>
           <p class="text-xs text-slate-400 leading-tight">Confirmação de etapa</p></div>
    </div>

    <div id="op-card" class="card rounded-2xl p-5 space-y-5">
      <div id="op-meta" class="text-sm text-slate-400">Carregando OP…</div>

      <div id="form" class="hidden space-y-5">
        <div class="space-y-2">
          <p class="text-xs font-semibold uppercase tracking-wider text-slate-500">Setor <span class="text-brand-red">*</span></p>
          <div id="setores" class="grid grid-cols-1 gap-2"></div>
        </div>

        <div id="enc-wrap" class="hidden space-y-2">
          <p class="text-xs font-semibold uppercase tracking-wider text-slate-500">Encarregado <span class="text-brand-red">*</span></p>
          <div id="encarregado"></div>
        </div>

        <div id="qtd-wrap" class="hidden space-y-3">
          <div class="flex items-baseline justify-between gap-2">
            <p id="qtd-titulo" class="text-xs font-semibold uppercase tracking-wider text-slate-500">Quantidade produzida hoje</p>
            <span id="qtd-hint" class="text-[11px] text-slate-500"></span>
          </div>

          <!-- Plano Option B: adicionar (padrão) ou corrigir/tirar peças (delta negativo) -->
          <div id="modo-wrap" class="flex gap-2">
            <button type="button" class="opt-btn active" data-modo="add" style="flex:1;justify-content:center">Adicionar</button>
            <button type="button" class="opt-btn" data-modo="tirar" style="flex:1;justify-content:center">Corrigir (tirar)</button>
          </div>

          <div id="linha-wrap" class="hidden flex gap-2">
            <button type="button" class="opt-btn" data-linha="0" style="flex:1;justify-content:center">Linha 1</button>
            <button type="button" class="opt-btn" data-linha="1" style="flex:1;justify-content:center">Linha 2</button>
          </div>

          <div id="grade" class="space-y-2"></div>

          <div class="flex items-center justify-between text-sm pt-1">
            <span class="text-slate-400">Total deste lançamento</span>
            <span id="qtd-total" class="text-white font-semibold tabular-nums">0</span>
          </div>

          <p id="excedente" class="hidden text-sm rounded-xl px-3 py-2"></p>

          <div id="confere-wrap" class="hidden space-y-3">
            <p class="text-xs font-semibold uppercase tracking-wider text-slate-500">Conferência do estoque</p>
            <div id="confere" class="space-y-1.5"></div>
            <p id="confere-veredito" class="text-sm rounded-xl px-3 py-2"></p>
          </div>
        </div>

        <div class="space-y-2">
          <label for="obs" class="text-xs font-semibold uppercase tracking-wider text-slate-500">Observação (opcional)</label>
          <textarea id="obs" rows="3" maxlength="500" class="inp" style="resize:none" placeholder="Algo a anotar sobre esta etapa…"></textarea>
        </div>

        <p id="msg" class="hidden text-sm"></p>
        <button id="confirmar" class="btn-primary">Confirmar</button>
      </div>

      <div id="success" class="hidden text-center space-y-3 py-4">
        <i data-lucide="check-circle-2" class="w-14 h-14 mx-auto text-emerald-400"></i>
        <p id="success-text" class="text-white font-semibold"></p>
        <p id="success-sub" class="text-sm text-slate-400"></p>
      </div>
    </div>
  </main>

  <script>
    const $ = (id) => document.getElementById(id);
    const params = new URLSearchParams(location.search);
    const ID = params.get('id') || '', T = params.get('t') || '';
    let ENC = {};
    let selSetor = null, selEnc = null;
    // Plano 109: estado da grade de quantidade
    let OPDATA = null;          // resposta completa de ?action=info
    let TAMANHOS = [];          // rótulos das 7 colunas (adulto ou infantil)
    let LINHA = 0;              // qual das 2 linhas da grade está sendo lançada
    let MODO  = 'add';          // 'add' (produzir) | 'tirar' (corrigir p/ baixo, delta negativo)
    const SETORES = [['corte','Corte'],['estamparia','Estamparia'],['costura','Costura'],['arremate','Arremate'],['estoque','Estoque']];

    async function api(method, url, body) {
      const opt = { method, headers: { 'Content-Type': 'application/json' } };
      if (body) opt.body = JSON.stringify(body);
      const r = await fetch(url, opt);
      return r.json();
    }

    function showMsg(t) { const m = $('msg'); m.textContent = t; m.className = 'text-sm text-brand-amber'; m.classList.remove('hidden'); }
    function clearMsg() { $('msg').classList.add('hidden'); }

    // Plano 109: escapa texto antes de injetar em HTML.
    function esc(s) { return String(s ?? '').replace(/[&<>"']/g, (c) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

    function metaDe(linha, c) { return Number(OPDATA?.meta?.grade?.[linha]?.[c] ?? 0); }
    function feitoDe(etapa, linha, c) { return Number(OPDATA?.produzido?.[etapa]?.[linha]?.[c] ?? 0); }

    function drawGrade() {
      if (!selSetor) { $('qtd-wrap').classList.add('hidden'); return; }
      $('qtd-wrap').classList.remove('hidden');

      const semMeta = OPDATA?.meta?.origem === 'corte' && selSetor !== 'corte'
                      && !Object.keys(OPDATA?.meta?.grade || {}).length;

      // dica de contexto
      if (OPDATA?.meta?.origem === 'corte' && selSetor === 'corte') {
        $('qtd-hint').textContent = 'produto Emaús — o que você cortar vira a meta';
      } else if (semMeta) {
        $('qtd-hint').textContent = 'aguardando o Corte definir a meta';
      } else {
        $('qtd-hint').textContent = 'meta · já feito';
      }

      // seletor de linha só aparece se a ficha usa as 2 linhas da grade
      const usaDuas = metaDe(1, 0) > 0 || Object.keys(OPDATA?.meta?.grade?.[1] || {}).length > 0;
      $('linha-wrap').classList.toggle('hidden', !usaDuas);
      document.querySelectorAll('#linha-wrap .opt-btn').forEach((b) =>
        b.classList.toggle('active', Number(b.dataset.linha) === LINHA));

      // modo add/tirar
      const TIRAR = MODO === 'tirar';
      document.querySelectorAll('#modo-wrap .opt-btn').forEach((b) =>
        b.classList.toggle('active', b.dataset.modo === MODO));
      $('qtd-titulo').textContent = TIRAR ? 'Corrigir — quantas tirar' : 'Quantidade produzida hoje';

      $('grade').innerHTML = TAMANHOS.map((rotulo, c) => {
        const meta  = metaDe(LINHA, c);
        const feito = feitoDe(selSetor, LINHA, c);
        const falta = meta > 0 ? Math.max(0, meta - feito) : 0;
        const alvo  = meta > 0 ? `${feito}/${meta}` : (feito > 0 ? String(feito) : '—');
        const cor   = meta > 0 && feito > meta ? 'text-brand-amber'
                    : (meta > 0 && feito >= meta ? 'text-emerald-400' : 'text-slate-500');
        // tirar: nunca abaixo de 0 → o teto é o que já foi feito; tamanho sem nada feito fica travado
        return `<div class="flex items-center gap-3">
          <span class="w-12 shrink-0 text-sm font-semibold text-slate-300">${esc(rotulo)}</span>
          <span class="w-20 shrink-0 text-xs tabular-nums ${cor}">${esc(alvo)}</span>
          <input type="number" inputmode="numeric" min="0" max="${TIRAR ? feito : 2000}" step="1"
                 class="inp qtd-inp" data-c="${c}" placeholder="0" ${TIRAR && feito === 0 ? 'disabled' : ''}
                 aria-label="${TIRAR ? 'Tirar do tamanho' : 'Quantidade produzida no tamanho'} ${esc(rotulo)}"
                 ${falta > 0 ? `data-falta="${falta}"` : ''} />
        </div>`;
      }).join('');

      document.querySelectorAll('.qtd-inp').forEach((i) => i.addEventListener('input', () => {
        recalcTotal();
        if (selSetor === 'estoque') drawConferePrevia();   // Plano 110
      }));
      recalcTotal();
      drawExcedente();
      drawConfere();     // Plano 110
    }

    function lerQtds() {
      const q = new Array(TAMANHOS.length).fill(0);
      document.querySelectorAll('.qtd-inp').forEach((i) => {
        const n = parseInt(i.value, 10);
        q[Number(i.dataset.c)] = Number.isFinite(n) ? n : 0;
      });
      return q;
    }

    function recalcTotal() {
      const s = lerQtds().reduce((a, b) => a + b, 0);
      $('qtd-total').textContent = (MODO === 'tirar' && s > 0 ? '−' : '') + String(s);
    }

    // Plano 109: excedente de corte. A meta dos OUTROS setores continua sendo a
    // da ficha — o excedente é aviso, nunca é somado à meta de ninguém.
    function drawExcedente() {
      const ex = Number(OPDATA?.excedente?.total ?? 0);
      const box = $('excedente');
      if (ex <= 0) { box.classList.add('hidden'); return; }
      box.className = 'text-sm rounded-xl px-3 py-2 text-brand-amber';
      box.style.background = 'rgba(245,158,11,.12)';
      box.style.border = '1px solid rgba(245,158,11,.35)';
      box.textContent = selSetor === 'corte'
        ? `Você cortou ${ex} peça${ex > 1 ? 's' : ''} além da meta da ficha. Está registrado.`
        : `O Corte fez ${ex} peça${ex > 1 ? 's' : ''} a mais. Sua meta continua a da ficha.`;
      box.classList.remove('hidden');
    }

    // Plano 110: o que DEVERIA chegar no estoque, por tamanho.
    // Regra: a referência é a meta (grade da ficha, ou o que o Corte definiu
    // no caso de produto Emaús). NÃO é o que a Costura fez — se a Costura
    // errou, o estoque tem que ver a diferença contra o pedido original.
    function esperadoDe(linha, c) { return metaDe(linha, c); }

    // Plano 110: divergência do estoque por tamanho.
    // Retorna [{ rotulo, esperado, recebido, dif }] só das linhas com algum dado.
    function calcDivergencia(linha) {
      const out = [];
      for (let c = 0; c < TAMANHOS.length; c++) {
        const esperado = esperadoDe(linha, c);
        const recebido = feitoDe('estoque', linha, c);
        if (esperado === 0 && recebido === 0) continue;
        out.push({ rotulo: TAMANHOS[c], esperado, recebido, dif: recebido - esperado });
      }
      return out;
    }

    function drawConfere() {
      const box = $('confere-wrap');
      // só o Estoque confere
      if (selSetor !== 'estoque') { box.classList.add('hidden'); return; }
      box.classList.remove('hidden');

      const linhas = calcDivergencia(LINHA);
      if (!linhas.length) {
        $('confere').innerHTML = '<p class="text-sm text-slate-500">Sem quantidade lançada ainda nesta ficha.</p>';
        $('confere-veredito').className = 'hidden';
        return;
      }

      $('confere').innerHTML = linhas.map((l) => {
        const cor = l.dif === 0 ? 'text-emerald-400' : (l.dif < 0 ? 'text-brand-red' : 'text-brand-amber');
        const sinal = l.dif === 0 ? 'ok' : (l.dif > 0 ? `+${l.dif}` : String(l.dif));
        return `<div class="flex items-center gap-3 text-sm">
          <span class="w-12 shrink-0 font-semibold text-slate-300">${esc(l.rotulo)}</span>
          <span class="flex-1 tabular-nums text-slate-400">${l.recebido} de ${l.esperado}</span>
          <span class="w-14 text-right tabular-nums font-semibold ${cor}">${esc(sinal)}</span>
        </div>`;
      }).join('');

      const falta  = linhas.reduce((a, l) => a + (l.dif < 0 ? -l.dif : 0), 0);
      const sobra  = linhas.reduce((a, l) => a + (l.dif > 0 ?  l.dif : 0), 0);
      const v = $('confere-veredito');
      if (falta === 0 && sobra === 0) {
        v.className = 'text-sm rounded-xl px-3 py-2 text-emerald-400';
        v.style.background = 'rgba(16,185,129,.12)';
        v.style.border = '1px solid rgba(16,185,129,.35)';
        v.textContent = 'Quantidade confere com a ficha.';
      } else {
        const parte = [];
        if (falta) parte.push(`faltam ${falta}`);
        if (sobra) parte.push(`sobram ${sobra}`);
        v.className = 'text-sm rounded-xl px-3 py-2 text-brand-amber';
        v.style.background = 'rgba(245,158,11,.12)';
        v.style.border = '1px solid rgba(245,158,11,.35)';
        v.textContent = `Divergência: ${parte.join(' e ')} peça(s). Anote o motivo na observação antes de confirmar.`;
      }
      v.classList.remove('hidden');
    }

    // Plano 110: prévia — soma o que já foi lançado com o que está sendo
    // digitado agora, para a divergência reagir enquanto a Milena preenche.
    function drawConferePrevia() {
      const digitado = lerQtds();
      const linhas = [];
      for (let c = 0; c < TAMANHOS.length; c++) {
        const esperado = esperadoDe(LINHA, c);
        const recebido = feitoDe('estoque', LINHA, c) + (digitado[c] || 0);
        if (esperado === 0 && recebido === 0) continue;
        linhas.push({ rotulo: TAMANHOS[c], esperado, recebido, dif: recebido - esperado });
      }
      if (!linhas.length) return;
      $('confere').innerHTML = linhas.map((l) => {
        const cor = l.dif === 0 ? 'text-emerald-400' : (l.dif < 0 ? 'text-brand-red' : 'text-brand-amber');
        const sinal = l.dif === 0 ? 'ok' : (l.dif > 0 ? `+${l.dif}` : String(l.dif));
        return `<div class="flex items-center gap-3 text-sm">
          <span class="w-12 shrink-0 font-semibold text-slate-300">${esc(l.rotulo)}</span>
          <span class="flex-1 tabular-nums text-slate-400">${l.recebido} de ${l.esperado}</span>
          <span class="w-14 text-right tabular-nums font-semibold ${cor}">${esc(sinal)}</span>
        </div>`;
      }).join('');
    }

    function pickSetor(k) {
      selSetor = k; selEnc = null;
      document.querySelectorAll('#setores .opt-btn').forEach((b) => {
        const active = b.dataset.k === k;
        const done = b.dataset.done === '1';
        b.classList.toggle('active', active);
        const ico = document.createElement('i');
        ico.setAttribute('data-lucide', active ? 'circle-dot' : (done ? 'check-circle-2' : 'circle'));
        ico.className = 'w-4 h-4 ' + (active ? 'text-brand-blue' : (done ? 'text-emerald-400' : 'text-slate-500'));
        b.firstElementChild.replaceWith(ico);
      });
      const nome = ENC[k] || '';
      selEnc = nome;   // auto-seleciona o responsável do setor
      $('encarregado').innerHTML = `<button type="button" class="opt-btn active" data-enc="${nome}"><i data-lucide="user" class="w-4 h-4"></i>${nome}</button>`;
      $('enc-wrap').classList.remove('hidden');
      $('encarregado').querySelector('.opt-btn').addEventListener('click', (e) => {
        selEnc = e.currentTarget.dataset.enc;
        e.currentTarget.classList.add('active'); clearMsg();
      });
      clearMsg();
      LINHA = 0;
      drawGrade();
      if (!$('linha-wrap').dataset.bound) {
        $('linha-wrap').dataset.bound = '1';
        document.querySelectorAll('#linha-wrap .opt-btn').forEach((b) =>
          b.addEventListener('click', () => { LINHA = Number(b.dataset.linha); drawGrade(); }));
      }
      if (window.lucide) lucide.createIcons();
    }

    async function load() {
      const d = await api('GET', `api/op.php?action=info&id=${encodeURIComponent(ID)}&t=${encodeURIComponent(T)}`);
      if (!d.ok) { $('op-meta').innerHTML = `<span class="text-brand-red">${d.message || 'Link inválido.'}</span>`; return; }
      ENC = d.op.encarregados || {};
      OPDATA = d.op;
      TAMANHOS = d.op.tamanhos || ['PP','P','M','G','GG','XG','XG2'];
      const title = [d.op.cliente, d.op.nome].filter(Boolean).join(' · ') || 'OP';
      $('op-meta').innerHTML = `<p class="text-white font-semibold">${title}</p>` +
        (d.op.ref ? `<p class="text-xs text-slate-500">Ref: ${d.op.ref}</p>` : '');
      $('setores').innerHTML = SETORES.map(([k, label]) => {
        const done = d.op.etapas?.[k]?.done;
        return `<button type="button" class="opt-btn" data-k="${k}" data-done="${done ? '1' : '0'}">
          <i data-lucide="${done ? 'check-circle-2' : 'circle'}" class="w-4 h-4 ${done ? 'text-emerald-400' : 'text-slate-500'}"></i>
          <span class="flex-1">${label}</span>${done ? '<span class="text-[11px] text-emerald-400">feito</span>' : ''}</button>`;
      }).join('');
      document.querySelectorAll('#setores .opt-btn').forEach((b) => b.addEventListener('click', () => pickSetor(b.dataset.k)));
      document.querySelectorAll('#modo-wrap .opt-btn').forEach((b) =>
        b.addEventListener('click', () => { MODO = b.dataset.modo; drawGrade(); }));
      $('form').classList.remove('hidden');
      if (window.lucide) lucide.createIcons();
    }

    $('confirmar').addEventListener('click', async () => {
      if (!selSetor) return showMsg('Escolha o setor.');
      if (!selEnc)   return showMsg('Confirme o encarregado.');

      const qtds   = lerQtds();
      const soma   = qtds.reduce((a, b) => a + b, 0);
      const enviar = MODO === 'tirar' ? qtds.map((x) => -x) : qtds;   // corrigir = delta negativo
      const obs    = $('obs').value;
      $('confirmar').disabled = true;

      // 1) marca que chegou (comportamento original — sempre acontece)
      const d = await api('POST', 'api/op.php', { action: 'confirmar', id: ID, t: T, etapa: selSetor, encarregado: selEnc, obs });
      if (!d.ok) { showMsg(d.message || 'Erro ao confirmar.'); $('confirmar').disabled = false; return; }

      // 2) lança a quantidade do dia, se digitada. Zero é válido: o encarregado
      //    pode só estar marcando que a peça chegou nele.
      let apontou = null;
      if (soma > 0) {
        apontou = await api('POST', 'api/op.php', { action: 'apontar', id: ID, t: T, etapa: selSetor, encarregado: selEnc, linha: LINHA, qtds: enviar, obs });
        if (!apontou.ok) {
          showMsg((apontou.message || 'Erro ao lançar a quantidade.') + ' A chegada foi registrada.');
          $('confirmar').disabled = false;
          return;
        }
      }

      $('form').classList.add('hidden');
      const hoje = new Date().toLocaleDateString('pt-BR');
      const nomeSetor = SETORES.find(([k]) => k === d.etapa)?.[1] || d.etapa;
      const nAp = apontou ? Math.abs(apontou.total) : 0, plAp = nAp > 1 ? 's' : '';
      $('success-text').textContent = apontou
        ? (apontou.total < 0
            ? `${nomeSetor}: ${nAp} peça${plAp} corrigida${plAp} (retirada${plAp}) por ${d.encarregado}`
            : `${nomeSetor}: ${nAp} peça${plAp} lançada${plAp} por ${d.encarregado}`)
        : `Etapa ${nomeSetor} confirmada por ${d.encarregado}`;
      $('success-sub').textContent = d.status === 'concluida'
        ? `OP concluída em ${hoje} — segue para o estoque.`
        : `Registrado em ${hoje}.`;
      $('success').classList.remove('hidden');
      if (window.lucide) lucide.createIcons();
    });

    if (!ID || !T) { $('op-meta').innerHTML = '<span class="text-brand-red">Link sem OP. Escaneie o QR da ficha.</span>'; }
    else load();
    if (window.lucide) lucide.createIcons();
  </script>
</body>
</html>
