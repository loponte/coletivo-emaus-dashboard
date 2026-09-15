<?php require __DIR__ . "/inc/guard.php"; $me = require_role("relatorios");

/* Relatórios escritos — os que a gente roda a pedido (faturamento, conversão, etc.)
   e que antes só existiam no chat.

   Um relatório = UM fragmento HTML em web/relatorios/AAAA-MM-DD-slug.html.
   Publicar outro é só largar o arquivo na pasta: sem índice para manter, sem banco,
   sem build. A data sai do nome do arquivo e o título do primeiro <h1>.
   Os fragmentos são conteúdo nosso, versionado, dentro do docroot — por isso entram
   crus (o único dado de fora é o ?r=, e ele é casado contra a lista, nunca concatenado).

   O que o operador muda daqui (nome, apagar) NÃO vai pro arquivo: vai pro SQLite,
   que fica acima do docroot. Motivo em inc/db.php — deploy-manual.sh reenvia esta
   pasta inteira a cada publicação de código e desfaria a edição.

   Duas telas no mesmo arquivo: sem ?r= é o índice; com ?r= é a leitura. */

/** @return array<string,array{titulo:string,resumo:string,data:string,curta:string,html:string}> mais novo primeiro */
function relatorios_carrega(): array {
  $meta = db()->query('SELECT slug, titulo, apagado FROM relatorios_meta')->fetchAll(PDO::FETCH_UNIQUE);
  $mes  = [1=>'jan','fev','mar','abr','mai','jun','jul','ago','set','out','nov','dez'];

  $out = [];
  foreach (array_reverse(glob(__DIR__ . '/relatorios/*.html') ?: []) as $f) {  // nome começa com a data ⇒ ordem = mais novo primeiro
    $slug = basename($f, '.html');
    if (!empty($meta[$slug]['apagado'])) continue;

    $html = (string) file_get_contents($f);
    preg_match('~<h1[^>]*>(.*?)</h1>~is', $html, $m);
    preg_match('~<p[^>]+data-resumo[^>]*>(.*?)</p>~is', $html, $r);
    preg_match('/^(\d{4})-(\d{2})-(\d{2})/', $slug, $d);

    $titulo = trim((string) ($meta[$slug]['titulo'] ?? ''));
    if ($titulo === '') $titulo = $m ? trim(strip_tags($m[1])) : $slug;
    // o <h1> lá dentro também vira o nome novo — senão a lista diz uma coisa e o
    // relatório aberto diz outra. Troca por substring (a tag de abertura inteira,
    // com os atributos dela) em vez de preg_replace: título com $ ou \ não quebra.
    elseif ($m) {
      $abre = substr($m[0], 0, (int) strpos($m[0], '>') + 1);
      $html = str_replace($m[0], $abre . h($titulo) . '</h1>', $html);
    }

    $out[$slug] = [
      'titulo' => $titulo,
      'resumo' => $r ? trim(strip_tags($r[1])) : '',
      'data'   => $d ? "$d[3]/$d[2]/$d[1]" : '',
      'curta'  => $d ? (int) $d[3] . ' ' . $mes[(int) $d[2]] . ' ' . $d[1] : '',
      'html'   => $html,
    ];
  }
  return $out;
}

/** Faixa de abas do topo. Os rótulos separam o que as três coisas SÃO: "Tráfego
 *  total" é a ferramenta mais usada (rodadas 1-4) e virou a vista PADRÃO na Rodada
 *  6 — por isso vem primeiro; "Relatórios gerais" é número da LI, consultado ao
 *  vivo; "Análises" é texto, escrito a pedido. */
function abas_relatorios(string $vista): string {
  // shrink-0 whitespace-nowrap + max-w-full overflow-x-auto no container: mesmo padrão
  // já usado nas pílulas de período/relatório (app-relatorios-numeros.js desenhaPeriodo()/
  // scaffold(), plano 228). Cabia com 2 pílulas; a 3ª (Rodada 6) quebrava o texto em 2
  // linhas em 375px (achado 2 da auditoria da Rodada 7) — agora rola por dentro em vez
  // de espremer o texto.
  $ab = function (string $href, string $rot, bool $on): string {
    return '<a href="' . h($href) . '" role="tab" aria-selected="' . ($on ? 'true' : 'false') . '"'
         . ' class="min-h-11 inline-flex items-center px-4 text-sm rounded-lg shrink-0 whitespace-nowrap '
         . ($on ? 'bg-brand-blue text-white font-medium' : 'text-slate-400 hover:text-white') . '">'
         . h($rot) . '</a>';
  };
  return '<div class="glass inline-flex max-w-full overflow-x-auto p-1 rounded-xl gap-1 mb-6" role="tablist">'
       . $ab('relatorios.php?v=trafego', 'Tráfego total', $vista === 'trafego')
       // ?v=loja explícito (Rodada 6): 'loja' perdeu o status de vista padrão do
       // bare "relatorios.php", que agora cai em 'trafego' — sem o parâmetro este
       // link voltaria a abrir Tráfego total em vez de Relatórios gerais.
       . $ab('relatorios.php?v=loja', 'Relatórios gerais', $vista === 'loja')
       . $ab('relatorios.php?v=analises', 'Análises', $vista === 'analises')
       . '</div>';
}

$lista = relatorios_carrega();
/* Três vistas no mesmo lugar. TRÁFEGO TOTAL é a vista PADRÃO desde a Rodada 6
   (o link da sidebar aponta pro "relatorios.php" cru, sem ?v=): é a ferramenta
   mais usada, o uso do dia a dia. RELATÓRIOS GERAIS são os números tipo export
   da LI, consulta ao vivo mas de uso mais pontual. ANÁLISES são textos escritos
   a pedido, para quando se precisa de um dado específico.

   O rótulo "Publicados" saiu porque descrevia só metade da página. `?v=analises`
   abre a lista escrita; `?v=numeros` continua aceito para não quebrar link antigo. */
$vparam = (string) ($_GET['v'] ?? '');
$vista  = ($vparam === 'analises' || $vparam === 'lista') ? 'analises' : ($vparam === 'loja' ? 'loja' : 'trafego');
$sel   = is_string($_GET['r'] ?? null) ? $_GET['r'] : '';   // ?r[]=x chega como array; cast direto só geraria warning
$atual = $lista[$sel] ?? null;                              // slug desconhecido (ou apagado) ⇒ cai no índice
/* Único ponto de verdade pra "esta carga de página vai incluir app-relatorios-numeros.js"
   (Rodada 7, correção do botão de tema): usado tanto pra decidir os <script> quanto pra
   decidir o bootstrap inline no fim do arquivo — as duas cópias da MESMA expressão booleana
   é que causavam o bug (bindShellControls() rodando duas vezes, cada clique de tema
   cancelando o anterior). Uma variável só não desalinha no futuro. */
$carregaNumeros = ($vista === 'loja' || $vista === 'trafego') && !$atual;
?>
<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Emaús · <?= $atual ? h($atual['titulo']) : 'Relatórios' ?></title>
  <link rel="icon" type="image/png" href="assets/emaus-icon-white.png" />
  <link rel="apple-touch-icon" href="assets/emaus-icon-white.png" />
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Space+Grotesk:wght@500;600;700&display=swap" rel="stylesheet" />
  <script src="https://cdn.tailwindcss.com/3.4.17"></script>
  <script src="https://unpkg.com/lucide@latest"></script>
  <script src="tailwind-config.js"></script>
  <link rel="stylesheet" href="theme.css" />
</head>
<body class="font-sans text-slate-200 antialiased">

  <div class="flex min-h-screen">

    <?php shell_sidebar($me, 'Relatórios'); ?>

    <!-- ===== MAIN ===== -->
    <main class="flex-1 min-w-0">
      <?php
        /* Plano 264: o miolo condicional continua sendo decidido nesta página. */
        $shellMiddle = $atual
          ? '<a href="relatorios.php" class="hidden lg:inline-flex items-center gap-1.5 text-sm text-slate-400 hover:text-white transition-colors focus:outline-none focus:ring-2 focus:ring-brand-blue/40 rounded"><i data-lucide="arrow-left" class="w-4 h-4"></i> Relatórios</a>'
          : '<div class="min-w-0 hidden lg:block"><h1 class="font-display text-2xl font-bold text-white">Relatórios</h1></div>';
        shell_header($me, [
          'sub' => 'Relatórios',
          'middle' => $shellMiddle,
        ]);
      ?>

      <?php if ($atual): ?>
        <!-- ===== LEITURA ===== -->
        <div class="px-5 sm:px-8 py-6 max-w-[1000px] mx-auto">
          <a href="relatorios.php" class="lg:hidden inline-flex items-center gap-1.5 mb-4 text-sm text-slate-400 hover:text-white transition-colors">
            <i data-lucide="arrow-left" class="w-4 h-4"></i> Todos os relatórios
          </a>
          <article class="glass rounded-2xl p-6 sm:p-9"><?= $atual['html'] ?></article>
        </div>

      <?php elseif ($vista === 'loja'): ?>
        <!-- ===== RELATÓRIOS GERAIS — números tipo export da LI (plano 161) ===== -->
        <div class="px-5 sm:px-8 py-8 sm:py-10 max-w-[1200px] mx-auto">
          <?= abas_relatorios($vista) ?>
          <div id="rel-numeros" data-vista="loja"></div>
        </div>

      <?php elseif ($vista === 'trafego'): ?>
        <!-- ===== TRÁFEGO TOTAL — vista PADRÃO desde a Rodada 6 (plano 283/plano 284), aba
             própria, sem passar pela pílula de sub-relatório ===== -->
        <div class="px-5 sm:px-8 py-8 sm:py-10 max-w-[1200px] mx-auto">
          <?= abas_relatorios($vista) ?>
          <div id="rel-numeros" data-vista="trafego"></div>
        </div>

      <?php else: ?>
        <!-- ===== ANÁLISES (os relatórios escritos) ===== -->
        <div class="px-5 sm:px-8 py-8 sm:py-10 max-w-[880px] mx-auto">
          <?= abas_relatorios($vista) ?>
          <?php if ($lista): ?>
            <p id="contador" class="text-sm text-slate-400" aria-live="polite">
              <?= count($lista) ?> <?= count($lista) === 1 ? 'análise escrita' : 'análises escritas' ?><span class="text-slate-600"> · </span>o mais recente em <span class="tnum"><?= h(reset($lista)['data']) ?></span>
            </p>

            <!-- busca e ordenação rodam no cliente: a lista inteira já veio do PHP, são
                 poucos relatórios e nenhum filtro justifica uma volta ao servidor -->
            <div class="mt-5 flex flex-wrap items-center gap-2.5">
              <div class="relative flex-1 min-w-[220px]">
                <i data-lucide="search" class="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500"></i>
                <input id="busca" type="search" autocomplete="off" spellcheck="false"
                       placeholder="Buscar por nome ou resumo" aria-label="Buscar análise"
                       class="w-full rounded-xl bg-ink-800/60 border border-line pl-9 pr-3 py-2.5 text-sm text-white placeholder:text-slate-500 outline-none focus:ring-2 focus:ring-brand-blue/40 transition" />
              </div>
              <select id="ordem" aria-label="Ordenar relatórios"
                      class="rounded-xl bg-ink-800/60 border border-line px-3 py-2.5 text-sm text-slate-300 cursor-pointer outline-none focus:ring-2 focus:ring-brand-blue/40">
                <option value="recente">Mais recentes</option>
                <option value="antigo">Mais antigos</option>
                <option value="az">Nome (A–Z)</option>
              </select>
            </div>

            <ul id="lista" class="mt-5 border-t border-line">
              <?php foreach ($lista as $slug => $rel): ?>
                <li class="group border-b border-line" data-slug="<?= h($slug) ?>">
                  <div class="flex items-start gap-3 sm:gap-5 py-5">
                    <a href="?r=<?= h(rawurlencode($slug)) ?>" class="min-w-0 flex-1 focus:outline-none focus:ring-2 focus:ring-brand-blue/40 rounded-lg">
                      <p class="text-[11px] uppercase tracking-[0.08em] text-slate-500 tnum"><?= h($rel['curta']) ?></p>
                      <h2 class="js-titulo mt-1.5 text-[17px] sm:text-[19px] font-semibold text-white leading-snug group-hover:text-brand-blue transition-colors"><?= h($rel['titulo']) ?></h2>
                      <?php if ($rel['resumo']): ?>
                        <p class="mt-1.5 text-sm text-slate-400 leading-relaxed line-clamp-2"><?= h($rel['resumo']) ?></p>
                      <?php endif; ?>
                    </a>
                    <!-- some no desktop até o hover; no toque fica sempre visível (sem hover, sem ação) -->
                    <div class="js-acoes flex items-center gap-0.5 shrink-0 pt-4 lg:opacity-0 lg:group-hover:opacity-100 lg:focus-within:opacity-100 transition-opacity">
                      <button class="js-renomear rounded-lg p-2 text-slate-500 hover:text-white hover:bg-ink-700/60 transition-colors focus:outline-none focus:ring-2 focus:ring-brand-blue/40" aria-label="Renomear relatório" title="Renomear">
                        <i data-lucide="pencil" class="w-4 h-4"></i>
                      </button>
                      <button class="js-apagar rounded-lg p-2 text-slate-500 hover:text-brand-red hover:bg-ink-700/60 transition-colors focus:outline-none focus:ring-2 focus:ring-brand-red/40" aria-label="Apagar relatório" title="Apagar">
                        <i data-lucide="trash-2" class="w-4 h-4"></i>
                      </button>
                    </div>
                  </div>
                </li>
              <?php endforeach; ?>
            </ul>
            <p id="vazio" class="hidden py-12 text-center text-sm text-slate-500">Nenhum relatório com esse termo.</p>
          <?php else: ?>
            <div class="glass rounded-2xl p-9 text-center">
              <i data-lucide="file-text" class="w-8 h-8 mx-auto text-slate-500"></i>
              <p class="mt-3 text-slate-300 font-medium">Nenhuma análise escrita ainda.</p>
              <p class="mt-1 text-sm text-slate-500">Cada relatório é um arquivo em <code class="text-slate-400">web/relatorios/</code>.</p>
            </div>
          <?php endif; ?>
        </div>
      <?php endif; ?>

      <footer class="px-5 sm:px-8 pt-6 pb-12 text-center text-xs text-slate-500 border-t border-line max-w-[1000px] mx-auto">
        <p class="max-w-3xl mx-auto leading-relaxed"><b>Tráfego total</b> cruza vendas, sessões do site e Meta Ads na mesma janela — é a vista padrão, aba irmã das outras duas. <b>Relatórios gerais</b> são consultados ao vivo no banco, sempre no período que você escolher. <b>Análises</b> são textos escritos a pedido: não se atualizam sozinhas — cada uma é um retrato do período que declara.</p>
        <p class="mt-3">criado por <a href="https://instagram.com/byloponte" target="_blank" rel="noopener noreferrer" class="text-brand-blue hover:text-brand-violet transition-colors cursor-pointer font-semibold focus:outline-none focus:ring-2 focus:ring-brand-blue/50 rounded">loponte</a></p>
      </footer>
    </main>
  </div>

  <?php shell_drawer($me, 'Relatórios'); ?>

  <div id="error-banner" class="hidden fixed inset-x-0 top-0 z-50 bg-brand-red/90 text-white text-sm text-center py-2 px-4"></div>

  <?php nav_script($me); ?>
  <script src="app-shared.js"></script>
  <?php if ($carregaNumeros): ?>
    <!-- o drawer vem ANTES: app-relatorios-numeros.js chama boot() na última linha, e boot()
         já usa ttFechar(); hoisting de função não atravessa script. boot() faz o próprio
         bootstrap (applyTheme/bindShellControls/buildTopNav/loadIdentity) — por isso o
         script inline logo abaixo NÃO repete essas chamadas quando carregaNumeros é
         verdadeiro (Rodada 7): duas chamadas de bindShellControls() na mesma carga
         duplicavam o listener de clique do botão de tema, e cada clique desfazia o
         anterior — 1 clique parecia não fazer nada. -->
    <script src="app-trafego-drawer.js"></script>
    <script src="app-relatorios-numeros.js"></script>
  <?php endif; ?>
  <script>
    // O conteúdo vem do PHP; o JS aqui é só o que a lista deixa o operador fazer.
    <?php if (!$carregaNumeros): ?>
    applyTheme(currentTheme());
    bindShellControls();
    buildTopNav('relatorios');
    loadIdentity();
    <?php endif; ?>

    const lista = document.getElementById('lista');

    async function acao(action, slug, extra = {}) {
      const r = await fetch('api/relatorios.php', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, slug, csrf: window.__CSRF, ...extra }),
      });
      if (r.status === 401) { location.href = 'login.php'; return null; }
      let d = {}; try { d = await r.json(); } catch (_) {}
      if (!d.ok) showError(d.message || 'Não deu para salvar. Tente de novo.');
      return d.ok ? d : null;
    }

    /** troca o <h2> por um input; Enter salva, Esc ou clicar fora desiste */
    function renomear(li) {
      const link = li.querySelector('a');
      const h2   = li.querySelector('.js-titulo');
      if (!link || !h2 || li.querySelector('.js-input')) return;
      const antigo = h2.textContent.trim();

      const inp = document.createElement('input');
      // bg-ink-800/60 (e não bg-ink-800): só a versão com /60 tem override de tema
      // claro no theme.css — sem isso o campo ficava escuro com o texto escuro no claro.
      inp.className = 'js-input flex-1 min-w-0 bg-ink-800/60 border border-line rounded-lg px-2.5 py-1.5 '
                    + 'text-[17px] sm:text-[19px] font-semibold text-white outline-none focus:ring-2 focus:ring-brand-blue/40';
      inp.value = antigo;
      inp.setAttribute('aria-label', 'Novo nome do relatório');

      // O campo entra NO LUGAR do link, não dentro dele. Enquanto ele substituía o <h2>,
      // ficava dentro do <a href="?r=">: clicar no texto para posicionar o cursor seguia
      // o link e abria o relatório. (Controle de formulário dentro de <a> também é HTML
      // inválido — nenhum preventDefault conserta isso direito.)
      link.classList.add('hidden');
      link.before(inp);
      // o pt-4 das ações existe para casar com o título, que fica abaixo da data; sem a
      // data na tela os ícones ficam baixos demais em relação ao campo.
      const acoes = li.querySelector('.js-acoes');
      acoes?.classList.replace('pt-4', 'self-center');
      inp.focus();
      inp.select();

      let encerrado = false, salvando = false;
      const fim = (texto) => {
        if (encerrado) return;
        encerrado = true;
        h2.textContent = texto;
        inp.remove();
        link.classList.remove('hidden');
        acoes?.classList.replace('self-center', 'pt-4');
        aplica();                         // nome novo pode mudar o A–Z e o que a busca acha
      };

      inp.addEventListener('keydown', async (e) => {
        if (e.key === 'Escape') return fim(antigo);
        if (e.key !== 'Enter') return;
        e.preventDefault();
        const novo = inp.value.trim();
        if (novo === antigo) return fim(antigo);
        // desabilitar o campo tira o foco dele, o que dispara o blur abaixo: sem esta
        // trava o "desiste" cancelava a edição antes do POST voltar, e o nome novo só
        // aparecia depois de recarregar a página.
        salvando = true;
        inp.disabled = true;
        const r = await acao('rename', li.dataset.slug, { titulo: novo });
        salvando = false;
        // nome vazio = volta a valer o que está no arquivo; o servidor devolve qual ficou
        fim(r ? (r.titulo || antigo) : antigo);
      });
      inp.addEventListener('blur', () => { if (!salvando) fim(antigo); });
    }

    /** confirma na própria linha — sem confirm() do navegador */
    function apagar(li) {
      const acoes = li.querySelector('.js-acoes');
      if (!acoes || acoes.dataset.confirmando) return;
      const original = acoes.innerHTML;
      acoes.dataset.confirmando = '1';
      acoes.innerHTML = '<span class="text-xs text-slate-400 mr-1">Apagar?</span>'
        + '<button class="js-sim rounded-lg px-2.5 py-1.5 text-xs font-semibold text-brand-red hover:bg-brand-red/10 transition-colors">Apagar</button>'
        + '<button class="js-nao rounded-lg px-2.5 py-1.5 text-xs text-slate-400 hover:text-white transition-colors">Cancelar</button>';

      const desiste = () => { acoes.innerHTML = original; delete acoes.dataset.confirmando; lucide.createIcons(); };
      acoes.querySelector('.js-nao').addEventListener('click', desiste);
      acoes.querySelector('.js-sim').addEventListener('click', async () => {
        if (!await acao('delete', li.dataset.slug)) return desiste();
        li.querySelector('a').classList.add('opacity-40', 'line-through', 'pointer-events-none');
        acoes.innerHTML = '<button class="js-desfazer rounded-lg px-2.5 py-1.5 text-xs font-semibold text-brand-blue hover:bg-brand-blue/10 transition-colors">Desfazer</button>';
        acoes.querySelector('.js-desfazer').addEventListener('click', async () => {
          if (await acao('restore', li.dataset.slug)) location.reload();
        });
      });
    }

    lista?.addEventListener('click', (e) => {
      if (e.target.closest('.js-renomear')) { e.preventDefault(); renomear(e.target.closest('li[data-slug]')); }
      if (e.target.closest('.js-apagar'))   { e.preventDefault(); apagar(e.target.closest('li[data-slug]')); }
    });

    // ---------- busca e ordenação ----------
    const busca    = document.getElementById('busca');
    const ordem    = document.getElementById('ordem');
    const vazio    = document.getElementById('vazio');
    const contador = document.getElementById('contador');
    const contadorCheio = contador?.innerHTML;
    const ORDEM_KEY = 'relatorios:ordem';

    // sem acento e sem caixa: quem digita "video" tem de achar "vídeo"
    const simplifica = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

    function aplica() {
      if (!lista || !busca || !ordem) return;
      const itens = [...lista.querySelectorAll('li[data-slug]')];
      const termo = simplifica(busca.value.trim());

      let achados = 0;
      itens.forEach((li) => {
        // textContent, não innerText: innerText devolve '' para item já escondido, e o
        // item nunca mais voltaria ao apagar uma letra do termo.
        const bate = !termo || simplifica(li.textContent).includes(termo);
        li.classList.toggle('hidden', !bate);
        if (bate) achados++;
      });

      // o nome do arquivo começa com a data ⇒ ordenar por slug é ordenar por data
      const modo = ordem.value;
      const titulo = (li) => simplifica(li.querySelector('.js-titulo')?.textContent || '');
      itens.sort((a, b) =>
        modo === 'az'     ? titulo(a).localeCompare(titulo(b)) :
        modo === 'antigo' ? a.dataset.slug.localeCompare(b.dataset.slug)
                          : b.dataset.slug.localeCompare(a.dataset.slug));
      itens.forEach((li) => lista.append(li));

      vazio?.classList.toggle('hidden', achados > 0);
      if (contador) {
        contador.innerHTML = termo
          ? achados + ' de ' + itens.length + (itens.length === 1 ? ' relatório' : ' relatórios')
          : contadorCheio;
      }
    }

    if (busca && ordem) {
      ordem.value = localStorage.getItem(ORDEM_KEY) || 'recente';
      if (!ordem.value) ordem.value = 'recente';        // valor velho/inválido guardado
      busca.addEventListener('input', aplica);
      ordem.addEventListener('change', () => { localStorage.setItem(ORDEM_KEY, ordem.value); aplica(); });
      aplica();
    }

    lucide.createIcons();
  </script>
</body>
</html>
