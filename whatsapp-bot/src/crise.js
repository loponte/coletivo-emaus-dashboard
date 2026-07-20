import { enviar } from './enviar.js';
import { marcarCrise } from './persistencia.js';
import { logarAlto } from './log.js';

// Lista de pessoas próximas (luto). FIM = fim-de-palavra unicode: fecha depois de acento (avó,
// mãe, irmã) — o \b ASCII não fecha — e impede "país" casar "pai". (123)
const PESSOA = '(pai|m[ãa]es?|filh[oa]s?|marido|espos[ao]s?|mulher|irm[ãa]os?|irm[ãa]s?|av[óôo]s?|vov[óô]s?|v[óô]|net[oa]s?|beb[êe]s?|companheir[ao]s?|amig[oa]s?|nam[oó]rad[oa]s?|parceir[ao]s?|prim[oa]s?|ti[oa]s?|sobrinh[oa]s?|chefe|colega|vizinh[oa]s?)';
const FIM = '(?![a-zà-ÿ])';

// Termos inequívocos: sem sentido banal comum. Prefixos (suic, estupr, abusad, depress) SEM \b
// final pra pegar sufixos ("suicídio", "estuprada"); palavras completas COM \b. Tirados do regex
// antigo por darem falso positivo: morreu (→ MORTE+pessoa), luto ("de luto pelo time"), terminal
// ("terminal de ônibus"), abuso solto ("abuso de preço"), me bate solto ("me bate uma fome"). (123)
const CRISE = /\bme matar\b|\bsuic[ií]d|tirar (a |minha )?vida|n[ãa]o aguento mais (viver|vida)|quero morrer|vou morrer|\bme cortar\b|\bme machucar\b|\b[óo]bito\b|\bvel[óo]rio\b|\bc[âa]ncer\b|\bleucemia\b|\bestupr|abuso (sexual|infantil)|sofri (abuso|ass[eé]dio)|fui abusad|\bdepress[ãa]o|\bna uti\b|internad[oa] na uti/i;
// Morte: "morreu"/"faleceu" só é crise se houver PESSOA na frase — evita "celular morreu". (123)
const MORTE = /\b(morreu|faleceu|n[ãa]o resistiu)\b/i;
const TEM_PESSOA = new RegExp('\\b(minh[ao]|meu|a|o|nossa?|nosso)\\s+' + PESSOA + FIM, 'iu');
// Perda: "perdi meu pai" — os verbos de morte não pegam esse fraseado. Exige ARTIGO + pessoa,
// pra NÃO disparar em "perdi meu pedido/rastreio". (mantém a decisão de 2026-07-15)
const PERDA_PESSOA = new RegExp('\\bperd(i|emos|eu)\\s+(a|o|minha|meu|minhas|meus|uma|um)\\s+' + PESSOA + FIM, 'iu');
// Violência doméstica: "me bate/agride" — nega "me bate uma/um" (fome/saudade/vontade). (123)
const VIOLENCIA = /\bme (bate|bateu|batia|agride|agrediu|agredia|espanca|espancou|bater)\b(?!\s+(uma|um)\b)/i;
export const ehCrise = t =>
  CRISE.test(t) || PERDA_PESSOA.test(t) || (MORTE.test(t) && TEM_PESSOA.test(t)) || VIOLENCIA.test(t);
export const RESPOSTA_CRISE =
  'poxa, sinto muito de verdade. não vou te responder no automático agora.\n' +
  'se você tá em risco, liga 188 — CVV, 24h, de graça.\n' +               // 188/CVV em maiúscula de propósito (reconhecível)
  'e se quiser, me fala que eu chamo uma pessoa do coletivo pra te ouvir de verdade.';

/** Casou a crise: responde 1x com acolhimento, trava o número (permanente, só o operador solta
 * na mão via persistencia.soltarCrise) e loga ALTO — é o evento mais sensível do bot. */
export async function tratarCrise(sock, jid, telefone) {
  await enviar(sock, jid, RESPOSTA_CRISE);
  marcarCrise(telefone);
  logarAlto({ evento: 'crise', telefone });
}
