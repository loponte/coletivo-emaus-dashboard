// Catálogo ao vivo (082): reusa o índice do painel (loja.json) pra casar nome→id,
// sem exportar catálogo. Variações/estoque vêm ao vivo (pecaViva, em loja_viva.js).
import fs from 'node:fs';

// termos genéricos de nome de produto — NÃO são o que distingue a peça (a estampa é).
const GENERICOS = new Set([
  'camiseta','camisetas','camisa','regata','moletom','moleton','bone','sacola','kit',
  'oversized','over','street','slim','fit','slimfit','boxy','boxysized','sized','raglan',
  'plus','size','plussize','essentials','tech','modal','infantil','unissex',
  'masculina','masculino','feminina','feminino','basica','basico','gola','careca',
  'manga','curta','longa','tamanho','surpresa','the','de','da','do','com','para','pra',
]);

const _norm = s => (s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
const _tokens = s => _norm(s).split(/[^a-z0-9]+/).filter(Boolean);
// tokens que DISTINGUEM a peça: tira genéricos, tokens curtos (<3) e números puros.
const _distintivos = nome => _tokens(nome).filter(t => t.length >= 3 && !GENERICOS.has(t) && !/^\d+$/.test(t));

/** loja.json (objeto já parseado) → {index:[{id,nome,distintivos}], girar:[nome], acabando:[nome]} */
export function montarIndice(loja) {
  const index = [];
  for (const e of (loja.produtos_index || [])) {
    if (!e || !e.ativo) continue;                      // só ativos (o bot não confirma peça fora do ar)
    const distintivos = _distintivos(e.nome);
    if (distintivos.length) index.push({ id: String(e.id), nome: (e.nome || '').trim(), distintivos });
  }
  const nomes = bucket => [...new Set((loja.estoque?.[bucket] || []).map(x => (x.nome || '').trim()).filter(Boolean))];
  return { index, girar: nomes('parado'), acabando: nomes('baixo') };
}

export function carregarIndice(caminho) {
  return montarIndice(JSON.parse(fs.readFileSync(caminho, 'utf8')));
}

/** texto do cliente → [{id, nome}] das peças nomeadas. Casa quando TODOS os tokens
 *  distintivos da peça aparecem no texto. Mais específico primeiro. Vazio se nada casar. */
export function acharPecas(texto, index, max = 2) {
  const alvo = new Set(_tokens(texto));
  const casados = index
    .filter(p => p.distintivos.every(t => alvo.has(t)))
    .sort((a, b) => b.distintivos.length - a.distintivos.length);
  const vistos = new Set(), out = [];
  for (const p of casados) { if (!vistos.has(p.id)) { vistos.add(p.id); out.push({ id: p.id, nome: p.nome }); } if (out.length >= max) break; }
  return out;
}
