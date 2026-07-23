// Catálogo ao vivo (082): reusa o índice do painel (loja.json) pra casar nome→id,
// sem exportar catálogo. Variações/estoque vêm ao vivo (pecaViva, em loja_viva.js).
import fs from 'node:fs';
import { logarAlto } from './log.js';

// termos genéricos de nome de produto — NÃO são o que distingue a peça (a estampa é).
const GENERICOS = new Set([
  'camiseta','camisetas','camisa','regata','moletom','moleton','bone','sacola','kit',
  'oversized','over','street','slim','fit','slimfit','boxy','boxysized','sized','raglan',
  'plus','size','plussize','essentials','tech','modal','infantil','unissex',
  'masculina','masculino','feminina','feminino','basica','basico','gola','careca',
  'manga','curta','longa','tamanho','surpresa','the','de','da','do','com','para','pra',
]);

export const _norm = s => (s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
export const _tokens = s => _norm(s).split(/[^a-z0-9]+/).filter(Boolean);
// tokens que DISTINGUEM a peça: tira genéricos, tokens curtos (<3) e números puros.
export const _distintivos = nome => _tokens(nome).filter(t => t.length >= 3 && !GENERICOS.has(t) && !/^\d+$/.test(t));

// categorias que o cliente pede pelo TIPO (não pela estampa). camiseta fica de fora: já é o
// grosso do acervo e cai no fluxo girar/acabando. cada chave = 1º token normalizado do nome.
const CATEG_VALIDAS = new Set(['moletom', 'moleton', 'calca', 'jaqueta', 'gorro', 'bone', 'sacola', 'regata']);
const _canonCateg = t => (t === 'moleton' ? 'moletom' : t);

// Peças que o bot NÃO oferece por conta própria. Decisão do operador em 22/07: a coleção BRASIL
// era situacional e saiu do discurso. Vale só pra OFERTA — se o CLIENTE perguntar pela peça, o
// bot responde normalmente, porque negar peça que existe é pior (e o prompt proíbe).
//
// Filtra por CATEGORIA, não por nome. Nome não serve: das 11 peças ativas da coleção, só 4 têm
// "brasil" escrito ("jesus king of kings", as 4 bomber hallelujah e as 2 vila nazaré não têm) —
// e foi exatamente a jesus king of kings, a #1 do ranking, que escapou e o operador viu.
// A categoria 5311409 ("Brasil") a Loja Integrada expõe de verdade no campo `categorias` do
// produto — conferido ao vivo, 5 de 5 batem com o cache. (Não confundir com o Outlet, onde a
// API NÃO expõe a categoria — ver src/outlet.js.)
const NAO_OFERTAR_CATS = (process.env.BOT_NAO_OFERTAR_CATS ?? '5311409')
  .split(',').map(t => t.trim()).filter(Boolean);
// cinto e suspensório: nome ainda conta, pra peça nova entrar na coleção antes do cache atualizar
const NAO_OFERTAR = (process.env.BOT_NAO_OFERTAR ?? 'brasil')
  .split(',').map(t => _norm(t).trim()).filter(Boolean);

// Os NOMES bloqueados saem do cache do collector (único lugar com categoria por produto).
// Por NOME, e não por id, porque os baldes de estoque do painel guardam o id da VARIAÇÃO
// (`401571584`) enquanto a categoria mora no PAI (`401571580`) — filtrar por id deixava a
// jesus king of kings passar em `acabando`. O nome do balde já é o do pai.
// Lido 1×; sem o arquivo sobra o filtro por termo — degrada, não quebra.
// env p/ repo separado; fallback = monorepo. fs.readFileSync aceita string OU URL. (145)
const CACHE_LOJA = process.env.BOT_LOJA_CACHE ||
  new URL('../../collector/data/loja_cache.json', import.meta.url);
let _bloqueados = null;
function nomesBloqueados() {
  if (_bloqueados) return _bloqueados;
  _bloqueados = new Set();
  try {
    const cat = JSON.parse(fs.readFileSync(CACHE_LOJA, 'utf8')).catalog || {};
    for (const v of Object.values(cat))
      if (v.nome && (v.cats || []).some(c => NAO_OFERTAR_CATS.includes(String(c))))
        _bloqueados.add(_norm(v.nome).trim());
  } catch (e) { _bloqueados = null; logarAlto({ evento: 'sem_loja_cache', erro: String(e) }); return new Set(); }
  return _bloqueados;
}

/** Invalida o cache de peças não-ofertáveis. Chamado pelo mesmo ciclo de 30min que
 *  recarrega o loja.json (index.js): sem isto, uma peça que entrar na coleção
 *  bloqueada depois do boot seguia sendo ofertada até alguém reiniciar o bot — que
 *  é exatamente o caso que o filtro existe pra evitar (137). */
export function esquecerBloqueados() { _bloqueados = null; }

export const ofertavel = nome => {
  const n = _norm(nome).trim();
  return !nomesBloqueados().has(n) && !NAO_OFERTAR.some(t => n.includes(t));
};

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
    if (tok0 && CATEG_VALIDAS.has(tok0) && ofertavel(nome)) (categorias[_canonCateg(tok0)] ||= []).push(nome);
  }
  const nomes = bucket => [...new Set((loja.estoque?.[bucket] || [])
    .filter(x => ofertavel(x.nome || ''))
    .map(x => (x.nome || '').trim()).filter(Boolean))];
  return { index, girar: nomes('parado'), acabando: nomes('baixo'), categorias };
}

export function carregarIndice(caminho) {
  return montarIndice(JSON.parse(fs.readFileSync(caminho, 'utf8')));
}

/** Assinatura estável de uma peça = seus distintivos ordenados. É a chave de junção
 *  sitemap↔loja.json (o produtos_index não tem slug — só nome). */
function _assinatura(nome) { return _distintivos(nome).slice().sort().join(' '); }

/** slugs vivos do site + loja.json parseado → mesmo shape de montarIndice, mas o
 *  conjunto ATIVO é o do SITE (fresco), não o do arquivo. O id/estoque vêm do
 *  loja.json quando a assinatura casa; peça nova (no site, não no arquivo) entra com
 *  id:null e slug — o id é resolvido sob demanda depois (index.js). girar/acabando/
 *  categorias são FILTRADOS para o conjunto vivo. (141) */
export function montarIndiceDoSite(slugs, loja) {
  // id/estoque por assinatura, a partir do loja.json (todos, não só ativos: uma peça
  // pode ter virado inativa no arquivo velho mas seguir viva no site).
  const idPorAssin = new Map();
  for (const e of (loja.produtos_index || [])) {
    const nome = (e.nome || '').trim();
    const a = _assinatura(nome);
    if (a && !idPorAssin.has(a)) idPorAssin.set(a, { id: String(e.id), nome });
  }
  const vivos = new Set();                                   // assinaturas vivas (do site)
  const index = [];
  const categorias = {};
  for (const slug of slugs) {
    const nome = String(slug).replace(/-/g, ' ').trim();     // slug → nome legível
    const distintivos = _distintivos(nome);
    if (!distintivos.length) continue;
    const a = distintivos.slice().sort().join(' ');
    vivos.add(a);
    const casado = idPorAssin.get(a);
    // nome do loja.json (com acento/caixa certos) quando casou; senão o do slug
    index.push({ id: casado ? casado.id : null, nome: casado ? casado.nome : nome, slug, distintivos });
    const tok0 = _tokens(casado ? casado.nome : nome)[0];
    if (tok0 && CATEG_VALIDAS.has(tok0) && ofertavel(casado ? casado.nome : nome))
      (categorias[_canonCateg(tok0)] ||= []).push(casado ? casado.nome : nome);
  }
  // girar/acabando: nomes dos baldes de estoque do loja.json, mas SÓ os que seguem vivos
  const nomes = bucket => [...new Set((loja.estoque?.[bucket] || [])
    .filter(x => ofertavel(x.nome || '') && vivos.has(_assinatura(x.nome || '')))
    .map(x => (x.nome || '').trim()).filter(Boolean))];
  return { index, girar: nomes('parado'), acabando: nomes('baixo'), categorias };
}

/** texto do cliente → [{id, nome}] das peças nomeadas. Casa quando TODOS os tokens
 *  distintivos da peça aparecem no texto. Mais específico primeiro. Vazio se nada casar. */
export function acharPecas(texto, index, max = 2) {
  const alvo = new Set(_tokens(texto));
  const casados = index
    .filter(p => p.distintivos.every(t => alvo.has(t)))
    .sort((a, b) => b.distintivos.length - a.distintivos.length);
  const vistos = new Set(), out = [];
  for (const p of casados) { if (!vistos.has(p.id)) { vistos.add(p.id); out.push({ id: p.id, nome: p.nome, slug: p.slug }); } if (out.length >= max) break; }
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

/** O cliente respondeu com o APELIDO do que o bot acabou de oferecer ("jesus king" para a
 *  "jesus king of kings")? `acharPecas` sozinha erra isso, e erra feio: ela exige que os
 *  distintivos da PEÇA caibam na fala do CLIENTE, então o apelido casa com o produto de nome
 *  mais CURTO. Ao vivo em 21/07/2026: o bot ofereceu a "jesus king of kings" (distintivos
 *  jesus+king+kings), o cliente respondeu "jesus king" e levou a "jesus is king" (jesus+king),
 *  outro produto que ele nunca viu. Ficou provável quando o bot passou a oferecer peça por nome.
 *
 *  Aqui o pool é só o que o BOT REALMENTE NOMEOU na última fala — reconhecido por o nome da
 *  peça (sem os genéricos da FRENTE) aparecer como frase CONTÍGUA no texto dele. É o que separa
 *  "jesus king of kings" (frase presente) de "jesus is king" (ausente), coisa que casar por
 *  conjunto de tokens não faz. Só resolve quando sobra UMA candidata; ambiguidade real continua
 *  seguindo o caminho de sempre (o bot pergunta qual). */
export function pecaDaUltimaOferta(textoCliente, textoBot, index) {
  const tokBot = _tokens(textoBot);
  if (!tokBot.length) return [];
  const contigua = (agulha) => {
    if (!agulha.length) return false;
    for (let i = 0; i + agulha.length <= tokBot.length; i++)
      if (agulha.every((t, j) => tokBot[i + j] === t)) return true;
    return false;
  };
  // Quanto do nome o bot falou, no MÁXIMO: tenta o nome inteiro e vai tirando token da frente.
  // Isso é o que desempata "street tetelestai" (2 tokens, uma peça só) de "tetelestai" (1 token,
  // quatro peças) — o qualificador que o bot falou identifica a peça, então vale ponto.
  const quantoFalou = nome => {
    const t = _tokens(nome);
    for (let i = 0; i < t.length; i++) if (contigua(t.slice(i))) return t.length - i;
    return 0;
  };
  const ofertadas = index.map(p => ({ p, n: quantoFalou(p.nome) })).filter(x => x.n > 0);
  if (!ofertadas.length) return [];
  // Só os tokens que identificam alguma peça DESTA OFERTA — é dentro dela que se desambigua.
  // Contra o catálogo INTEIRO isto quebrava: "que" é distintivo da "deus QUE abre o mar", então
  // "beleza, o king que me disse, tem gg?" virava pedidos=[king,que], nenhuma peça tinha as
  // duas, e o cliente levou fallback (ao vivo 21/07). Palavra funcional do português colide com
  // nome de estampa — o escopo da oferta é o que separa uma coisa da outra.
  const daOferta = new Set(ofertadas.flatMap(x => x.p.distintivos));
  const pedidos = [...new Set(_tokens(textoCliente))].filter(t => daOferta.has(t));
  if (!pedidos.length) return [];
  // desempata DEPOIS de filtrar pelo que o cliente pediu: o máximo tem que ser entre as
  // candidatas dele, não global — senão uma peça de nome longo na mesma oferta ("jesus king of
  // kings", 4 tokens) apagaria a de nome curto ("brasil", 1) que o cliente pode estar pedindo.
  const casadas = ofertadas.filter(x => pedidos.every(t => x.p.distintivos.includes(t)));
  if (!casadas.length) return [];
  const melhor = Math.max(...casadas.map(x => x.n));
  const finalistas = casadas.filter(x => x.n === melhor);
  return finalistas.length === 1 ? [{ id: finalistas[0].p.id, nome: finalistas[0].p.nome, slug: finalistas[0].p.slug }] : [];
}

/** O cliente volta numa peça que o bot ofereceu ANTES da última fala — "o king que me disse",
 *  dois turnos depois da lista do outlet. Olhar só a última fala do bot não acha, e aí o bot
 *  fica sem os dados ao vivo dela e o LLM vai catar link/estoque no histórico: ao vivo em
 *  21/07/2026 isso virou "no gg a jesus is king tá com estoque" com link velho, que a guarda
 *  barrou como url_inventada — o cliente levou o fallback genérico e o turno foi perdido.
 *  Varre da fala MAIS NOVA pra mais velha e para na primeira que resolve sem ambiguidade:
 *  a oferta recente ganha da antiga, que é como as pessoas de fato se referem ao que viram. */
export function pecaDaOfertaRecente(textoCliente, historico, index) {
  const bots = (historico || []).filter(m => m.role === 'assistant');
  for (let i = bots.length - 1; i >= 0; i--) {
    const r = pecaDaUltimaOferta(textoCliente, bots[i].content, index);
    if (r.length) return r;
  }
  return [];
}

/** A peça ATIVA da conversa, pra quando a mensagem atual não nomeia nada (ex.: "m", "quero essa").
 *  A última mensagem do CLIENTE que nomeia peça manda — a intenção é dele; a fala do bot só
 *  desempata quando o cliente nunca nomeou nada (ex.: escolheu de uma lista que o bot ofereceu).
 *  O histórico já vem podado (20 registros) — varrer tudo é barato. */
export function pecaAtivaDaConversa(historico, index, max = 2) {
  const h = historico || [];
  for (let i = h.length - 1; i >= 0; i--) {
    if (h[i].role !== 'user') continue;
    // cada fala do cliente é lida à luz das ofertas que existiam ATÉ ALI — e varrendo todas,
    // não só a fala anterior. Com só a anterior, "o king que me disse" não alcançava a lista do
    // outlet, a âncora caía na tetelestai, e o LLM ia buscar a king no histórico: link velho →
    // guarda bloqueia → cliente recebe fallback → cobra → bloqueia de novo. Laço observado 2×
    // ao vivo em 21/07, com o cliente perguntando "confirmou?".
    const daOferta = pecaDaOfertaRecente(h[i].content, h.slice(0, i), index);
    if (daOferta.length) return daOferta;
    const achadas = acharPecas(h[i].content, index, max);
    if (achadas.length) return achadas;
  }
  const bot = h.filter(m => m.role === 'assistant').at(-1);
  return bot ? acharPecas(bot.content, index, max) : [];
}
