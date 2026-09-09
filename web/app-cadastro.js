/* app-cadastro.js — formulário de cliente e venda física (Planos 250 e 265). */
'use strict';
const MODO = new URLSearchParams(location.search).get('modo') === 'completo';
let CHAVE = crypto.randomUUID(), REF = { vendedores: [], formas: [], situacoes: [] };
const PROD_LISTA = {}, PROD_SEL = {}, buscaTimer = {};
const hoje = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`; };
const F = {
  chave: CHAVE, modo: MODO ? 'completo' : 'simples',
  cliente: { nome:'', whatsapp:'', cpf:'', email:'', nascimento:'', tipo:'F', endereco:{ cep:'',uf:'',cidade:'',bairro:'',logradouro:'',numero:'',complemento:'' } },
  venda: { vendedor_id:'', data:hoje(), situacao_id:'', forma_id:'', local:'fisica', itens:[], descontoC:0, outrasC:0,
    parcelas:[{vencimento:hoje(),valorC:0}], observacoes:'' },
};

const opt = (rows, key) => rows.map((r) => `<option value="${r.id}">${esc(r[key])}</option>`).join('');
const lab = (id, texto, html, erro=true) => `<div><label for="${id}" class="block text-xs font-medium text-slate-400 mb-1.5">${texto}</label>${html}${erro?`<p id="err-${id}" class="mt-1 text-xs text-brand-red" role="alert"></p>`:''}</div>`;
const inp = (id, value, attrs='') => `<input id="${id}" class="inp min-h-11 focus:ring-2 focus:ring-brand-blue/20" value="${esc(value)}" ${attrs}>`;

function itemHtml(it, i) {
  return `<div class="item card relative rounded-2xl p-4 pr-12 grid grid-cols-2 sm:grid-cols-12 gap-3 items-end" data-i="${i}">
    <div class="prod-wrap relative col-span-2 sm:col-span-5">${lab(`item-prod-${i}`,'Produto',inp(`item-prod-${i}`,it.produto||'',`data-item="produto" data-i="${i}" autocomplete="off" role="combobox" aria-autocomplete="list" aria-controls="prod-dd-${i}" aria-expanded="false"`),false)}<div class="prod-dd hidden absolute top-full left-0 mt-1 z-40 w-full sm:w-[36rem] max-w-[92vw] max-h-[min(60vh,420px)] overflow-y-auto rounded-xl border border-line bg-white text-slate-700 shadow-lg" role="listbox" id="prod-dd-${i}"></div></div>
    <div class="col-span-2 sm:col-span-2">${lab(`item-codigo-${i}`,'Código',inp(`item-codigo-${i}`,it.codigo,`data-item="codigo" data-i="${i}" maxlength="60"`))}</div>
    <div>${lab(`item-qtd-${i}`,'Qtd',inp(`item-qtd-${i}`,it.qtd,`data-item="qtd" data-i="${i}" type="number" inputmode="decimal" min="0.001" max="999" step="0.001"`))}</div>
    <div class="sm:col-span-2">${lab(`item-valor-${i}`,'Preço un.',inp(`item-valor-${i}`,(it.valorC/100).toFixed(2),`data-item="valor" data-i="${i}" inputmode="decimal"`))}</div>
    <div>${lab(`item-desc-${i}`,'Desc. %',inp(`item-desc-${i}`,it.desc,`data-item="desc" data-i="${i}" type="number" inputmode="decimal" min="0" max="100" step="0.01"`))}</div>
    <div class="col-span-1 sm:col-span-1"><span class="block text-xs text-slate-400 mb-1.5">Total</span><strong id="item-total-${i}" class="min-h-11 flex items-center text-sm text-slate-700">${CadVenda.fmtBRL(CadVenda.totalItem(it))}</strong></div>
    <button type="button" data-del="${i}" class="absolute right-2 top-2 min-h-11 min-w-11 rounded-xl text-brand-red hover:bg-brand-red/10 focus:outline-none focus:ring-2 focus:ring-brand-red/30" aria-label="Remover item"><i data-lucide="trash-2" class="w-4 h-4 mx-auto"></i></button>
  </div>`;
}

function parcelasHtml() {
  return F.venda.parcelas.map((p,i)=>`<div class="grid grid-cols-2 gap-3 items-end">
    ${lab(`par-venc-${i}`,i===0?'Vencimento':'',inp(`par-venc-${i}`,p.vencimento,`type="date" data-par="vencimento" data-i="${i}"`),false)}
    ${lab(`par-valor-${i}`,i===0?'Valor':'',inp(`par-valor-${i}`,(p.valorC/100).toFixed(2),`inputmode="decimal" data-par="valor" data-i="${i}"`),false)}
  </div>`).join('');
}

function completoHtml() {
  if (!MODO) return '';
  const e=F.cliente.endereco;
  return `<div class="grid sm:grid-cols-2 lg:grid-cols-4 gap-4 pt-4 border-t border-line">
    ${lab('cliente-cpf','CPF',inp('cliente-cpf',F.cliente.cpf,'inputmode="numeric" autocomplete="off"'))}
    ${lab('cliente-email','E-mail',inp('cliente-email',F.cliente.email,'type="email" autocomplete="email"'))}
    ${lab('cliente-nascimento','Nascimento',inp('cliente-nascimento',F.cliente.nascimento,'type="date"'))}
    ${lab('cliente-tipo','Tipo',`<select id="cliente-tipo" class="inp min-h-11"><option value="F" ${F.cliente.tipo==='F'?'selected':''}>Pessoa física</option><option value="J" ${F.cliente.tipo==='J'?'selected':''}>Pessoa jurídica</option></select>`)}
    ${lab('end-cep','CEP',inp('end-cep',e.cep,'inputmode="numeric" autocomplete="postal-code"'),true)}
    ${lab('end-uf','UF',inp('end-uf',e.uf,'maxlength="2" autocomplete="address-level1"'),false)}
    ${lab('end-cidade','Cidade',inp('end-cidade',e.cidade,'autocomplete="address-level2"'),false)}
    ${lab('end-bairro','Bairro',inp('end-bairro',e.bairro,'autocomplete="address-level3"'),false)}
    <div class="sm:col-span-2">${lab('end-logradouro','Logradouro',inp('end-logradouro',e.logradouro,'autocomplete="street-address"'),false)}</div>
    ${lab('end-numero','Número',inp('end-numero',e.numero,'autocomplete="off"'),false)}
    ${lab('end-complemento','Complemento',inp('end-complemento',e.complemento,'autocomplete="off"'),false)}
  </div>`;
}

function renderForm() {
  const t=CadVenda.calcTotais(F.venda.itens,F.venda.descontoC,F.venda.outrasC);
  $('content').innerHTML = `<form id="cad-form" class="space-y-6" novalidate>
    <section class="lg-strong rounded-2xl p-5 sm:p-6 space-y-5">
      <div class="flex flex-wrap items-center justify-between gap-3"><div><h2 class="font-display text-lg font-bold text-white">Cliente</h2><p class="text-sm text-slate-400">Nome e WhatsApp bastam para começar.</p></div>
      <a class="text-sm font-medium text-brand-blue min-h-11 inline-flex items-center" href="cadastro.php${MODO?'':'?modo=completo'}">${MODO?'← Cadastro simples':'Cadastro completo'}</a></div>
      <div class="grid sm:grid-cols-2 gap-4">
        ${lab('cliente-nome','Nome *',inp('cliente-nome',F.cliente.nome,'required maxlength="120" autocomplete="name"'))}
        ${lab('cliente-whatsapp','WhatsApp *',inp('cliente-whatsapp',F.cliente.whatsapp,'required type="tel" inputmode="tel" autocomplete="tel"'))}
      </div>${completoHtml()}
    </section>

    <section class="lg-strong rounded-2xl p-5 sm:p-6 space-y-5">
      <div><h2 class="font-display text-lg font-bold text-white">Venda <span class="text-sm font-normal text-slate-400">(opcional)</span></h2><p class="text-sm text-slate-400">Sem itens, somente o cliente será cadastrado.</p></div>
      <div class="grid sm:grid-cols-3 gap-4">
        ${lab('venda-vendedor','Vendedor',`<select id="venda-vendedor" class="inp min-h-11"><option value="">Escolha</option>${opt(REF.vendedores,'nome')}</select>`)}
        ${lab('venda-data','Data',inp('venda-data',F.venda.data,'type="date"'))}
        ${lab('venda-situacao','Situação',`<select id="venda-situacao" class="inp min-h-11">${opt(REF.situacoes,'nome')}</select>`)}
      </div>
      <div class="space-y-3"><div class="flex flex-wrap items-center justify-between gap-2"><h3 class="font-semibold text-slate-700">Itens</h3><span class="text-xs text-slate-400"><span id="prod-fonte">produtos do Bling</span> · <button type="button" id="prod-sync" class="text-brand-blue hover:underline">atualizar</button></span></div>
        <div id="itens" class="space-y-3">${F.venda.itens.map(itemHtml).join('')}</div>
        <p id="err-venda-itens" class="text-xs text-brand-red" role="alert"></p>
        <button type="button" id="add-item" class="min-h-11 inline-flex items-center gap-2 rounded-xl glass px-4 text-sm font-medium text-brand-blue focus:outline-none focus:ring-2 focus:ring-brand-blue/30"><i data-lucide="plus" class="w-4 h-4"></i>Adicionar item</button>
      </div>
      <div class="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3 items-end rounded-2xl bg-ink-800/40 p-4 text-sm">
        <div><span class="block text-xs font-medium text-slate-400 mb-1.5">Nº itens</span><strong id="tot-n" class="min-h-11 flex items-center">${t.nItens}</strong></div>
        <div><span class="block text-xs font-medium text-slate-400 mb-1.5">Soma qtd.</span><strong id="tot-q" class="min-h-11 flex items-center">${t.somaQtd}</strong></div>
        <div><span class="block text-xs font-medium text-slate-400 mb-1.5">Desc. itens</span><strong id="tot-di" class="min-h-11 flex items-center">${CadVenda.fmtBRL(t.descItensC)}</strong></div>
        <div><span class="block text-xs font-medium text-slate-400 mb-1.5">Total itens</span><strong id="tot-i" class="min-h-11 flex items-center">${CadVenda.fmtBRL(t.totalItensC)}</strong></div>
        ${lab('venda-desconto','Desc. venda',inp('venda-desconto',(F.venda.descontoC/100).toFixed(2),'inputmode="decimal"'),false)}
        ${lab('venda-outras','Outras despesas',inp('venda-outras',(F.venda.outrasC/100).toFixed(2),'inputmode="decimal"'),false)}
        <div><span class="block text-xs font-medium text-slate-400 mb-1.5">TOTAL</span><strong id="tot-total" class="min-h-11 flex items-center text-xl font-display">${CadVenda.fmtBRL(t.totalC)}</strong></div>
      </div>
      <div class="space-y-4 border-t border-line pt-5"><h3 class="font-semibold text-slate-700">Pagamento</h3>
        <div class="grid lg:grid-cols-2 gap-5 items-start"><div class="space-y-4">
          ${lab('venda-local','Onde a venda foi fechada',`<select id="venda-local" class="inp min-h-11"><option value="fisica" ${F.venda.local==='fisica'?'selected':''}>Loja física (balcão)</option><option value="link" ${F.venda.local==='link'?'selected':''}>Link de pagamento</option></select>`,false)}
          ${lab('venda-forma','Forma',`<select id="venda-forma" class="inp min-h-11">${opt(CadVenda.formasDoCanal(REF.formas,F.venda.local),'descricao')}</select>`)}
          <div class="grid grid-cols-2 gap-3">${lab('n-parcelas','Parcelas',inp('n-parcelas',F.venda.parcelas.length,'type="number" min="1" max="12" inputmode="numeric"'),false)}
          <button type="button" id="gerar-parcelas" class="min-h-11 self-end rounded-xl glass px-4 text-sm font-medium text-brand-blue">Gerar parcelas</button></div>
          <p id="err-venda-parcelas" class="text-xs text-brand-red" role="alert"></p>
        </div><div id="parcelas" class="space-y-3">${parcelasHtml()}</div></div>
      </div>
      ${lab('venda-observacoes','Observações',`<textarea id="venda-observacoes" class="inp min-h-24" maxlength="1000">${esc(F.venda.observacoes)}</textarea>`,false)}
    </section>
    <div class="sticky bottom-0 z-20 lg-strong rounded-2xl p-3 flex items-center gap-3">
      <button type="button" id="limpar" class="min-h-11 rounded-xl glass px-4 text-sm">Limpar</button>
      <p id="save-error" class="ml-auto text-sm text-brand-red" role="alert"></p>
      <button type="submit" id="salvar" class="min-h-11 rounded-xl bg-brand-blue px-5 text-sm font-semibold text-white inline-flex items-center gap-2 disabled:opacity-50"><i data-lucide="check" class="w-4 h-4"></i>Salvar</button>
    </div></form><section id="ultimos" class="lg-strong rounded-2xl p-5 sm:p-6"><p class="text-sm text-slate-400">Carregando últimos cadastros…</p></section>`;
  $('venda-vendedor').value=String(F.venda.vendedor_id||''); $('venda-situacao').value=String(F.venda.situacao_id||''); $('venda-local').value=F.venda.local; $('venda-forma').value=String(F.venda.forma_id||'');
  bindForm(); atualizarFonte(REF.sync); recalcular(); loadLista(); lucide.createIcons();
}

function syncBase() {
  F.cliente.nome=$('cliente-nome').value.trim(); F.cliente.whatsapp=$('cliente-whatsapp').value;
  if(MODO){ F.cliente.cpf=$('cliente-cpf').value; F.cliente.email=$('cliente-email').value; F.cliente.nascimento=$('cliente-nascimento').value; F.cliente.tipo=$('cliente-tipo').value;
    [['cep','cep'],['uf','uf'],['cidade','cidade'],['bairro','bairro'],['logradouro','logradouro'],['numero','numero'],['complemento','complemento']].forEach(([id,k])=>F.cliente.endereco[k]=$(`end-${id}`).value); }
  F.venda.vendedor_id=$('venda-vendedor').value; F.venda.data=$('venda-data').value; F.venda.situacao_id=$('venda-situacao').value;
  F.venda.local=$('venda-local').value; F.venda.forma_id=$('venda-forma').value; F.venda.descontoC=CadVenda.centavos($('venda-desconto').value); F.venda.outrasC=CadVenda.centavos($('venda-outras').value); F.venda.observacoes=$('venda-observacoes').value;
}

function bindForm() {
  $('cad-form').addEventListener('submit', salvar); $('limpar').onclick=()=>location.reload();
  $('add-item').onclick=()=>{ syncBase(); F.venda.itens.push({produto:'',codigo:'',descricao:'',qtd:1,valorC:0,desc:0}); renderForm(); };
  document.querySelectorAll('[data-del]').forEach(b=>b.onclick=()=>{syncBase();F.venda.itens.splice(Number(b.dataset.del),1);renderForm();});
  document.querySelectorAll('[data-item]').forEach(x=>x.addEventListener('input', itemChange));
  ['venda-desconto','venda-outras'].forEach(id=>$(id).addEventListener('input',()=>{syncBase();recalcular();}));
  /* Plano 272 — trocar o local troca o conjunto de formas; a forma anterior pode não
     existir mais no novo local, então cai na primeira dele em vez de ficar em branco. */
  $('venda-local').addEventListener('change',()=>{ syncBase();
    const lista=CadVenda.formasDoCanal(REF.formas,F.venda.local);
    if(!lista.some(f=>String(f.id)===String(F.venda.forma_id))) F.venda.forma_id=lista[0]?.id||'';
    renderForm(); });
  document.querySelectorAll('[data-par]').forEach(x=>x.addEventListener('input',parChange));
  $('gerar-parcelas').onclick=()=>{syncBase();const t=CadVenda.calcTotais(F.venda.itens,F.venda.descontoC,F.venda.outrasC);F.venda.parcelas=CadVenda.gerarParcelas(t.totalC,$('n-parcelas').value,F.venda.data);renderForm();};
  $('prod-sync').onclick=sincronizarProdutos;
  document.querySelectorAll('[data-item="produto"]').forEach(x=>{
    x.addEventListener('keydown',produtoTecla);
    x.addEventListener('blur',()=>setTimeout(()=>fecharProdutos(Number(x.dataset.i)),150));
  });
  if(MODO)bindCep();
}

function itemChange(e) {
  const i=Number(e.target.dataset.i), k=e.target.dataset.item, it=F.venda.itens[i];
  if(k==='qtd')it.qtd=Number(e.target.value); else if(k==='valor')it.valorC=CadVenda.centavos(e.target.value); else if(k==='desc')it.desc=Number(e.target.value); else if(k==='codigo')it.codigo=e.target.value;
  else { it.produto=e.target.value; it.descricao=e.target.value.trim(); pesquisarProduto(i,e.target.value); }
  recalcular();
}
function parChange(e){const p=F.venda.parcelas[Number(e.target.dataset.i)];if(e.target.dataset.par==='valor')p.valorC=CadVenda.centavos(e.target.value);else p.vencimento=e.target.value;recalcular();}
function recalcular(){const t=CadVenda.calcTotais(F.venda.itens,F.venda.descontoC,F.venda.outrasC); if(!$('tot-total'))return;
  $('tot-n').textContent=t.nItens;$('tot-q').textContent=t.somaQtd;$('tot-di').textContent=CadVenda.fmtBRL(t.descItensC);$('tot-i').textContent=CadVenda.fmtBRL(t.totalItensC);$('tot-total').textContent=CadVenda.fmtBRL(t.totalC);
  F.venda.itens.forEach((it,i)=>{const x=$(`item-total-${i}`);if(x)x.textContent=CadVenda.fmtBRL(CadVenda.totalItem(it));});
  // Parcela única (o caso comum do balcão) acompanha o total sozinha — sem exigir "Gerar parcelas".
  if(F.venda.parcelas.length===1){F.venda.parcelas[0].valorC=t.totalC;const pv=$('par-valor-0');if(pv&&document.activeElement!==pv)pv.value=(t.totalC/100).toFixed(2);}
  const soma=F.venda.parcelas.reduce((a,p)=>a+p.valorC,0);$('err-venda-parcelas').textContent=F.venda.itens.length&&soma!==t.totalC?`Parcelas: ${CadVenda.fmtBRL(soma)} · total: ${CadVenda.fmtBRL(t.totalC)}`:'';}

/* Plano 265 — o Bling grava a variação como "NOME Tamanho:G"; o tamanho é o que decide a
   escolha, então vira um selo à direita em vez de sumir no truncate do nome. */
const tamanhoDe=(nome)=>{const m=/tamanho\s*:?\s*([^\s]+)\s*$/i.exec(String(nome||''));return m?m[1].toUpperCase():'';};
const nomeBase=(nome)=>String(nome||'').replace(/\s*tamanho\s*:?\s*[^\s]+\s*$/i,'').trim();
/* Plano 265 — dropdown controlado, com navegação por teclado e escolha explícita. */
function fecharProdutos(i){const dd=$(`prod-dd-${i}`),inp=$(`item-prod-${i}`);if(dd)dd.classList.add('hidden');if(inp)inp.setAttribute('aria-expanded','false');PROD_SEL[i]=-1;}
function abrirProdutos(i){document.querySelectorAll('.prod-dd').forEach(x=>{if(x.id!==`prod-dd-${i}`)x.classList.add('hidden');});document.querySelectorAll('[data-item="produto"]').forEach(x=>x.setAttribute('aria-expanded',String(Number(x.dataset.i)===i)));const dd=$(`prod-dd-${i}`);if(dd)dd.classList.remove('hidden');}
function renderProdutos(i,fonte){const dd=$(`prod-dd-${i}`);if(!dd)return;const rows=PROD_LISTA[i]||[];PROD_SEL[i]=-1;
  if(!rows.length){dd.innerHTML='<p class="p-3 text-sm text-slate-500">Nenhum produto com esses termos</p>';abrirProdutos(i);return;}
  dd.innerHTML=rows.map((p,n)=>`<button type="button" class="prod-opt block w-full border-b border-slate-100 px-3 py-2 text-left" role="option" aria-selected="false" data-prod-opt="${n}"><span class="flex min-w-0 items-center gap-2"><strong class="min-w-0 flex-1 leading-snug break-words">${esc(nomeBase(p.nome))}</strong>${tamanhoDe(p.nome)?`<span class="shrink-0 rounded-md bg-brand-blue/10 px-1.5 py-0.5 text-[11px] font-semibold text-brand-blue">${esc(tamanhoDe(p.nome))}</span>`:''}<span class="shrink-0 text-xs text-slate-500">${esc(p.sku)}</span></span><span class="mt-1 block text-xs ${p.estoque!=null&&p.estoque<=0?'text-brand-red':'text-slate-500'}">${p.preco==null?'sem preço':CadVenda.fmtBRL(Math.round(p.preco*100))} · est. ${p.estoque??'—'}</span></button>`).join('')+`<p class="sticky bottom-0 bg-slate-50 px-3 py-2 text-xs text-slate-500">${rows.length} produtos · ${fonte==='li'?'Loja Integrada':'Bling'}</p>`;
  dd.querySelectorAll('[data-prod-opt]').forEach(x=>x.addEventListener('mousedown',e=>{e.preventDefault();escolherProduto(i,rows[Number(x.dataset.prodOpt)]);}));abrirProdutos(i);
}
function marcarProduto(i,n){const opts=[...document.querySelectorAll(`#prod-dd-${i} [role="option"]`)];if(!opts.length)return;PROD_SEL[i]=(n+opts.length)%opts.length;opts.forEach((x,k)=>x.setAttribute('aria-selected',String(k===PROD_SEL[i])));opts[PROD_SEL[i]].scrollIntoView({block:'nearest'});}
function produtoTecla(e){const i=Number(e.target.dataset.i),rows=PROD_LISTA[i]||[];if(e.key==='Escape'){fecharProdutos(i);return;}if(!['ArrowDown','ArrowUp','Enter'].includes(e.key))return;e.preventDefault();if(e.key==='Enter'){if(PROD_SEL[i]>=0&&rows[PROD_SEL[i]])escolherProduto(i,rows[PROD_SEL[i]]);return;}if($(`prod-dd-${i}`)?.classList.contains('hidden'))abrirProdutos(i);marcarProduto(i,(PROD_SEL[i]??-1)+(e.key==='ArrowDown'?1:-1));}
function escolherProduto(i,p){const it=F.venda.itens[i];it.produto=p.nome;it.descricao=p.nome;it.codigo=p.sku;it.bling_id=p.id;if(p.preco!==null)it.valorC=Math.round(Number(p.preco)*100);$(`item-prod-${i}`).value=it.produto;$(`item-codigo-${i}`).value=it.codigo;if(p.preco!==null)$(`item-valor-${i}`).value=(it.valorC/100).toFixed(2);fecharProdutos(i);recalcular();$(`item-qtd-${i}`).focus();}
function pesquisarProduto(i,q){clearTimeout(buscaTimer[i]);const dd=$(`prod-dd-${i}`);if(q.trim().length<2){fecharProdutos(i);return;}if(dd){dd.innerHTML='<p class="p-3 text-sm text-slate-500">Buscando…</p>';abrirProdutos(i);}buscaTimer[i]=setTimeout(async()=>{try{const r=await fetch(`api/cadastro.php?produtos=${encodeURIComponent(q.trim())}`);if(r.status===401)return location.href='login.php';const d=await r.json();PROD_LISTA[i]=d.produtos||[];REF.sync=d.sync||REF.sync;atualizarFonte(REF.sync,d.fonte);renderProdutos(i,d.fonte);}catch(_){fecharProdutos(i);}},250);}

function tempoSync(iso){if(!iso)return 'ainda não atualizado';const min=Math.max(0,Math.floor((Date.now()-new Date(iso).getTime())/60000));if(min<1)return 'atualizado agora';if(min<60)return `atualizado há ${min} min`;const h=Math.floor(min/60);return `atualizado há ${h} h`;}
function atualizarFonte(sync,fonte='bling',erro=''){const x=$('prod-fonte');if(!x)return;x.classList.toggle('text-brand-red',!!erro);x.textContent=erro||`${fonte==='li'?'produtos da Loja Integrada':'produtos do Bling'} · ${tempoSync(sync?.concluido_em)}`;}
async function sincronizarProdutos(){const b=$('prod-sync');b.disabled=true;b.textContent='Atualizando…';atualizarFonte(REF.sync);try{const r=await fetch('api/cadastro.php',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'sync_produtos',csrf:window.__CSRF})});const d=await r.json();if(!r.ok||(!d.ok&&!d.em_andamento))throw new Error(d.message||d.erro||'Não foi possível atualizar');REF.sync=d.estado||REF.sync;atualizarFonte(REF.sync);}catch(e){atualizarFonte(REF.sync,'bling',e.message||'Erro ao atualizar produtos');}finally{b.disabled=false;b.textContent='atualizar';}}

let ultimoCep='';
function bindCep(){const cep=$('end-cep');if(!cep)return;cep.addEventListener('input',async()=>{const dig=cep.value.replace(/\D/g,'').slice(0,8);$('err-end-cep').textContent='';if(dig.length!==8||dig===ultimoCep)return;ultimoCep=dig;try{const r=await fetch(`https://viacep.com.br/ws/${dig}/json/`),d=await r.json();if(d.erro){$('err-end-cep').textContent='CEP não encontrado';return;}cep.value=`${dig.slice(0,5)}-${dig.slice(5)}`;[['uf','uf'],['cidade','localidade'],['bairro','bairro'],['logradouro','logradouro']].forEach(([id,k])=>{const x=$(`end-${id}`);if(x&&!x.value)x.value=d[k]||'';});$('end-numero').focus();}catch(_){/* Falha de rede: o preenchimento manual continua disponível. */}});}

function validarFront(){document.querySelectorAll('[id^="err-"]').forEach(x=>x.textContent='');let first=null;const err=(id,msg)=>{const e=$(`err-${id}`);if(e)e.textContent=msg;if(!first)first=$(id);};
  if(F.cliente.nome.length<2)err('cliente-nome','Informe o nome.');const dig=F.cliente.whatsapp.replace(/\D/g,'');if(dig.length<10||dig.length>13)err('cliente-whatsapp','Informe 10 a 13 dígitos.');
  F.venda.itens.forEach((it,i)=>{if(!it.codigo.trim()&&!it.descricao.trim())err(`item-codigo-${i}`,'Informe código ou produto.');if(!(it.qtd>0))err(`item-qtd-${i}`,'Quantidade inválida.');});
  const t=CadVenda.calcTotais(F.venda.itens,F.venda.descontoC,F.venda.outrasC),s=F.venda.parcelas.reduce((a,p)=>a+p.valorC,0);if(F.venda.itens.length&&s!==t.totalC)err('venda-parcelas','A soma das parcelas não bate com o total.');if(first)first.focus();return !first;}
function campoId(c){const m=String(c||'').match(/^venda\.itens\.(\d+)\.(codigo|descricao|quantidade|valor|desconto_pct)$/);if(m)return `item-${({codigo:'codigo',descricao:'prod',quantidade:'qtd',valor:'valor',desconto_pct:'desc'})[m[2]]}-${m[1]}`;return ({'cliente.nome':'cliente-nome','cliente.whatsapp':'cliente-whatsapp','cliente.cpf':'cliente-cpf','cliente.email':'cliente-email','cliente.nascimento':'cliente-nascimento','venda.parcelas':'venda-parcelas','venda.vendedor_id':'venda-vendedor','venda.forma_id':'venda-forma','venda.situacao_id':'venda-situacao','venda.data':'venda-data'})[c]||'';}

async function salvar(e){e.preventDefault();syncBase();if(!validarFront())return;const btn=$('salvar');btn.disabled=true;$('save-error').textContent='';try{localStorage.setItem('cad.forma',F.venda.forma_id);localStorage.setItem('cad.vendedor',F.venda.vendedor_id);}catch(_){}
  try{const body=CadVenda.montarBody(F);body.csrf=window.__CSRF;const r=await fetch('api/cadastro.php',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});let d={};try{d=await r.json();}catch(_){}if(r.status===401)return location.href='login.php';
    if(r.ok)return renderResultado(d);if(r.status===502&&d.contato_id){$('save-error').textContent=`Cliente salvo; a venda falhou: ${d.message||'erro no Bling'}. Corrija e tente de novo.`;}
    else{$('save-error').textContent=d.message||'Não foi possível salvar.';const id=campoId(d.campo),x=$(id);if(x){const er=$(`err-${id}`);if(er)er.textContent=d.message||'';x.focus();}}
  }catch(_){$('save-error').textContent='Falha de conexão. Tente novamente.';}finally{if($('salvar'))$('salvar').disabled=false;}}

function waLink(t){let d=String(t||'').replace(/\D/g,'');if(d.length===10||d.length===11)d='55'+d;return `https://wa.me/${d}`;}
function renderResultado(d){const p=d.pedido,c=d.contato,v=REF.vendedores.find(x=>String(x.id)===String(F.venda.vendedor_id));$('content').innerHTML=`<section class="lg-strong rounded-2xl p-6 sm:p-8 max-w-2xl mx-auto space-y-5">
  <div class="w-12 h-12 rounded-2xl bg-brand-green/10 text-brand-green grid place-items-center"><i data-lucide="check" class="w-6 h-6"></i></div><div><h2 class="font-display text-2xl font-bold text-white">Cadastro concluído</h2><p class="text-slate-400">Os dados já estão no Bling.</p></div>
  <div class="space-y-3 text-sm"><p class="flex gap-2"><i data-lucide="check-circle" class="w-5 h-5 text-brand-green"></i>Cliente no Bling (#${c.id}${c.reutilizado?` · já existia como “${esc(c.nome||'')}”`:''})</p>${p?`<p class="flex gap-2"><i data-lucide="check-circle" class="w-5 h-5 text-brand-green"></i>Pedido B${p.numero} · ${CadVenda.fmtBRL(Math.round(p.total*100))} · ${esc(v?.nome||'')}</p>`:''}</div>
  <div class="flex flex-wrap gap-3"><a href="${waLink(F.cliente.whatsapp)}" target="_blank" rel="noopener" class="min-h-11 inline-flex items-center gap-2 rounded-xl glass px-4 text-sm font-medium"><i data-lucide="message-circle" class="w-4 h-4"></i>Abrir WhatsApp</a><button id="novo" class="min-h-11 rounded-xl bg-brand-blue px-4 text-sm font-semibold text-white">Novo cadastro</button></div>${p?`<div class="flex flex-wrap items-center gap-3 pt-3 border-t border-line"><span class="text-xs uppercase tracking-wide text-slate-500">Bling</span><button type="button" data-nf="nfe" class="min-h-11 rounded-xl glass px-4 text-sm font-medium">Gerar NF-e</button><button type="button" data-nf="nfce" class="min-h-11 rounded-xl glass px-4 text-sm font-medium">Gerar NFC-e</button><span id="nf-msg" class="text-sm text-slate-400" role="status"></span></div>`:''}</section><section id="ultimos" class="lg-strong rounded-2xl p-5 sm:p-6"></section>`;$('novo').onclick=()=>location.reload();if(p)document.querySelectorAll('[data-nf]').forEach(b=>b.onclick=()=>gerarNota(p,b.dataset.nf));loadLista();lucide.createIcons();}

/* Plano 272 — "Avançar → gerar NF" logo depois da venda (api/pedido_acoes.php). Passa o id do
   Bling que o POST acabou de devolver: o espelho pode ainda não ter a linha (webhook assíncrono). */
async function gerarNota(p,tipo){const msg=$('nf-msg');if(!confirm(`Gerar ${tipo==='nfe'?'NF-e':'NFC-e'} para o pedido B${p.numero} no Bling?`))return;document.querySelectorAll('[data-nf]').forEach(b=>b.disabled=true);msg.textContent='Enviando ao Bling…';msg.className='text-sm text-slate-400';
  try{const r=await fetch('api/pedido_acoes.php',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:tipo,bling_id:p.id,numero:'B'+p.numero,csrf:window.__CSRF})});const d=await r.json().catch(()=>({}));if(r.status===401)return location.href='login.php';if(!r.ok||!d.ok)throw new Error(d.message||'O Bling recusou.');
    msg.textContent='Nota gerada.'+(d.nota&&(d.nota.numero||d.nota.id)?` Nº ${d.nota.numero||d.nota.id}.`:'');msg.className='text-sm text-brand-green';}
  catch(e){msg.textContent=e.message;msg.className='text-sm text-brand-red';document.querySelectorAll('[data-nf]').forEach(b=>b.disabled=false);}}

function linhaLista(x){return `<tr class="border-b border-line" data-id="${x.id}">
  <td class="py-2.5 px-2 text-sm whitespace-nowrap text-slate-400">${new Date(x.criado_em).toLocaleString('pt-BR',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'})}</td>
  <td class="py-2.5 px-2 text-sm whitespace-nowrap max-w-[18rem] truncate">${esc(x.nome)}</td>
  <td class="py-2.5 px-2 text-sm whitespace-nowrap"><a class="text-brand-blue" target="_blank" rel="noopener" href="${waLink(x.telefone)}">${esc(x.telefone)}</a></td>
  <td class="py-2.5 px-2 text-sm whitespace-nowrap">${x.bling_numero?'B'+x.bling_numero:'—'}</td>
  <td class="py-2.5 px-2 text-sm whitespace-nowrap">${x.total==null?'—':CadVenda.fmtBRL(Math.round(x.total*100))}</td>
  <td class="py-2.5 px-2 text-sm whitespace-nowrap">${esc(x.criado_por_nome)}</td>
  <td class="py-2.5 px-2 text-sm whitespace-nowrap"><button type="button" data-remover="${x.id}" class="min-h-9 min-w-9 rounded-lg text-brand-red hover:bg-brand-red/10 focus:outline-none focus:ring-2 focus:ring-brand-red/30" aria-label="Remover dos últimos cadastros" title="Remove só desta lista; não mexe no Bling"><i data-lucide="x" class="w-4 h-4 mx-auto"></i></button></td>
</tr>`;}
async function removerCadastro(id){if(!confirm('Remover este cadastro da lista?'))return;const box=$('ultimos');const err=box?.querySelector('#err-lista');if(err)err.textContent='';try{const r=await fetch('api/cadastro.php',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'remover',id:Number(id),csrf:window.__CSRF})});const d=await r.json().catch(()=>({}));if(r.status===401)return location.href='login.php';if(!r.ok||!d.ok)throw new Error(d.message||'Não foi possível remover.');loadLista();}catch(e){if(err)err.textContent=e.message||'Não foi possível remover.';}}
async function loadLista(){const box=$('ultimos');if(!box)return;try{const r=await fetch('api/cadastro.php?lista=1');if(r.status===401)return location.href='login.php';const d=await r.json();const rows=d.cadastros||[];box.innerHTML=`<h2 class="font-display text-lg font-bold text-white mb-4">Últimos cadastros</h2>${rows.length?`<div class="overflow-x-auto"><table class="w-full text-left"><thead><tr class="border-b border-line"><th class="py-2.5 px-2 text-sm whitespace-nowrap font-medium text-slate-400">Quando</th><th class="py-2.5 px-2 text-sm whitespace-nowrap font-medium text-slate-400">Nome</th><th class="py-2.5 px-2 text-sm whitespace-nowrap font-medium text-slate-400">WhatsApp</th><th class="py-2.5 px-2 text-sm whitespace-nowrap font-medium text-slate-400">Pedido</th><th class="py-2.5 px-2 text-sm whitespace-nowrap font-medium text-slate-400">Total</th><th class="py-2.5 px-2 text-sm whitespace-nowrap font-medium text-slate-400">Por</th><th class="py-2.5 px-2 text-sm whitespace-nowrap"></th></tr></thead><tbody>${rows.map(linhaLista).join('')}</tbody></table></div><p id="err-lista" class="mt-2 text-xs text-brand-red" role="alert"></p>`:'<p class="text-sm text-slate-400">Nenhum cadastro ainda.</p>'}`;box.querySelectorAll('[data-remover]').forEach(btn=>btn.onclick=()=>removerCadastro(btn.dataset.remover));lucide.createIcons();}catch(_){box.innerHTML='<p class="text-sm text-brand-red">Não foi possível carregar os últimos cadastros.</p>';}}

async function boot(){buildTopNav('cadastro');bindShellControls();applyTheme(currentTheme(),false);$('content').innerHTML='<div class="card rounded-2xl p-8 text-sm text-slate-400">Carregando referências do Bling…</div>';try{const r=await fetch('api/cadastro.php?ref=1');if(r.status===401)return location.href='login.php';const d=await r.json();REF=d;
  const pago=REF.situacoes.find(x=>/pago/i.test(x.nome))||REF.situacoes.find(x=>/atendido/i.test(x.nome))||REF.situacoes[0];F.venda.situacao_id=pago?.id||'';
  let formaSalva=null, vendSalvo=null; try{formaSalva=localStorage.getItem('cad.forma');vendSalvo=localStorage.getItem('cad.vendedor');}catch(_){}
  F.venda.forma_id=REF.formas.find(x=>String(x.id)===formaSalva)?.id||REF.formas.find(x=>/dinheiro/i.test(x.descricao))?.id||REF.formas[0]?.id||'';
  /* Plano 272 — o local vem DA forma restaurada, não de um localStorage próprio: são a
     mesma informação, e dois campos separados podem discordar (o select de forma listaria
     um conjunto que não contém a forma escolhida, e o campo apareceria em branco). */
  F.venda.local=CadVenda.canalDaForma(REF.formas.find(x=>String(x.id)===String(F.venda.forma_id))?.descricao);
  F.venda.vendedor_id=REF.vendedores.find(x=>String(x.id)===String(d.sugestao_vendedor_id))?.id||REF.vendedores.find(x=>String(x.id)===vendSalvo)?.id||'';renderForm();}catch(_){$('content').innerHTML='<div class="card rounded-2xl p-8 text-brand-red" role="alert">Não foi possível carregar as referências do Bling.</div>';}}
document.addEventListener('DOMContentLoaded',boot);
