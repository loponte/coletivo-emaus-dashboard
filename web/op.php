<?php
/* op.php — página PÚBLICA de confirmação de etapa da OP (Plano 105).
   SEM login. Lê ?id=&t= da URL (client-side) e fala com api/op.php.
   Mesmo docroot do painel → reusa theme.css/tailwind-config.js/assets.

   Plano 200: no-store. Esta página não tem versionamento de asset (o JS mora
   dentro dela), e celular de galpão com a versão velha em cache já causou
   incidente — ver o comentário da "forma LEGADA" em api/op.php. */
header('Cache-Control: no-store, max-age=0');
?>
<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Emaús · Confirmar etapa da OP</title>
  <link rel="icon" type="image/png" href="assets/logo-emaus-black.png" />
  <link rel="apple-touch-icon" href="assets/logo-emaus-black.png" />
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Space+Grotesk:wght@500;600;700&display=swap" rel="stylesheet" />
  <script src="https://cdn.tailwindcss.com/3.4.17"></script>
  <script src="https://unpkg.com/lucide@latest"></script>
  <script src="tailwind-config.js"></script>
  <link rel="stylesheet" href="theme.css" />
  <style>
    /* Plano 154: tema claro único. Tela de bipe do chão de fábrica, usada em
       celular — contraste aqui não é estética, é conseguir ler sob luz de galpão.
       `var(--line, …)` saiu: `--line` nunca foi definido (o token é `--hairline`),
       então o fallback escuro era o que valia sempre. */
    .inp{ width:100%; background:#fff; border:1px solid var(--hairline);
          border-radius:12px; padding:12px 14px; font-size:16px; color:#14122b; outline:none; }
    .opt-btn{ width:100%; text-align:left; border:1px solid var(--hairline);
              border-radius:12px; padding:14px 16px; font-size:16px; color:#4a5170; background:#fff;
              cursor:pointer; display:flex; align-items:center; gap:10px; min-height:52px; }
    .opt-btn.active{ border-color:#5b4be0; background:rgba(91,75,224,.10); color:#5b4be0; font-weight:600; }
    .opt-btn:disabled{ opacity:.55; cursor:default; }
    .btn-primary{ width:100%; border-radius:12px; padding:14px 16px; font-size:16px; font-weight:600; color:#fff;
                  background:#5b4be0; cursor:pointer; min-height:52px; }
    .btn-primary:disabled{ opacity:.5; cursor:not-allowed; }
  </style>
</head>
<body class="font-sans text-slate-200 antialiased min-h-screen grid place-items-start sm:place-items-center px-4 py-8">
  <main class="w-full max-w-md space-y-5">
    <div class="flex items-center gap-3">
      <!-- FLEX, não `grid place-items-center`: o logo é MAIS ALTO que largo (634×987) e o
           reset do Tailwind aplica `img { height:auto }`. Num grid, a linha implícita é
           dimensionada pelo CONTEÚDO — ela virava 46.7px dentro de um container de 44px e o
           "e" vazava embaixo. `max-h-full` não resolvia: os 100% resolvem contra a linha do
           grid (46.7px), não contra o container. Em flex a altura é a do container, então o
           max-* passa a valer. Medido: 20.6×32 dentro de 44×44, zero transbordo. -->
      <div class="flex items-center justify-center w-11 h-11 rounded-xl bg-ink-700 border border-line p-1.5">
        <!-- Logo PRETO: o tema claro (plano 154) redefiniu ink-700 para #ffffff, então
             este container ficou BRANCO e o ícone branco sumiu dentro dele. -->
        <img src="assets/logo-emaus-black.png" alt="Emaús" class="max-h-full max-w-full w-auto" />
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

        <div id="enc-wrap" class="space-y-2">
          <p class="text-xs font-semibold uppercase tracking-wider text-slate-500">Seu nome <span class="text-brand-red">*</span></p>
          <input id="enc-nome" class="inp" type="text" maxlength="60" autocomplete="name"
                 placeholder="quem está confirmando" aria-label="Seu nome" />
        </div>

        <div id="qtd-wrap" class="hidden space-y-3">
          <div class="flex items-baseline justify-between gap-2">
            <p class="text-xs font-semibold uppercase tracking-wider text-slate-500">Total produzido</p>
            <span id="qtd-hint" class="text-[11px] text-slate-500"></span>
          </div>

          <div id="linha-wrap" class="hidden flex gap-2">
            <button type="button" class="opt-btn" data-linha="0" style="flex:1;justify-content:center">Linha 1</button>
            <button type="button" class="opt-btn" data-linha="1" style="flex:1;justify-content:center">Linha 2</button>
          </div>

          <div id="grade" class="space-y-2"></div>

          <div class="flex items-center justify-between text-sm pt-1">
            <span class="text-slate-400">Alteração</span>
            <span id="qtd-total" class="text-white font-semibold tabular-nums">sem alteração</span>
          </div>

          <p id="excedente" class="hidden text-sm rounded-xl px-3 py-2"></p>

          <div id="confere-wrap" class="hidden space-y-3">
            <p id="confere-titulo" class="text-xs font-semibold uppercase tracking-wider text-slate-500">Conferência do estoque</p>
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
        <!-- Plano 226: sem esta linha a ficha sai da tela do encarregado sem explicação —
             ele bate a meta, a ficha avança de setor e ninguém avisa. -->
        <p id="success-avanco" class="hidden text-sm font-medium text-amber-300"></p>
      </div>
    </div>
  </main>

  <script>
    const $ = (id) => document.getElementById(id);
    const params = new URLSearchParams(location.search);
    const ID = params.get('id') || '', T = params.get('t') || '';
    let selSetor = null;
    // Plano 109: estado da grade de quantidade
    let OPDATA = null;          // resposta completa de ?action=info
    let TAMANHOS = [];          // rótulos das colunas (7 no adulto, 8 no infantil)
    let LINHA = 0;              // qual das 2 linhas da grade está sendo lançada
    let ESTEIRA = [];        // [{k, label}] — vem do servidor, depende da ficha
    let ETAPA_FINAL = 'estoque';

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

    // Decisão do operador (2026-07-21): o QR NÃO separa por tamanho — marca só o TOTAL.
    // A ficha impressa continua sendo a fonte do mix; aqui a grade só aparece como
    // REFERÊNCIA de leitura. Totais somam histórico por-tamanho + lançamentos novos.
    function metaTotal()        { return Number(OPDATA?.meta?.total ?? 0); }
    function feitoSetor(etapa)  { return Number(OPDATA?.totais?.[etapa] ?? 0); }

    /** a meta POR TAMANHO — a grade da ficha achatada (soma as 2 linhas). */
    function metaTams() {
      const g = OPDATA?.meta?.grade || {};
      return TAMANHOS.map((_, c) => {
        let soma = 0;
        Object.keys(g).forEach((l) => { soma += Number(g[l]?.[c] ?? 0); });
        return soma;
      });
    }

    /** "PP 10 · P 20 · M 30" — a mesma meta, em texto de uma linha. */
    function gradeRef() {
      return metaTams().map((n, c) => (n > 0 ? `${TAMANHOS[c]} ${n}` : null))
                       .filter(Boolean).join(' · ');
    }

    function drawGrade() {
      if (!selSetor) { $('qtd-wrap').classList.add('hidden'); return; }
      // Plano 200: "Pedido finalizado" é um marco, não produção — sem quantidade.
      // Lançar número aqui duplicaria o total do Arremate nos relatórios por setor.
      if (selSetor === 'finalizado') { $('qtd-wrap').classList.add('hidden'); return; }
      $('qtd-wrap').classList.remove('hidden');

      const meta    = metaTotal();
      const feito   = contaSetor(selSetor);
      const semMeta = OPDATA?.meta?.origem === 'corte' && selSetor !== 'corte' && meta === 0;

      // dica de contexto
      if (OPDATA?.meta?.origem === 'corte' && selSetor === 'corte') {
        $('qtd-hint').textContent = 'produto Emaús — o que você cortar vira a meta';
      } else if (semMeta) {
        $('qtd-hint').textContent = 'aguardando o Corte definir a meta';
      } else {
        $('qtd-hint').textContent = meta > 0 ? `meta ${meta} · já feito ${feito}` : `já feito ${feito}`;
      }

      // o seletor de linha segue oculto: o encarregado não tem como saber a que linha
      // da grade o lote pertence. As células somam as linhas na leitura e gravam na 0.
      $('linha-wrap').classList.add('hidden');
      LINHA = 0;

      // Uma célula POR TAMANHO (decisão do operador 2026-08-10): o encarregado lança
      // quantas peças de cada tamanho passaram pelo setor, e o total é a soma.
      // Os rótulos vêm do backend — grade adulto mostra letra (PP…XG2), infantil
      // mostra número (2…16). Cada célula guarda o QUE JÁ ESTÁ SALVO naquele tamanho:
      // ele vê o número, edita pro certo e confirma. Baixar o número É a correção.
      // Por baixo grava-se a DIFERENÇA de cada tamanho (append-only): preserva o
      // histórico de quem/quando mudou e evita um encarregado sobrescrever o outro.
      const ref   = gradeRef();
      const salvo = feitoTams(selSetor);
      const resto = residuo(selSetor);
      const celulas = TAMANHOS.map((rot, c) => `
        <div>
          <label class="block text-center text-[11px] font-semibold text-slate-400 mb-1"
                 for="qtd-${c}">${esc(rot)}</label>
          <input type="number" inputmode="numeric" min="0" max="2000" step="1"
                 class="inp qtd-inp text-center px-1" id="qtd-${c}" data-col="${c}"
                 value="${salvo[c] || 0}"
                 aria-label="Peças do tamanho ${esc(rot)} produzidas neste setor" />
        </div>`).join('');

      $('grade').innerHTML = `
        ${ref ? `<p class="text-[11px] text-slate-500">Grade da ficha (referência): ${esc(ref)}</p>` : ''}
        <div class="grid grid-cols-4 ${TAMANHOS.length > 7 ? 'sm:grid-cols-8' : 'sm:grid-cols-7'} gap-2">${celulas}</div>
        ${presumido(selSetor) ? `<p class="text-[11px] text-slate-400">Setor concluído sem lançar tamanho — estamos contando a grade da
           ficha (${esc(ref)}) como feita. Só mexa aqui se o real foi outro: o que você gravar passa a valer no lugar da ficha,
           então escreva TODOS os tamanhos, não só o que mudou.</p>` : ''}
        ${resto > 0 ? `<p class="text-[11px] text-slate-500">+ ${resto} lançadas sem separação por tamanho (contam no total)</p>` : ''}
        <p id="qtd-falta" class="text-[11px] text-slate-500"></p>`;

      document.querySelectorAll('.qtd-inp').forEach((i) => i.addEventListener('input', () => {
        recalcTotal();
        if (selSetor === ETAPA_FINAL) drawConferePrevia();   // Plano 110
      }));

      // Relato do operador (2026-08-11): num campo estreito, no celular, o toque cai ANTES
      // do dígito — digitar 5 sobre o "0" produzia "50". O zero sai do caminho ao focar.
      //
      // ⚠️ Limpa SÓ quando o valor é exatamente "0". Célula com número de verdade (ex.: 12)
      // nunca é esvaziada por nós: o que se grava é `lerTams() - salvo` (deltaTams, ~linha
      // 290) e campo vazio é lido como 0 — esvaziar um 12 mandaria delta −12 e apagaria as
      // peças já apontadas.
      //
      // ⚠️ O blur devolve o "0" quando o campo ficou vazio (tocou e desistiu, ou apagou à
      // mão). Sem ele o campo fica em branco e o mesmo −salvo acontece pelo outro caminho.
      document.querySelectorAll('.qtd-inp').forEach((i) => {
        i.addEventListener('focus', () => { if (i.value === '0') i.value = ''; });
        i.addEventListener('blur',  () => { if (i.value.trim() === '') { i.value = '0'; recalcTotal(); } });
      });
      recalcTotal();
      drawExcedente();
      drawConfere();     // Plano 110
    }

    /** o que já está salvo no setor, POR TAMANHO (soma as linhas da grade). */
    function feitoTams(etapa) {
      const linhas = OPDATA?.produzido?.[etapa] || {};
      const out = TAMANHOS.map(() => 0);
      Object.keys(linhas).forEach((l) => {
        Object.keys(linhas[l] || {}).forEach((c) => {
          const i = Number(c);
          if (i >= 0 && i < out.length) out[i] += Number(linhas[l][c] ?? 0);
        });
      });
      return out;
    }

    // Entre 21/07 e 10/08 o QR gravou só o TOTAL, num balde sem tamanho (coluna -1).
    // Esse resíduo continua contando no total do setor, mas não cabe em célula
    // nenhuma. Mostramos como leitura para o total na tela bater com o do painel.
    function residuo(etapa) {
      return Math.max(0, feitoSetor(etapa) - tamsConta(etapa).reduce((a, b) => a + b, 0));
    }

    // Decisão do operador (2026-08-10): etapa marcada como CONCLUÍDA sem NENHUM
    // tamanho lançado = fez o que a ficha pede — "concluiu o número que está lá".
    // É o caso das etapas que marcamos à mão antes do QR voltar a separar por
    // tamanho. Basta alguém lançar um tamanho de verdade e a presunção cai.
    // ⚠️ Gêmea de conta_da_etapa() em web/inc/etapas.php (plano 210). Esta trabalha
    // POR TAMANHO; aquela, com totais. As duas têm que dar o mesmo número no total —
    // se divergirem, é bug. Mudou aqui, confira lá.
    function presumido(etapa) {
      return !!OPDATA?.etapas?.[etapa]?.done
        && !feitoTams(etapa).some((n) => n > 0)
        && metaTams().some((n) => n > 0);
    }

    /** o que CONTA no setor, por tamanho: o lançado — ou a ficha, quando presumido. */
    function tamsConta(etapa) {
      return presumido(etapa) ? metaTams() : feitoTams(etapa);
    }

    /** o total que a tela conta no setor: o que conta por tamanho + o resíduo.
        Peça lançada sem tamanho acima da ficha continua somando: nada se perde. */
    function contaSetor(etapa) {
      return tamsConta(etapa).reduce((a, b) => a + b, 0) + residuo(etapa);
    }

    /** o que o encarregado digitou em cada célula (absoluto, não delta). */
    function lerTams() {
      return TAMANHOS.map((_, c) => {
        const i = $('qtd-' + c);
        const n = i ? parseInt(i.value, 10) : NaN;
        return Number.isFinite(n) && n >= 0 ? n : 0;
      });
    }

    /** valor do campo = o TOTAL que o setor passa a ter (absoluto, não delta). */
    function lerQtd() {
      return lerTams().reduce((a, b) => a + b, 0) + residuo(selSetor);
    }

    /** o que será GRAVADO: a diferença de CADA tamanho contra o que já estava salvo. */
    function deltaTams() {
      const salvo = feitoTams(selSetor);
      return lerTams().map((n, c) => n - (salvo[c] || 0));
    }

    /** o mesmo, somado — é o que a tela mostra como "+N / −N". */
    function delta() { return deltaTams().reduce((a, b) => a + b, 0); }

    function recalcTotal() {
      const d = delta();
      $('qtd-total').textContent = d === 0 ? 'sem alteração' : (d > 0 ? `+${d}` : String(d));
      const meta  = metaTotal();
      // com a presunção em pé (célula vazia, setor concluído), o que "falta" se
      // mede contra o que a tela conta — senão diz "faltam 80" logo embaixo de
      // "estamos contando a grade da ficha como feita".
      const feito = d === 0 && presumido(selSetor) ? contaSetor(selSetor) : lerQtd();
      const falta = meta > 0 ? meta - feito : 0;
      const el = $('qtd-falta');
      if (el) el.textContent = meta <= 0 ? ''
        : (falta > 0 ? `faltam ${falta} para a meta` : (falta < 0 ? `${-falta} acima da meta` : 'meta atingida'));
    }

    // Plano 109: excedente de corte. A meta dos OUTROS setores continua sendo a
    // da ficha — o excedente é aviso, nunca é somado à meta de ninguém.
    // 2026-08-10: mostra PEDIDO × CORTE e quanto sobra em cada tamanho. O gatilho
    // segue sendo o total vindo do backend (é ele que sabe se a meta veio da
    // ficha); o por-tamanho sai daqui, de `meta.grade` × o que o Corte lançou.
    // Corte lançado só no balde sem tamanho não lista tamanho nenhum — o alvo
    // daquele índice é sempre 0 e listar viraria "a mais" falso em toda ficha.
    function drawExcedente() {
      const ex = Number(OPDATA?.excedente?.total ?? 0);
      const box = $('excedente');
      if (ex <= 0) { box.classList.add('hidden'); return; }
      box.className = 'text-sm rounded-xl px-3 py-2 text-brand-amber';
      box.style.background = 'rgba(245,158,11,.12)';
      box.style.border = '1px solid rgba(245,158,11,.35)';

      const alvo  = metaTams();
      const corte = feitoTams('corte');
      const aMais = TAMANHOS
        .map((rot, c) => ({ rot, n: (corte[c] || 0) - (alvo[c] || 0) }))
        .filter((l) => l.n > 0)
        .map((l) => `${esc(l.rot)} +${l.n}`).join(', ');

      box.innerHTML = `<span>${selSetor === 'corte'
        ? `Você cortou ${ex} peça${ex > 1 ? 's' : ''} além da meta da ficha. Está registrado.`
        : `O Corte fez ${ex} peça${ex > 1 ? 's' : ''} a mais. Sua meta continua a da ficha.`}</span>
        <span class="block text-[11px] mt-1 tabular-nums">Pedido ${metaTotal()} · Corte ${contaSetor('corte')}`
        + `${aMais ? ` — a mais: ${aMais}` : ''}</span>`;
      box.classList.remove('hidden');
    }

    // Plano 110 (revisto 2026-08-10): a conferência confere POR TAMANHO **e** no total.
    // Ela virou total × total em 21/07 só porque o QR tinha deixado de separar por
    // tamanho — voltando a separação, a comparação por tamanho volta a fazer sentido
    // e é ela que mostra ONDE falta (2 P a menos e 2 M a mais dão total certo).
    // A referência continua sendo a META: grade da ficha, ou o que o Corte definiu no
    // produto Emaús.
    /** `recebidoTams` (opcional) = array por tamanho a considerar; sem ele, usa o salvo. */
    function confereNumeros(recebidoTams) {
      const esperadoTams = metaTams();
      const usaSalvo = recebidoTams == null;
      // sem argumento é o que está salvo — ou a grade da ficha, quando a etapa
      // foi concluída sem ninguém lançar tamanho (o operador marcou à mão).
      const tams = usaSalvo ? tamsConta(ETAPA_FINAL) : recebidoTams;
      // o balde sem tamanho (lançado entre 21/07 e 10/08) não cabe em linha nenhuma,
      // mas é peça recebida de verdade — entra no total para não virar falso faltante.
      const resto    = residuo(ETAPA_FINAL);
      const esperado = metaTotal();
      const recebido = tams.reduce((a, b) => a + b, 0) + resto;
      return {
        esperado, recebido, dif: recebido - esperado, resto,
        presumido: usaSalvo && presumido(ETAPA_FINAL),
        linhas: TAMANHOS.map((rot, c) => ({
          rot, esperado: esperadoTams[c] || 0, recebido: tams[c] || 0,
          dif: (tams[c] || 0) - (esperadoTams[c] || 0),
        })),
      };
    }

    function pintaConfere(n) {
      const cor   = (d) => d === 0 ? 'text-emerald-400' : (d < 0 ? 'text-brand-red' : 'text-brand-amber');
      const sinal = (d) => d === 0 ? 'ok' : (d > 0 ? `+${d}` : String(d));
      // some com o tamanho que não tem meta nem recebido — sujaria a lista com zeros
      const linhas = n.linhas.filter((l) => l.esperado > 0 || l.recebido > 0);
      $('confere').innerHTML = `
        ${linhas.map((l) => `<div class="flex items-center gap-3 text-sm">
          <span class="w-12 shrink-0 font-semibold text-slate-300">${esc(l.rot)}</span>
          <span class="flex-1 tabular-nums text-slate-400">${l.recebido} de ${l.esperado}</span>
          <span class="w-14 text-right tabular-nums font-semibold ${cor(l.dif)}">${esc(sinal(l.dif))}</span>
        </div>`).join('')}
        ${n.presumido ? '<p class="text-[11px] text-slate-400">Etapa concluída sem lançar tamanho — contando a grade da ficha como feita.</p>' : ''}
        ${n.resto > 0 ? `<p class="text-[11px] text-slate-500">+ ${n.resto} sem separação por tamanho</p>` : ''}
        <div class="flex items-center gap-3 text-sm border-t border-white/10 mt-1 pt-1">
          <span class="w-12 shrink-0 font-semibold text-slate-300">Total</span>
          <span class="flex-1 tabular-nums text-slate-400">${n.recebido} de ${n.esperado}</span>
          <span class="w-14 text-right tabular-nums font-semibold ${cor(n.dif)}">${esc(sinal(n.dif))}</span>
        </div>`;

      // "confere" exige total certo E cada tamanho certo: 2 P a menos com 2 M a mais
      // fecha o total e continua sendo caixa errada saindo pro cliente.
      const trocados = linhas.filter((l) => l.dif !== 0);
      const v = $('confere-veredito');

      // Peça lançada no balde sem tamanho (21/07 a 10/08) existe de verdade — só não
      // se sabe de qual tamanho é. Enquanto ela cobrir o que falta, apontar "P -8" é
      // falso faltante: a peça pode ser exatamente aquele P. Diz o que se sabe.
      const faltando = trocados.reduce((s, l) => s + (l.dif < 0 ? -l.dif : 0), 0);
      if (n.resto > 0 && n.dif >= 0 && faltando <= n.resto) {
        v.className = 'text-sm rounded-xl px-3 py-2 text-slate-300';
        v.style.background = 'rgba(148,163,184,.12)';
        v.style.border = '1px solid rgba(148,163,184,.35)';
        v.textContent = `${n.dif === 0 ? 'Total confere.' : `Sobram ${n.dif} peça(s) no total.`} `
          + `${n.resto} peça(s) foram lançadas sem tamanho, `
          + 'então a conferência por tamanho fica incompleta — confira a caixa na mão.';
        v.classList.remove('hidden');
        return;
      }

      if (n.dif === 0 && trocados.length === 0) {
        v.className = 'text-sm rounded-xl px-3 py-2 text-emerald-400';
        v.style.background = 'rgba(16,185,129,.12)';
        v.style.border = '1px solid rgba(16,185,129,.35)';
        v.textContent = 'Quantidade confere com a ficha.';
      } else {
        v.className = 'text-sm rounded-xl px-3 py-2 text-brand-amber';
        v.style.background = 'rgba(245,158,11,.12)';
        v.style.border = '1px solid rgba(245,158,11,.35)';
        const porTam = trocados
          .map((l) => `${l.rot} ${l.dif > 0 ? `+${l.dif}` : l.dif}`).join(', ');
        const cabeca = n.dif === 0
          ? `Divergência nos tamanhos (o total fecha): ${porTam}.`
          : (n.dif < 0 ? `Divergência: faltam ${-n.dif} peça(s)` : `Divergência: sobram ${n.dif} peça(s)`)
            + (porTam ? ` — ${porTam}.` : '.');
        v.textContent = `${cabeca} Anote o motivo na observação antes de confirmar.`;
      }
      v.classList.remove('hidden');
    }

    function drawConfere() {
      const box = $('confere-wrap');
      // só a etapa FINAL confere (Estoque na Emaús, Envio na Walk) — plano 200
      if (selSetor !== ETAPA_FINAL) { box.classList.add('hidden'); return; }
      box.classList.remove('hidden');

      const tit = $('confere-titulo');
      if (tit) tit.textContent = ETAPA_FINAL === 'envio' ? 'Conferência do envio' : 'Conferência do estoque';

      const n = confereNumeros();   // sem argumento = o que já está salvo no setor
      if (n.esperado === 0 && n.recebido === 0) {
        $('confere').innerHTML = '<p class="text-sm text-slate-500">Sem quantidade lançada ainda nesta ficha.</p>';
        $('confere-veredito').className = 'hidden';
        return;
      }
      pintaConfere(n);
    }

    // prévia — as células já SÃO o recebido por tamanho, então a divergência reage
    // direto ao que a Milena digita, sem somar nada.
    function drawConferePrevia() {
      const n = confereNumeros(lerTams());
      if (n.esperado === 0 && n.recebido === 0) return;
      pintaConfere(n);
    }

    function pickSetor(k) {
      selSetor = k;
      document.querySelectorAll('#setores .opt-btn').forEach((b) => {
        const active = b.dataset.k === k;
        const done = b.dataset.done === '1';
        b.classList.toggle('active', active);
        const ico = document.createElement('i');
        ico.setAttribute('data-lucide', active ? 'circle-dot' : (done ? 'check-circle-2' : 'circle'));
        ico.className = 'w-4 h-4 ' + (active ? 'text-brand-blue' : (done ? 'text-emerald-400' : 'text-slate-500'));
        b.firstElementChild.replaceWith(ico);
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
      OPDATA = d.op;
      // Plano 200: a esteira depende da ficha (Walk tem "Pedido finalizado" + "Envio").
      // Fallback só para o caso de um servidor antigo não mandar `esteira`.
      // Plano 234: este fallback NÃO tem como saber se a ficha é DTF — essa informação
      // só chega embutida na própria `esteira` que faltou (api/op.php:108-125, espelho de
      // etapas_da_ficha() em inc/etapas.php). Por isso ele fica fixo na ordem fotolito
      // (a única que existia antes do plano 231): corte → estamparia → costura → arremate.
      ESTEIRA = d.op.esteira || [
        { k: 'corte', label: 'Corte' }, { k: 'estamparia', label: 'Estamparia' },
        { k: 'costura', label: 'Costura' }, { k: 'arremate', label: 'Arremate' },
        { k: 'estoque', label: 'Estoque' },
      ];
      ETAPA_FINAL = d.op.etapa_final || 'estoque';
      // rede: se o servidor não mandar `tamanhos`, assume adulto. Ficha infantil cai
      // aqui com rótulo errado — é o preço de a página do QR ser pública; a fonte
      // real é web/inc/tamanhos.php (plano 208).
      TAMANHOS = d.op.tamanhos || ['PP','P','M','G','GG','XG','XG2'];
      const title = [d.op.cliente, d.op.nome].filter(Boolean).join(' · ') || 'OP';
      $('op-meta').innerHTML = `<p class="text-white font-semibold">${title}</p>` +
        (d.op.ref ? `<p class="text-xs text-slate-500">Ref: ${d.op.ref}</p>` : '');
      $('setores').innerHTML = ESTEIRA.map(({ k, label }) => {
        const done = d.op.etapas?.[k]?.done;
        return `<button type="button" class="opt-btn" data-k="${k}" data-done="${done ? '1' : '0'}">
          <i data-lucide="${done ? 'check-circle-2' : 'circle'}" class="w-4 h-4 ${done ? 'text-emerald-400' : 'text-slate-500'}"></i>
          <span class="flex-1">${esc(label)}</span>${done ? '<span class="text-[11px] text-emerald-400">feito</span>' : ''}</button>`;
      }).join('');
      document.querySelectorAll('#setores .opt-btn').forEach((b) => b.addEventListener('click', () => pickSetor(b.dataset.k)));
      $('form').classList.remove('hidden');
      if (window.lucide) lucide.createIcons();
    }

    $('confirmar').addEventListener('click', async () => {
      if (!selSetor) return showMsg('Escolha o setor.');
      const selEnc = $('enc-nome').value.trim();
      if (selEnc.length < 2) return showMsg('Escreva seu nome para confirmar.');
      try { localStorage.setItem('op_enc_nome', selEnc); } catch (_) {}

      // cada célula é o TOTAL daquele tamanho; gravamos a diferença de cada uma
      const enviar = deltaTams();
      const mudou  = enviar.some((n) => n !== 0);
      const obs    = $('obs').value;
      $('confirmar').disabled = true;

      // 1) marca que chegou (comportamento original — sempre acontece)
      const d = await api('POST', 'api/op.php', { action: 'confirmar', id: ID, t: T, etapa: selSetor, encarregado: selEnc, obs });
      if (!d.ok) { showMsg(d.message || 'Erro ao confirmar.'); $('confirmar').disabled = false; return; }

      // 2) grava a diferença, se o número mudou. Sem alteração é válido: o
      //    encarregado pode só estar marcando que a peça chegou nele.
      let apontou = null;
      if (mudou) {
        apontou = await api('POST', 'api/op.php', { action: 'apontar', id: ID, t: T, etapa: selSetor, encarregado: selEnc, qtds: enviar, linha: LINHA, obs });
        if (!apontou.ok) {
          showMsg((apontou.message || 'Erro ao lançar a quantidade.') + ' A chegada foi registrada.');
          $('confirmar').disabled = false;
          return;
        }
      }

      $('form').classList.add('hidden');
      const hoje = new Date().toLocaleDateString('pt-BR');
      const nomeSetor = (ESTEIRA.find((s) => s.k === d.etapa) || {}).label || d.etapa;
      // o total que ficou salvo depois do lançamento (o servidor devolve os totais)
      const totalFinal = apontou ? Number(apontou.totais?.[d.etapa] ?? lerQtd()) : null;
      $('success-text').textContent = apontou
        ? `${nomeSetor}: total agora é ${totalFinal} peça${totalFinal === 1 ? '' : 's'} (por ${d.encarregado})`
        : `Etapa ${nomeSetor} confirmada por ${d.encarregado}`;
      /* Numa ficha com grade, confirmar sem bater a meta registra passagem e NÃO conclui
         o setor (api/op.php). Dizer "confirmada" e parar aí faria o encarregado achar que
         fechou o setor — o rodapé precisa mostrar quanto falta. */
      const faltam = (d.concluiu === false && d.meta > 0)
        ? Math.max(0, d.meta - (apontou ? Number(apontou.totais?.[d.etapa] ?? 0) : Number(d.feito || 0)))
        : 0;
      $('success-sub').textContent = d.status === 'concluida'
        ? (ETAPA_FINAL === 'envio' ? `Pedido enviado em ${hoje} — OP concluída.` : `OP concluída em ${hoje} — segue para o estoque.`)
        : (faltam > 0
            ? `Registrado em ${hoje} — faltam ${faltam} peça${faltam === 1 ? '' : 's'} para fechar o ${nomeSetor}.`
            : `Registrado em ${hoje}.`);
      /* Plano 226: as DUAS chamadas podem avançar a ficha — `confirmar` marca chegada e
         `apontar` lança a quantidade, e cada uma chama avanca_etapa_se_bateu_meta no
         servidor. Ler só a de apontar perderia o aviso quando a meta já estava batida. */
      const avancou = (apontou && apontou.avancou_para) || d.avancou_para || null;
      const elAv = $('success-avanco');
      elAv.classList.toggle('hidden', !avancou);
      if (avancou) {
        const nomeProx = (ESTEIRA.find((s) => s.k === avancou) || {}).label || avancou;
        elAv.textContent = `Meta do ${nomeSetor} atingida — a ficha foi para ${nomeProx}.`;
      }
      $('success').classList.remove('hidden');
      if (window.lucide) lucide.createIcons();
    });

    // Plano 200: lembra o último nome NESTE aparelho. Conveniência de chão de fábrica,
    // não identidade: qualquer um pode apagar e escrever outro.
    try { $('enc-nome').value = localStorage.getItem('op_enc_nome') || ''; } catch (_) {}

    if (!ID || !T) { $('op-meta').innerHTML = '<span class="text-brand-red">Link sem OP. Escaneie o QR da ficha.</span>'; }
    else load();
    if (window.lucide) lucide.createIcons();
  </script>
</body>
</html>
