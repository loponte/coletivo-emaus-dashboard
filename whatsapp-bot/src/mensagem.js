import { getContentType, isJidGroup, isJidBroadcast, isJidNewsletter,
         jidDecode, jidNormalizedUser } from '@whiskeysockets/baileys';
import { foiOBotQueEnviou, jaProcessada, mapearLid, telefonePorLidSalvo } from './persistencia.js';
import { logar } from './log.js';

const TEXTO = {
  conversation:        m => m.conversation,
  extendedTextMessage: m => m.extendedTextMessage?.text,   // reply/link: metade das mensagens
  imageMessage:        m => m.imageMessage?.caption,
  videoMessage:        m => m.videoMessage?.caption,
};

/** Telefone só-dígitos, ou null → fail-closed. senderPn/participantPn = o telefone quando remoteJid é @lid (baileys 6.7.23). */
export function telefoneDe(key) {
  for (const jid of [key.remoteJid, key.remoteJidAlt, key.senderPn, key.participantPn]) {
    if (!jid) continue;
    const d = jidDecode(jidNormalizedUser(jid));
    if (d && (d.server === 's.whatsapp.net' || d.server === 'c.us')) return d.user.replace(/\D/g, '');
  }
  return null;
}

const IGNORAR = { tipo: 'ignorar' };

// ponytail: mapa em memória, reinício zera — handover em chat @lid só funciona depois que o
// cliente falou 1x no processo atual; persistir no sqlite se um dia doer.
const telefonePorLid = new Map();

// 075/120: quando o WA não manda senderPn (privacidade), tenta o telefone canônico já resolvido
// pro LID (mapa persistido, populado no boot via onWhatsApp da allowlist); só então cai no
// lid:<id> como identidade própria. Assim um número conhecido que chega por @lid vira o telefone.
const identidadeLid = jid => {
  const d = jidDecode(jid);
  if (!d?.user) return null;
  return telefonePorLidSalvo(d.user) ?? `lid:${d.user}`;
};

/** NÃO recebe o `type` do upsert de propósito (ver bug acima). NOSSO_NUMERO vem de sock.user.id no boot. */
export function classificar(msg, inicioMs, NOSSO_NUMERO) {
  const { key } = msg;
  if (!msg.message) return IGNORAR;                       // stub/protocolo/revogada
  if (jaProcessada(key.id)) return IGNORAR;               // re-entrega (retry/fila): não duplica turno
  const jid = key.remoteJid || '';
  if (isJidGroup(jid) || isJidBroadcast(jid) || isJidNewsletter(jid)) return IGNORAR;   // só 1:1
  const ehLid = jid.endsWith('@lid');
  // fromMe em chat @lid: senderPn é o NOSSO número — o telefone da conversa vem do mapa
  // (cliente já falou antes). Sem telefone em NENHUM ramo → identidade lid:<id> (075).
  const telefone = (key.fromMe && ehLid)
    ? (telefonePorLid.get(jid) ?? identidadeLid(jid))
    : (telefoneDe(key) ?? (ehLid ? identidadeLid(jid) : null));
  if (!telefone) { logar({ evento: 'sem_telefone', jid, id: key.id, fromMe: !!key.fromMe }); return IGNORAR; }
  if (!key.fromMe && ehLid) {
    telefonePorLid.set(jid, telefone);
    // aprende o par pra sobreviver a restart: se a msg trouxe o telefone real (senderPn) num
    // chat @lid, grava lidUser→telefone. Da próxima vez que só o @lid vier, resolve sozinho (120).
    const lidUser = jidDecode(jid)?.user;
    if (lidUser && !telefone.startsWith('lid:')) mapearLid(lidUser, telefone);
  }
  const texto = TEXTO[getContentType(msg.message)]?.(msg.message)?.trim() || null;
  const tsMs = Number(msg.messageTimestamp || 0) * 1000;

  if (key.fromMe) {
    if (foiOBotQueEnviou(key.id)) return IGNORAR;         // eco do próprio bot → sem loop infinito
    if (telefone === NOSSO_NUMERO) return IGNORAR;        // stanza sem `recipient`: não dá pra saber a conversa → fail-closed
    return { tipo: 'humano', telefone, texto, tsMs };     // O LUCAS DIGITOU NO CELULAR
  }
  if (tsMs < inicioMs - 60_000) return IGNORAR;           // fila offline: nunca responder em burst
  return { tipo: 'cliente', telefone, texto, tsMs };
}
