import { getContentType, isJidGroup, isJidBroadcast, isJidNewsletter,
         jidDecode, jidNormalizedUser } from '@whiskeysockets/baileys';
import { foiOBotQueEnviou, jaProcessada } from './persistencia.js';

const TEXTO = {
  conversation:        m => m.conversation,
  extendedTextMessage: m => m.extendedTextMessage?.text,   // reply/link: metade das mensagens
  imageMessage:        m => m.imageMessage?.caption,
  videoMessage:        m => m.videoMessage?.caption,
};

/** Telefone só-dígitos, ou null → fail-closed. remoteJidAlt = o telefone quando remoteJid é @lid. */
export function telefoneDe(key) {
  for (const jid of [key.remoteJid, key.remoteJidAlt]) {
    if (!jid) continue;
    const d = jidDecode(jidNormalizedUser(jid));
    if (d && (d.server === 's.whatsapp.net' || d.server === 'c.us')) return d.user.replace(/\D/g, '');
  }
  return null;
}

const IGNORAR = { tipo: 'ignorar' };

/** NÃO recebe o `type` do upsert de propósito (ver bug acima). NOSSO_NUMERO vem de sock.user.id no boot. */
export function classificar(msg, inicioMs, NOSSO_NUMERO) {
  const { key } = msg;
  if (!msg.message) return IGNORAR;                       // stub/protocolo/revogada
  if (jaProcessada(key.id)) return IGNORAR;               // re-entrega (retry/fila): não duplica turno
  const jid = key.remoteJid || '';
  if (isJidGroup(jid) || isJidBroadcast(jid) || isJidNewsletter(jid)) return IGNORAR;   // só 1:1
  const telefone = telefoneDe(key);
  if (!telefone) return IGNORAR;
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
