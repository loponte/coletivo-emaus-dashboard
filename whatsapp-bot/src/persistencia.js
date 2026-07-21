import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import fs from 'node:fs';

// Caminho ABSOLUTO via import.meta.dirname — path relativo faria o banco nascer em
// Dashboard/data/ se o processo for iniciado da raiz do repo, fora do que o Step 11 ignora.
const DB_DIR = path.join(import.meta.dirname, '..', 'data');
fs.mkdirSync(DB_DIR, { recursive: true });
const db = new DatabaseSync(path.join(DB_DIR, 'conversas.sqlite'));

db.exec(`
CREATE TABLE IF NOT EXISTS conversas (
  telefone         TEXT PRIMARY KEY,
  historico        TEXT    NOT NULL DEFAULT '[]',  -- JSON [{role, content, ts}]
  modo_humano      INTEGER NOT NULL DEFAULT 0,     -- trava de CRISE (permanente, só o operador solta)
  ultimo_humano_ts INTEGER NOT NULL DEFAULT 0,     -- HANDOVER: ms epoch da última fala do Lucas
  -- ponytail: coluna extra além do SQL literal do Step 5, necessária para o guard "1 nudge por
  -- conversa" (Step 8) sobreviver a restart. Sem persistir isso, um restart no meio de uma
  -- conversa quieta manda um segundo nudge.
  nudge_enviado    INTEGER NOT NULL DEFAULT 0,
  updated_at       TEXT    NOT NULL
);
CREATE TABLE IF NOT EXISTS optout      (telefone TEXT PRIMARY KEY);
CREATE TABLE IF NOT EXISTS msgs_bot    (id TEXT PRIMARY KEY, ts INTEGER NOT NULL);  -- ids que o BOT enviou
CREATE TABLE IF NOT EXISTS msgs_vistas (id TEXT PRIMARY KEY, ts INTEGER NOT NULL);  -- dedupe de re-entrega
CREATE TABLE IF NOT EXISTS lid_telefone (lid TEXT PRIMARY KEY, telefone TEXT NOT NULL);  -- 120
`);

const MAX_HIST_REGISTROS = 20;
export const MAX_HIST_CHARS = 4000;

function podarHistorico(hist) {
  // corte por 20 registros E por MAX_HIST_CHARS — o que bater primeiro.
  let h = hist.slice(-MAX_HIST_REGISTROS);
  let total = h.reduce((s, m) => s + (m.content?.length || 0), 0);
  while (total > MAX_HIST_CHARS && h.length > 1) {
    total -= h[0].content?.length || 0;
    h = h.slice(1);
  }
  return h;
}

function linha(tel) {
  return db.prepare('SELECT * FROM conversas WHERE telefone = ?').get(tel) ?? null;
}

const qUpsertHistorico = db.prepare(`
  INSERT INTO conversas (telefone, historico, updated_at) VALUES (?1, ?2, datetime('now'))
  ON CONFLICT(telefone) DO UPDATE SET historico = ?2, updated_at = datetime('now')
`);

export function carregarHistorico(tel) {
  const row = linha(tel);
  if (!row) return [];
  try { return JSON.parse(row.historico) ?? []; } catch { return []; }
}

export function salvarTurno(tel, role, content) {
  const hist = podarHistorico([...carregarHistorico(tel), { role, content, ts: Date.now() }]);
  qUpsertHistorico.run(tel, JSON.stringify(hist));
}

// --- envio do bot / dedupe de entrega (Step 6/7) ---
const qRegBot = db.prepare('INSERT OR IGNORE INTO msgs_bot (id, ts) VALUES (?, ?)');
const qEhBot  = db.prepare('SELECT 1 FROM msgs_bot WHERE id = ?');
const qVista  = db.prepare('INSERT OR IGNORE INTO msgs_vistas (id, ts) VALUES (?, ?)');

export const registrarEnvioDoBot = id => qRegBot.run(id, Date.now());
export const foiOBotQueEnviou    = id => !!id && !!qEhBot.get(id);
/** dedupe de ENTREGA: o WhatsApp re-entrega (retry, fila offline). Sem isso a fala do Lucas vira 2 turnos. */
export const jaProcessada = id => !!id && qVista.run(id, Date.now()).changes === 0;

// --- mapa LID→telefone (120): descobre o telefone canônico de uma identidade @lid.
// A chave é o `user` do jid @lid (só dígitos, sem o sufixo). O valor é o telefone real.
const qMapLid = db.prepare(`
  INSERT INTO lid_telefone (lid, telefone) VALUES (?1, ?2)
  ON CONFLICT(lid) DO UPDATE SET telefone = ?2
`);
const qLid = db.prepare('SELECT telefone FROM lid_telefone WHERE lid = ?');
/** grava/atualiza o par. `lidUser` = dígitos do @lid; `telefone` = telefone real (só dígitos). */
export const mapearLid = (lidUser, telefone) => { if (lidUser && telefone) qMapLid.run(lidUser, telefone); };
/** telefone canônico de um lidUser, ou null se nunca foi resolvido. */
export const telefonePorLidSalvo = lidUser => (lidUser && qLid.get(lidUser)?.telefone) || null;

// --- handover (Step 8) ---
const qHumano = db.prepare(`
  INSERT INTO conversas (telefone, ultimo_humano_ts, updated_at) VALUES (?2, ?1, datetime('now'))
  ON CONFLICT(telefone) DO UPDATE SET
    ultimo_humano_ts = MAX(ultimo_humano_ts, ?1),
    updated_at = datetime('now')
`);
// max(): entrega fora de ordem não retrocede a janela do handover
export const marcarHumano = (tel, tsMs) => qHumano.run(tsMs, tel);
export const ultimoHumanoTs = tel => linha(tel)?.ultimo_humano_ts ?? 0;

/** Telefones que têm alguma marca de handover (ultimo_humano_ts > 0). O filtro pela janela
 * de PAUSA_MS é responsabilidade do handover.js — persistencia não conhece esse número. */
export function listarComHandover() {
  return db.prepare('SELECT telefone, ultimo_humano_ts FROM conversas WHERE ultimo_humano_ts > 0').all();
}

// --- crise (Step 9a) — trava permanente, só o operador solta na mão ---
const qCrise = db.prepare(`
  INSERT INTO conversas (telefone, modo_humano, updated_at) VALUES (?, 1, datetime('now'))
  ON CONFLICT(telefone) DO UPDATE SET modo_humano = 1, updated_at = datetime('now')
`);
export const marcarCrise = tel => qCrise.run(tel);
export const travadoPorCrise = tel => !!linha(tel)?.modo_humano;
/** Utilidade de operador (fora do fluxo automático — "só o operador solta"). Não é chamada por
 * nenhum comando de chat. */
export const soltarCrise = tel =>
  db.prepare(`UPDATE conversas SET modo_humano = 0, updated_at = datetime('now') WHERE telefone = ?`).run(tel);

// --- nudge de conversa (Step 8, exceção 2026-07-15) ---
export const nudgeJaEnviado = tel => !!linha(tel)?.nudge_enviado;
export const marcarNudgeEnviado = tel =>
  db.prepare(`
    INSERT INTO conversas (telefone, nudge_enviado, updated_at) VALUES (?, 1, datetime('now'))
    ON CONFLICT(telefone) DO UPDATE SET nudge_enviado = 1, updated_at = datetime('now')
  `).run(tel);

// --- LGPD: opt-out (Step 9d) ---
export function apagar(tel) {
  db.prepare('DELETE FROM conversas WHERE telefone = ?').run(tel);
  db.prepare('INSERT OR IGNORE INTO optout (telefone) VALUES (?)').run(tel);
}
export const estaOptOut = tel => !!db.prepare('SELECT 1 FROM optout WHERE telefone = ?').get(tel);

/** Desfaz o opt-out (o cliente pediu pra voltar). O histórico apagado NÃO volta — só o
 * atendimento. Sem isto, "parar" era irreversível e só saía editando o SQLite na mão. (127) */
export const reativar = tel => db.prepare('DELETE FROM optout WHERE telefone = ?').run(tel);

// --- manutenção no boot: poda de msgs_bot/msgs_vistas (>2 dias) + retenção 90 dias ---
export function manutencaoBoot() {
  const doisDiasAtras = Date.now() - 2 * 24 * 60 * 60 * 1000;
  db.prepare('DELETE FROM msgs_bot WHERE ts < ?').run(doisDiasAtras);
  db.prepare('DELETE FROM msgs_vistas WHERE ts < ?').run(doisDiasAtras);
  db.prepare(`DELETE FROM conversas WHERE updated_at < date('now', '-90 days')`).run();
}
