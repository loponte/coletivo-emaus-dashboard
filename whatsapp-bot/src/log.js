import fs from 'node:fs';
import path from 'node:path';

// Log append-only: a janela de contexto é cortada por design (Step 5), então este arquivo é a
// única prova completa do que entrou e saiu. Grava tudo — inclusive o que foi bloqueado.
const DATA_DIR = path.join(import.meta.dirname, '..', 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });
const LOG_PATH = path.join(DATA_DIR, 'transcricao.jsonl');

export function logar(evento) {
  fs.appendFileSync(LOG_PATH, JSON.stringify({ ts: Date.now(), ...evento }) + '\n');
}

/** Eventos que merecem atenção do operador: crise disparada, limites estourados,
 *  dado velho. Vai TAMBÉM pro stderr porque o .jsonl é transcrição de conversa com
 *  milhares de linhas — o alerta de loja.json velho disparou 10× lá dentro e
 *  ninguém viu (137). O plist redireciona stderr pra ~/Library/Logs/…err.log. */
export function logarAlto(evento) {
  logar({ nivel: 'alto', ...evento });
  console.error(`[alto] ${JSON.stringify(evento)}`);
}
