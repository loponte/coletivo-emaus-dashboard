import { generateMessageIDV2 } from '@whiskeysockets/baileys';
import { registrarEnvioDoBot } from './persistencia.js';

// ÚNICO lugar do bot que pode chamar o envio direto do socket — ver Step 6 do plano 071.
// Se sobrar UMA chamada solta em outro arquivo, o bot se auto-pausa por 10min toda vez que
// usar esse caminho (o eco vira "fromMe desconhecido" → handover).
export async function enviar(sock, jid, texto) {
  const id = generateMessageIDV2(sock.user?.id);
  registrarEnvioDoBot(id);                                         // ANTES do await: sem corrida
  await sock.sendMessage(jid, { text: texto }, { messageId: id }); // nosso id vence o default
  return id;
}

// Espelha enviar() (080): mesmo par id+registro ANTES do await — senão o eco vira
// "fromMe desconhecido" e o bot se auto-pausa 10min (handover).
export async function enviarImagem(sock, jid, url, caption) {
  const id = generateMessageIDV2(sock.user?.id);
  registrarEnvioDoBot(id);                                         // ANTES do await — igual enviar()
  await sock.sendMessage(jid, caption ? { image: { url }, caption } : { image: { url } }, { messageId: id });
  return id;
}
