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

// categorias que o cliente pede pelo TIPO (não pela estampa). camiseta fica de fora: já é o
// grosso do acervo e cai no fluxo girar/acabando. cada chave = 1º token normalizado do nome.
const CATEG_VALIDAS = new Set(['moletom', 'moleton', 'calca', 'jaqueta', 'gorro', 'bone', 'sacola', 'regata']);
const _canonCateg = t => (t === 'moleton' ? 'moletom' : t);

/** loja.json (objeto já parseado) → {index:[{id,nome,distintivos}], girar:[nome], acabando:[nome]} */
export function montarIndice(loja) {
  const index = [];
  const categorias = {};                               // {moletom:[nome], calca:[nome]…} — só ativos, p/ oferta por tipo
  for (const e of (loja.produtos_index || [])) {
    if (!e || !e.ativo) continue;                      // só ativos (o bot não confirma peça fora do ar)
    const nome = (e.nome || '').trim();
    const distintivos = _distintivos(nome);
    if (distintivos.length) index.push({ id: String(e.id), nome, distintivos });
    const tok0 = _tokens(nome)[0];
    if (tok0 && CATEG_VALIDAS.has(tok0)) (categorias[_canonCateg(tok0)] ||= []).push(nome);
  }
  const nomes = bucket => [...new Set((loja.estoque?.[bucket] || []).map(x => (x.nome || '').trim()).filter(Boolean))];
  return { index, girar: nomes('parado'), acabando: nomes('baixo'), categorias };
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

/** texto do cliente → {categoria, nomes:[nome]} quando ele pede um TIPO (ex.: "tem moletom?")
 *  sem nomear a estampa. null se não citar categoria conhecida. Tolera plural (moletons, calças). */
export function acharCategoria(texto, categorias, max = 6) {
  const toks = new Set(_tokens(texto).map(t => _canonCateg(t.replace(/s$/, ''))));
  for (const cat of Object.keys(categorias || {}))
    if (toks.has(cat) && categorias[cat].length) return { categoria: cat, nomes: categorias[cat].slice(0, max) };
  return null;
}

/** A peça ATIVA da conversa, pra quando a mensagem atual não nomeia nada (ex.: "m", "quero essa").
 *  A última mensagem do CLIENTE que nomeia peça manda — a intenção é dele; a fala do bot só
 *  desempata quando o cliente nunca nomeou nada (ex.: escolheu de uma lista que o bot ofereceu).
 *  O histórico já vem podado (20 registros) — varrer tudo é barato. */
export function pecaAtivaDaConversa(historico, index, max = 2) {
  const users = (historico || []).filter(m => m.role === 'user');
  for (let i = users.length - 1; i >= 0; i--) {
    const achadas = acharPecas(users[i].content, index, max);
    if (achadas.length) return achadas;
  }
  const bot = (historico || []).filter(m => m.role === 'assistant').at(-1);
  return bot ? acharPecas(bot.content, index, max) : [];
}
