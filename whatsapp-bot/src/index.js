import { makeWASocket, useMultiFileAuthState, DisconnectReason, Browsers,
         jidDecode, fetchLatestBaileysVersion } from '@whiskeysockets/baileys';
import qrcode from 'qrcode-terminal';
import fs from 'node:fs';
import path from 'node:path';

import { classificar } from './mensagem.js';
import { numeroPermitido, telefonesDaAllowlist } from './allowlist.js';
import { responder, limparEntrada, VOZ_LOPONTE, INSTRUCOES_SDR } from './conversa.js';
import { filtrarSaida, MSG_FALLBACK_BLOQUEIO } from './guarda.js';
import { ehCrise, tratarCrise } from './crise.js';
import { enviarHumanizado } from './humano.js';
import { enviar } from './enviar.js';
import { logar, logarAlto } from './log.js';
import { pecaViva, TEM_CRED } from './loja_viva.js';
import { montarIndice, montarIndiceDoSite, acharPecas, acharCategoria, pecaAtivaDaConversa,
         pecaDaOfertaRecente, esquecerBloqueados } from './catalogo_vivo.js';
import { produtosDoSite, resolverId } from './sitemap.js';
import { pedePromocao, outletMaisVendidos, JANELA_DIAS } from './outlet.js';
import { comTravaPorChave } from './trava.js';
import { soCumprimentou } from './saudacao.js';
import { excedeuLimiteTelefone, excedeuLimiteCliDia } from './limites.js';   // 125
import {
  carregarHistorico, salvarTurno, apagar, estaOptOut, reativar, travadoPorCrise, manutencaoBoot,
  nudgeJaEnviado, marcarNudgeEnviado, mapearLid,
} from './persistencia.js';
import {
  humanoNoComando, assumirHumano, rearmarRetomadas, agendarNudge, cancelarNudge,
} from './handover.js';

const sleep = ms => new Promise(r => setTimeout(r, ms));

// peça nova (viva no site, ausente do loja.json velho) entra com id:null + slug.
// resolve o id pela página do produto só quando o cliente de fato cita a peça. (141)
async function garantirId(n) {
  if (n.id) return n;
  const id = n.slug ? await resolverId(n.slug) : null;
  return id ? { ...n, id } : null;
}
const MSG_SEM_AUDIO = 'oi, por aqui eu ainda só leio texto, não escuto áudio... escreve que eu te respondo :)';
const MSG_OPTOUT = 'beleza, não te mando mais nada por aqui. se um dia mudar de ideia, é só escrever "voltar".';
const MSG_VOLTOU = 'que bom te ver de volta! me conta, como posso te ajudar?';
// Pede pra apagar SEM a palavra exata. Exige verbo + objeto ("limpar a conversa"), nunca o verbo
// sozinho: "quero limpar o guarda-roupa" não pode virar oferta de exclusão de dados.
const PEDE_APAGAR = /\b(apagar|apague|apaga|limpar|limpe|limpa|deletar|delete|deleta|excluir|exclua|exclui|zerar|zera)\b[^.!?]{0,40}\b(conversa|convers[ãa]o|hist[óo]rico|mensagens|dados|tudo|chat)\b/i;
const MSG_COMO_APAGAR = 'consigo sim! pra apagar é só me mandar a palavra "apagar" sozinha, ' +
  'numa mensagem só dela... aí eu apago a conversa inteira e paro de te mandar mensagem. ' +
  'se depois mudar de ideia, escreve "voltar" que eu volto.';
const SYSTEM_PROMPT = VOZ_LOPONTE + '\n\n' + INSTRUCOES_SDR;

// Rede de segurança: os caminhos conhecidos são tratados um a um, mas o node 24 mata o
// processo em QUALQUER rejeição solta e o bot não tem supervisor pra reerguer — morrer é
// sempre pior que seguir degradado, porque a falha vira silêncio total e ninguém percebe.
// Loga alto e continua (114). ponytail: se um dia houver supervisor (launchd/pm2), inverter
// isto pra sair com código != 0 e deixar o supervisor reiniciar limpo.
process.on('unhandledRejection', e => logarAlto({ evento: 'rejeicao_nao_tratada', erro: String(e) }));
process.on('uncaughtException',  e => logarAlto({ evento: 'excecao_nao_tratada', erro: String(e) }));

// --- ritmo (075): knobs por env pra teste; defaults = produção ---
const DEBOUNCE_MS   = Number(process.env.BOT_DEBOUNCE_MS   || 6000);
const PENSAR_MIN_MS = Number(process.env.BOT_PENSAR_MIN_MS ?? 2000);
const PENSAR_MAX_MS = Number(process.env.BOT_PENSAR_MAX_MS ?? 6000);
// Espera antes de refazer a busca quando a Loja Integrada falhou. 20s é chute calibrável: o
// timeout dela é 10s e a janela de rate-limit é por minuto. Knob por env pra testar rápido.
const ESPERA_MS = Number(process.env.BOT_ESPERA_MS || 20_000);
const MSG_VOU_OLHAR = 'deixa eu olhar isso certinho, já te respondo... um segundinho';
// Fecho honesto: NÃO promete de novo. Quem promete é o código, e ele já tentou duas vezes.
const MSG_SEM_DADO = 'essa eu não consegui confirmar daqui agora, mas tá certinho na página, coletivoemaus.com';

// --- índice de nomes do painel (loja.json) + ofertas; variações/estoque vêm AO VIVO por peça (082/083) ---
const LOJA_JSON = process.env.BOT_LOJA_JSON ||
  path.join(import.meta.dirname, '..', '..', 'web', 'data', 'loja_catalogo.json');   // env p/ repo separado; fallback = monorepo, enxuto sem PII (142/145)
let INDICE = [], OFERTA_GIRAR = [], OFERTA_ACABANDO = [], CATEGORIAS = {};
async function recarregarIndice() {
  esquecerBloqueados();   // as duas fontes do collector recarregam juntas (137)
  const loja = JSON.parse(fs.readFileSync(LOJA_JSON, 'utf8'));   // id/sku/baldes + fallback
  const slugs = await produtosDoSite();                          // null em qualquer falha
  const r = slugs ? montarIndiceDoSite(slugs, loja) : montarIndice(loja);
  INDICE = r.index; OFERTA_GIRAR = r.girar; OFERTA_ACABANDO = r.acabando; CATEGORIAS = r.categorias;
  logarAlto({ evento: slugs ? 'indice_do_site' : 'indice_fallback_loja', n: INDICE.length });
  const idadeH = (Date.now() - fs.statSync(LOJA_JSON).mtimeMs) / 3_600_000;
  if (idadeH > 48) logarAlto({ evento: 'loja_json_velho', idade_horas: Math.round(idadeH) });
}
if (!fs.existsSync(LOJA_JSON)) {
  console.error(`loja_catalogo.json não encontrado em ${LOJA_JSON} — gerado pelo collector (run_loja).`);
  process.exit(1);
}
try { await recarregarIndice(); }
catch (e) { console.error(`loja_catalogo.json inválido/corrompido em ${LOJA_JSON}: ${e.message}`); process.exit(1); }
// Sem credencial da Loja Integrada o bot ainda conversa, mas não sabe preço, estoque nem link de
// NENHUMA peça — responde "deixa eu confirmar" pra sempre. Não derruba o boot (a conversa ainda
// vale), mas grita, porque antes isso era invisível e só aparecia como reclamação de cliente. (127)
if (!TEM_CRED) {
  console.error('ATENÇÃO: sem credencial da Loja Integrada — o bot não vai saber preço, estoque nem link de nenhuma peça.');
  logarAlto({ evento: 'sem_credencial_loja' });
}
setInterval(() => { recarregarIndice().catch(e => logarAlto({ evento: 'erro_recarga_indice', erro: String(e) })); }, 30 * 60_000).unref?.();  // loja.json muda ~1×/dia

// --- jid de cada telefone (pra responder no lugar certo, inclusive na retomada) ---
const jidPorTelefone = new Map();
const avisadosForaDaLista = new Set();   // 1 aviso de console por identidade por processo (112)
const jidDe = tel => jidPorTelefone.get(tel) ??
  (tel.startsWith('lid:') ? `${tel.slice(4)}@lid` : `${tel}@s.whatsapp.net`);

// --- debounce (Step 10): 3 mensagens em 5s viram 1 chamada só ---
const debounces = new Map();   // telefone -> Timeout
function cancelarDebounce(tel) {
  const t = debounces.get(tel);
  if (t) { clearTimeout(t); debounces.delete(tel); }
}
function agendar(r) {
  const textoLimpo = limparEntrada(r.texto);
  salvarTurno(r.telefone, 'user', textoLimpo);   // acumula já — sobrevive a crash no meio da janela
  cancelarDebounce(r.telefone);
  const t = setTimeout(() => {
    debounces.delete(r.telefone);
    gerarEEnviar(r.telefone).catch(e =>
      logarAlto({ evento: 'erro_processar', telefone: r.telefone, erro: String(e) }));
  }, DEBOUNCE_MS);
  debounces.set(r.telefone, t);
}

// --- nudge de conversa (Step 8, exceção 2026-07-15) — 1x por conversa, guardas duras ---
const NUDGE_TEXTO = 'tá procurando alguma peça específica ou quer que eu te indique alguma?';

function talvezAgendarNudge(tel) {
  if (nudgeJaEnviado(tel) || travadoPorCrise(tel) || estaOptOut(tel) || humanoNoComando(tel)) return;
  const mensagensCliente = carregarHistorico(tel).filter(m => m.role === 'user');
  // ANTES exigia exatamente 1 mensagem: com o bot abrindo já com "como posso te ajudar?", o
  // cliente costuma responder o cumprimento ("tudo bem e vc?") e o nudge nunca disparava.
  if (!soCumprimentou(mensagensCliente)) return;

  agendarNudge(tel, async telAgendado => {
    // timer descarta a promise (handover.js) — sem este catch, uma falha de envio no nudge
    // derrubava o processo inteiro (114)
    try {
    if (nudgeJaEnviado(telAgendado) || travadoPorCrise(telAgendado) || estaOptOut(telAgendado) ||
        humanoNoComando(telAgendado)) return;
    const aindaSoUmaSaudacao = soCumprimentou(carregarHistorico(telAgendado).filter(m => m.role === 'user'));
    if (!aindaSoUmaSaudacao) return;   // cliente já falou de novo → não é mais "ficou quieto"

    await enviarHumanizado(SOCK, jidDe(telAgendado), null, NUDGE_TEXTO);
    salvarTurno(telAgendado, 'assistant', NUDGE_TEXTO);
    marcarNudgeEnviado(telAgendado);
    logar({ telefone: telAgendado, direcao: 'bot', tipo: 'nudge', texto: NUDGE_TEXTO });
    } catch (e) {
      logarAlto({ evento: 'erro_nudge', telefone: tel, erro: String(e) });
    }
  });
}

// --- núcleo: gera 1 resposta cobrindo tudo que está pendurado no histórico (debounce OU retomada) ---
async function gerarEEnviarInterno(tel) {
  if (travadoPorCrise(tel) || estaOptOut(tel) || humanoNoComando(tel)) return;

  const hist = carregarHistorico(tel);
  const ultimo = hist[hist.length - 1];
  if (!ultimo || ultimo.role !== 'user') return;   // nada de cliente pendurado — não manda nada sozinho
  const historicoAnterior = hist.slice(0, -1);

  if (excedeuLimiteCliDia()) { logarAlto({ evento: 'limite_cli_dia', telefone: tel }); return; }

  const jid = jidDe(tel);
  const t0 = Date.now();
  // qual(is) peça(s) estão na mesa? prioridade: (1) o que o cliente nomeou AGORA; (2) pediu um
  // TIPO agora ("tem moletom?") → modo categoria, sem arrastar peça velha; (3) a peça ATIVA da
  // conversa (a última que o CLIENTE nomeou — fala do bot só desempata). Antes, um "m" solto
  // grudava na peça que o BOT citou por último e o bot respondia produto errado (088).
  // o cliente respondeu com o apelido de algo que o bot ofereceu? isso vem antes do casamento
  // genérico, que nesse caso pega a peça errada (o apelido casa com o nome mais curto: "jesus
  // king" levava à "jesus is king" no lugar da "jesus king of kings" ofertada, ao vivo 21/07).
  // Varre as ofertas da mais nova pra mais velha — "o king que me disse" pode ser de 2 turnos
  // atrás. Só resolve quando é inequívoco; senão, fluxo de sempre.
  const daOferta = pecaDaOfertaRecente(ultimo.content, historicoAnterior, INDICE);
  const nomeadas = daOferta.length ? daOferta : acharPecas(ultimo.content, INDICE);
  const categoria = nomeadas.length ? null : acharCategoria(ultimo.content, CATEGORIAS);
  const ativas = nomeadas.length ? nomeadas
    : categoria ? []
    : pecaAtivaDaConversa(historicoAnterior, INDICE);
  const comId = (await Promise.all(ativas.map(garantirId))).filter(Boolean);
  let pecasVivas = (await Promise.all(comId.map(n => pecaViva(n.id)))).filter(Boolean);  // 1-3 GETs/peça
  // A LOJA FALHOU e o cliente citou peça: em vez de o MODELO prometer confirmar e ninguém
  // voltar (o cliente cobrou "confirmou?" ao vivo em 21/07), quem promete é o CÓDIGO — e ele
  // cumpre aqui mesmo. A espera é INLINE de propósito: a trava por telefone (comTravaPorChave)
  // segue segurada durante toda esta função, então a volta não pode ser coalescida pra fora,
  // não pega socket zumbi (reconexão troca o SOCK) e não sobra estado pra disparar rajada
  // depois de um restart — que é o que timer ou fila no banco trariam.
  // NENHUMA peça (não "alguma"): com dado parcial o modelo já responde do que tem, e prometer
  // por cima de resposta boa vira mensagem sem gatilho — risco de ban por nada.
  if (ativas.length && !pecasVivas.length) {
    await enviarHumanizado(SOCK, jid, null, MSG_VOU_OLHAR);
    salvarTurno(tel, 'assistant', MSG_VOU_OLHAR);   // o bot precisa LEMBRAR que prometeu
    logar({ telefone: tel, direcao: 'bot', tipo: 'promessa', texto: MSG_VOU_OLHAR });
    await sleep(ESPERA_MS);
    // o Lucas pode ter assumido nesses segundos — mesmo re-check das outras portas
    if (travadoPorCrise(tel) || estaOptOut(tel) || humanoNoComando(tel)) return;
    const comId = (await Promise.all(ativas.map(garantirId))).filter(Boolean);
    pecasVivas = (await Promise.all(comId.map(n => pecaViva(n.id)))).filter(Boolean);
    if (!pecasVivas.length) {   // 2ª falha: fecha honesto. Prometer de novo seria o mesmo bug.
      logarAlto({ evento: 'volta_sem_dado', telefone: tel, pedidas: ativas.length });
      await enviarHumanizado(SOCK, jid, null, MSG_SEM_DADO);
      salvarTurno(tel, 'assistant', MSG_SEM_DADO);
      return;
    }
    logarAlto({ evento: 'volta_com_dado', telefone: tel });
  }
  // perguntou de promoção? o outlet é a promoção real da loja (cache de 30min lá dentro).
  // [] quando a busca falha → o prompt não recebe o bloco e o bot só diz que vai confirmar.
  const promo = pedePromocao(ultimo.content)
    ? { dias: JANELA_DIAS, nomes: await outletMaisVendidos() } : null;

  let resposta;
  try {
    resposta = await responder({ girar: OFERTA_GIRAR, acabando: OFERTA_ACABANDO, categoria, promo }, pecasVivas, historicoAnterior, ultimo.content);
  } catch (e) {
    logarAlto({ evento: 'erro_cli', telefone: tel, erro: String(e) });
    return;
  }
  // absorve a latência (busca ao vivo + CLI) num delay humano de "viu e tá pensando" (2-6s)
  await sleep(Math.max(0, (PENSAR_MIN_MS + Math.random() * (PENSAR_MAX_MS - PENSAR_MIN_MS)) - (Date.now() - t0)));

  if (travadoPorCrise(tel) || estaOptOut(tel) || humanoNoComando(tel)) {
    logar({ telefone: tel, bloqueado: 'estado_mudou_em_voo' });
    return;
  }

  const veredito = filtrarSaida(resposta, pecasVivas, SYSTEM_PROMPT);
  if (!veredito.ok) {
    logarAlto({ evento: 'bloqueado_saida', telefone: tel, motivo: veredito.motivo, texto: resposta });
    await enviarHumanizado(SOCK, jid, null, MSG_FALLBACK_BLOQUEIO);
    // salva o que o CLIENTE recebeu (nunca o texto bloqueado). Sem isto o 'user' fica pendurado
    // como última fala: o bot não lembra o que respondeu e o turno seguinte regenera a MESMA
    // entrada → mesmo bloqueio → 2º fallback. Foi o laço que o cliente sofreu 2× em 21/07,
    // até vir cobrar "confirmou?". Regerar aqui não adianta (mesma entrada, mesma guarda) —
    // por isso o fallback também deixou de prometer volta.
    salvarTurno(tel, 'assistant', MSG_FALLBACK_BLOQUEIO);
    return;
  }

  await enviarHumanizado(SOCK, jid, null, resposta);
  salvarTurno(tel, 'assistant', resposta);
  logar({ telefone: tel, direcao: 'bot', texto: resposta });
  talvezAgendarNudge(tel);
}

// 1 geração em voo por telefone; o que chegar no meio é coalescido numa passada extra (077)
const gerarEEnviar = comTravaPorChave(gerarEEnviarInterno);

function retomar(tel) {
  return gerarEEnviar(tel).catch(e =>
    logarAlto({ evento: 'erro_retomada', telefone: tel, erro: String(e) }));
}

// --- conexão (Step 10) ---
const AUTH_DIR = path.join(import.meta.dirname, '..', 'auth');
const INICIO = Date.now();
let NOSSO_NUMERO = null;
let SOCK = null;   // socket CORRENTE: os timers leem daqui em vez de capturar o do momento em que foram armados (126)
let tentativas = 0;

// Resolve o LID de cada telefone da allowlist e persiste o par (120). Assim uma msg @lid de um
// número conhecido é reconhecida pelo telefone, mesmo que o WA nunca mande o senderPn.
async function resolverLidsDaAllowlist(sock) {
  for (const tel of telefonesDaAllowlist()) {
    try {
      const r = await sock.onWhatsApp(tel);
      const lidJid = r?.[0]?.lid;                       // ex.: "4574307954817@lid"
      const lidUser = lidJid ? String(lidJid).split('@')[0] : null;
      if (lidUser) { mapearLid(lidUser, tel); logarAlto({ evento: 'lid_resolvido', telefone: tel, lid: lidUser }); }
    } catch (e) {
      logarAlto({ evento: 'erro_resolver_lid', telefone: tel, erro: String(e) });
    }
  }
}

async function start() {
  const { state, saveCreds } = await useMultiFileAuthState(AUTH_DIR);
  let version;   // undefined → baileys usa a embutida (fallback offline); embutida velha = WA rejeita registro novo
  try { ({ version } = await fetchLatestBaileysVersion()); }
  catch { console.error('não deu pra buscar a versão do WA Web — usando a embutida'); }
  console.log('wa web:', (version ?? ['embutida']).join('.'));
  const sock = makeWASocket({
    auth: state,
    version,
    browser: Browsers.macOS('Desktop'),
    markOnlineOnConnect: false,   // default TRUE: número online 24/7 é o tell de bot mais óbvio
    syncFullHistory: false,
  });
  SOCK = sock;   // reconexão troca o socket; quem disparar depois tem que usar o novo (126)
  sock.ev.on('creds.update', saveCreds);   // SEM ISSO: QR novo a cada restart

  let pareamentoPedido = false;
  sock.ev.on('connection.update', ({ connection, lastDisconnect, qr }) => {
    if (qr) {
      qrcode.generate(qr, { small: true });
      if (process.env.BOT_PAREAMENTO && !pareamentoPedido && !state.creds.registered) {
        pareamentoPedido = true;
        sock.requestPairingCode(process.env.BOT_PAREAMENTO.replace(/\D/g, ''))
          .then(c => console.log(`código de pareamento: ${c.match(/.{1,4}/g).join('-')}\n` +
            'no celular: WhatsApp → Aparelhos conectados → Conectar um aparelho → ' +
            '"Conectar com número de telefone"'))
          .catch(e => console.error('pareamento por número falhou:', e?.message));
      }
    }
    if (connection === 'open') {
      NOSSO_NUMERO = jidDecode(sock.user.id).user;
      tentativas = 0;
      console.log('conectado');
      rearmarRetomadas(retomar);   // 1×: timers em memória não sobrevivem a restart
      resolverLidsDaAllowlist(sock).catch(e => logarAlto({ evento: 'erro_resolver_lid', erro: String(e) }));
    }
    if (connection === 'close') {
      const code = lastDisconnect?.error?.output?.statusCode;
      if (code === DisconnectReason.loggedOut) {
        console.error('deslogado: apague auth/ e reescaneie');
        process.exit(1);
      }
      // arrow + catch: setTimeout(start,...) passava args do timer pro start e descartava a
      // promise — falha na reconexão matava o processo justo quando já estava instável (114)
      setTimeout(() => { start().catch(e => logarAlto({ evento: 'erro_reconexao', erro: String(e) })); },
                 Math.min(2 ** ++tentativas * 1000, 60_000));   // backoff: reconnect em loop é vetor de ban
    }
  });

  sock.ev.on('messages.upsert', async ({ messages }) => {   // `type` IGNORADO de propósito (Step 7)
    for (const msg of messages) {
      // handler async: o EventEmitter do baileys descarta a promise, então uma rejeição sem
      // tratamento aqui dentro subia sem handler e o node 24 matava o processo — bot sumia
      // sem log (114). try por MENSAGEM: uma ruim não leva o lote junto.
      try {
      const r = classificar(msg, INICIO, NOSSO_NUMERO);
      if (r.tipo === 'ignorar') continue;
      if (!numeroPermitido(r.telefone)) {
        logar({ ...r, ignorada: true });
        // Rejeição só no jsonl é invisível: 3 mensagens do operador vindas de um chat @lid
        // morreram aqui em 3 dias sem ninguém ver (112). 1 aviso por identidade por processo
        // — ponytail: Set em memória, reseta no restart; é o suficiente pra não virar spam.
        if (!avisadosForaDaLista.has(r.telefone)) {
          avisadosForaDaLista.add(r.telefone);
          console.warn(`fora da allowlist: ${r.telefone} — pra autorizar, ` +
                       `acrescente "${r.telefone}" em BOT_ALLOWLIST no .env e reinicie`);
        }
        continue;
      }
      // chat @lid só entra pra identidade lid: (075) — identidade telefônica segue no caminho comprovado @s.whatsapp.net
      if (msg.key.remoteJid && (!msg.key.remoteJid.endsWith('@lid') || r.telefone.startsWith('lid:')))
        jidPorTelefone.set(r.telefone, msg.key.remoteJid);

      if (r.tipo === 'humano') {
        cancelarNudge(r.telefone);   // o Lucas assumiu — nudge automático não faz mais sentido aqui
        assumirHumano(r, cancelarDebounce, retomar);
        continue;
      }
      if (travadoPorCrise(r.telefone)) {
        // cliente travado por crise mandou mensagem: LOGA (antes sumia em silêncio e o operador
        // nunca sabia que tinha alguém esperando resposta num número travado). Não responde — a
        // trava é intencional; só dá visibilidade pro operador atender/soltar. (123)
        logarAlto({ evento: 'msg_em_crise', telefone: r.telefone, texto: r.texto ?? '[mídia]' });
        continue;
      }
      if (estaOptOut(r.telefone)) {
        // quem está em opt-out tem tudo descartado — mas a palavra de retorno precisa ser ouvida
        // AQUI, senão não há caminho de volta (antes o `continue` matava a mensagem antes de
        // qualquer checagem, e nada no código removia da tabela optout). (127)
        if (/^\s*voltar\s*$/i.test(r.texto ?? '')) {
          reativar(r.telefone);
          await enviar(sock, msg.key.remoteJid, MSG_VOLTOU);
          logarAlto({ evento: 'optout_desfeito', telefone: r.telefone });
        }
        continue;
      }
      if (/^\s*(apagar|sair|parar|stop)\s*$/i.test(r.texto ?? '')) {
        cancelarDebounce(r.telefone); cancelarNudge(r.telefone);
        // confirma ANTES de apagar: o cliente precisa saber que parou de verdade e como voltar.
        // Antes o bot só emudecia, e quem digitou "sair" por engano perdia o atendimento sem
        // nunca entender o porquê. Loga alto porque é o único caminho que age no cliente sem
        // deixar rastro (mesmo argumento do msg_em_crise, plano 123). (127)
        await enviar(sock, msg.key.remoteJid, MSG_OPTOUT);
        apagar(r.telefone);
        logarAlto({ evento: 'optout', telefone: r.telefone });
        continue;
      }
      if (humanoNoComando(r.telefone)) {           // Lucas no comando: ACUMULA, não responde
        salvarTurno(r.telefone, 'user', r.texto ? limparEntrada(r.texto) : '[mídia]');
        continue;
      }
      if (ehCrise(r.texto ?? '')) {                 // 9a: roda ANTES do LLM
        cancelarDebounce(r.telefone); cancelarNudge(r.telefone);
        salvarTurno(r.telefone, 'user', limparEntrada(r.texto ?? ''));
        await tratarCrise(sock, jidDe(r.telefone), r.telefone);
        continue;
      }
      if (excedeuLimiteTelefone(r.telefone)) { logarAlto({ evento: 'limite_msg_hora', telefone: r.telefone }); continue; }
      // PEDIU PRA APAGAR, mas não com a palavra exata ("quero limpar a conversa"). O modelo NÃO
      // tem como apagar nada — e, deixado por conta dele, ele MENTE: ao vivo em 21/07 respondeu
      // "claro, já apaguei tudo aqui" com os 20 registros intactos no banco. Afirmar exclusão de
      // dado que não foi excluído é grave (LGPD), então esta resposta é do CÓDIGO, fixa, e só
      // ENSINA a palavra — apagar de verdade continua exigindo o comando exato, porque apagar
      // por engano é irreversível.
      if (PEDE_APAGAR.test(r.texto ?? '')) {
        salvarTurno(r.telefone, 'user', limparEntrada(r.texto));
        await enviar(sock, msg.key.remoteJid, MSG_COMO_APAGAR);
        salvarTurno(r.telefone, 'assistant', MSG_COMO_APAGAR);
        logarAlto({ evento: 'pediu_apagar_sem_comando', telefone: r.telefone });
        continue;
      }
      if (!r.texto) { await enviar(sock, msg.key.remoteJid, MSG_SEM_AUDIO); continue; }  // áudio: pede escrito
      agendar(r);
      } catch (e) {
        logarAlto({ evento: 'erro_upsert', erro: String(e) });
      }
    }
  });

  return sock;
}

manutencaoBoot();   // poda msgs_bot/msgs_vistas (>2 dias) + retenção 90 dias, uma vez no boot
const arranque = start();   // variável em vez de `start().catch(...)` solto: uma linha começando
arranque.catch(e => { console.error('falha no boot:', e); process.exit(1); });   // literalmente com "start()" colidiria com o grep que prova que não sobrou chamada nua (114)
