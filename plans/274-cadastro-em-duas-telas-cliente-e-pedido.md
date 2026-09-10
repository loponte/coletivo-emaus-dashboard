# Plano 274 — Cadastro em duas telas: "Cliente" e "Pedido" (busca de cliente + criar na hora)

## Pedido do operador (10/09/2026, com prints do Bling)
"Dentro da aba Cadastro temos que ter uma página de criar cadastro de cliente e uma de
cadastrar um pedido. Em cadastrar pedido tem que dar para pesquisar um cliente e, se não
tiver um cliente com aquele nome, ter um botão para clicar e criar o cadastro — com o espelho
do cadastro de clientes." No Bling, a tela "Pedido de venda" tem o campo **Cliente*** com uma
lupa (buscar) e um **+** (criar contato sem sair do pedido). É isso que o painel passa a ter.

## Como é hoje
`web/cadastro.php` (48 l.) renderiza `#content`; `web/app-cadastro.js` (222 l.) monta UM
formulário: seção "Cliente" (nome + WhatsApp; `?modo=completo` abre CPF/e-mail/nascimento/tipo/
endereço com ViaCEP) + seção "Venda (opcional)" (vendedor, data, situação, itens com dropdown
de produtos, totais, local/forma/parcelas, observações) + barra fixa Salvar + "Últimos cadastros".
`web/cadastro-venda.js` (98 l.) tem os cálculos puros e `montarBody()`. `web/api/cadastro.php`
(82 l.): GET `?ref=1|produtos=|lista=1`, POST `{action:sync_produtos|remover}` ou o cadastro.
`web/inc/cadastro.php` (266 l.): `cadastro_validar()` (já aceita `cliente.bling_contato_id`,
mas `_cadastro_processar()` IGNORA de propósito — decisão 6 do plano 250: quem manda é a
linha da tabela `cadastros`, para o retry não pendurar pedido em contato alheio), `cadastro_ref()`,
`cadastro_buscar_produtos()`, `cadastro_salvar()` → `_cadastro_processar()` (dedupe no Bling
por `numeroDocumento` ou `telefone`, senão `POST /contatos`; depois `POST /pedidos/vendas`).
Espelho local de clientes: tabela `clientes` em `clientes.sqlite` (`clientes_db()`), com
`origem` ('li' | 'bling'), `telefone`, `cpf`, `email`; id do contato Bling = `id - BLING_ID_CLIENTE_OFFSET`
(900000000) quando `origem='bling'` — ver `clientes_db_registrar_contato_bling()` em
`web/inc/clientes_db.php`. `bling_contato(int $id)` em `web/inc/bling_client.php` faz
`GET /contatos/{id}`. Spec do Bling: `GET /contatos?pesquisa=` busca por nome, CPF/CNPJ,
fantasia, e-mail ou código.

## Recon (leia antes de editar)
- `web/cadastro.php`, `web/app-cadastro.js` (inteiro), `web/cadastro-venda.js`,
  `web/api/cadastro.php`, `web/inc/cadastro.php`, `web/inc/bling_client.php` (`bling_get`,
  `bling_contato`, `bling_cache_lembrar`), `web/inc/clientes_db.php` (l. 792-880),
  `web/inc/shell.php` (`shell_header`), `deploy/test-cadastro.sh` (Bling falso em PHP dentro do
  script, l. 60-130; checks a partir da l. 140), `deploy/test-cadastro-totais.mjs`,
  `deploy/test-shell-paginas.sh` (lista `cadastro` nas páginas).
- Padrão visual: dropdown próprio de produtos (`.prod-dd`, `renderProdutos`, `produtoTecla`,
  `aria-expanded`/`role=option`) — a busca de cliente deve usar o MESMO padrão de teclado e
  acessibilidade. Modais: veja `web/inc/processos_modais.php`/`app-ficha.js` para o padrão de
  `z-[60]` e fechamento por Esc (Plano 272).

## Desenho
### Navegação
- `cadastro.php` ganha um seletor de duas telas logo abaixo do header, estilo segmentado:
  **Cliente** (`cadastro.php` ou `?tela=cliente`) e **Pedido** (`?tela=pedido`). O item do menu
  continua um só ("Cadastro"). `?modo=completo` segue valendo na tela Cliente (e no modal da
  tela Pedido).
### Tela Cliente
- Só a seção "Cliente" de hoje (simples/completo) + botão **Salvar cliente** + "Últimos
  cadastros". POST igual ao de hoje com `venda: null`. Tela de sucesso: "Cliente no Bling
  (#id)", botão WhatsApp, **"Cadastrar pedido para este cliente"** → `?tela=pedido&contato=<blingId>`
  e "Novo cliente".
### Tela Pedido
- Campo **Cliente \*** no topo: input de busca com lupa e um botão **+** ao lado (como no Bling).
  Digitou ≥ 2 caracteres → `GET api/cadastro.php?clientes=<q>` (debounce 250 ms) → dropdown
  com nome · WhatsApp · CPF (se houver) · selo `Bling`/`Site` (origem). Escolheu → o campo vira
  um cartão "cliente selecionado" (nome, WhatsApp, CPF, origem, botão "trocar"). Sem resultado
  → a última linha do dropdown é **"+ Cadastrar novo cliente «q»"**.
- **+** ou essa linha abrem um **modal** com o MESMO formulário da tela Cliente (reutilize a
  função que gera o HTML do cliente — não duplique os campos; `modo completo` via link/toggle
  dentro do modal). "Salvar cliente" no modal → POST `venda:null` → com `contato.id` de volta
  o modal fecha e o cliente fica selecionado. Erros de campo aparecem no modal como hoje.
- Abaixo do cliente: a seção "Venda" de hoje, agora **obrigatória** (≥ 1 item) — sem cliente
  selecionado o Salvar fica desabilitado e o erro diz "Escolha ou cadastre o cliente".
- `?contato=<id>` na URL pré-seleciona o cliente (busca por `GET api/cadastro.php?contato=<id>`).
- Salvar envia o body de hoje com `cliente: {nome, whatsapp, cpf, email, tipo, bling_contato_id}`
  vindos do cliente selecionado. Tela de sucesso = a de hoje (pedido + NF-e/NFC-e).
### Servidor
- `GET api/cadastro.php?clientes=<q>` (papel `cadastro`, `session_write_close()` antes):
  1. espelho local `clientes` — termos em AND (mesma técnica de `cadastro_buscar_produtos()`),
     cada termo casa `nome LIKE` OU dígitos do telefone OU `cpf` OU `email`; `LIMIT 15`;
     devolve `{id, nome, telefone, cpf, email, origem, bling_id}` (`bling_id` = `id - 900000000`
     quando `origem='bling'`, senão null);
  2. se `q` tem ≥ 3 caracteres, TAMBÉM `GET /contatos?pesquisa=q&limite=10` no Bling
     (timeout 5 s, `bling_cache_lembrar("contatos_q:".md5(q), 120, …)`), mapeado para o mesmo
     shape com `origem:'bling'`; Bling fora → só o local (campo `fonte:'local'`);
  3. mescla e dedupa por `bling_id` e por telefone (dígitos); resposta
     `{ok:true, clientes:[…], fonte:'bling'|'local'}`.
- `GET api/cadastro.php?contato=<id>`: `bling_contato($id)` → `{ok:true, cliente:{…}}` ou 404.
- **`_cadastro_processar()`**: quando a linha ainda não tem `bling_contato_id` E o body traz
  `cliente.bling_contato_id > 0`, chame `bling_contato($id)`: existe → usa esse contato com
  `reutilizado=1` e NÃO faz o dedupe por telefone nem `POST /contatos`; não existe / Bling
  fora → `_cad_status($id,'contato_erro',…)` e `[400|502, {ok:false, etapa:'contato',
  message:'Cliente não encontrado no Bling.'}]` — nunca cria contato novo por engano. A
  autoridade da LINHA no retry continua igual (não altere o bloco `if ($contatoId)`).
  Comente no código por que a verificação por `GET /contatos/{id}` fecha o buraco do spoof
  que a decisão 6 do plano 250 apontou.
- `cadastro_validar()`: a tela Pedido manda `venda` sempre; a tela Cliente manda `null`.
  Nada muda na validação além de aceitar `cliente.bling_contato_id` (já aceita).
### Tamanho
- `app-cadastro.js` deve ficar < 500 linhas: se estourar, tire a busca/modal de cliente para
  `web/app-cadastro-cliente.js` (carregado por `cadastro.php` antes de `app-cadastro.js`).

## Testes
- `deploy/test-cadastro.sh` — Bling falso ganha `GET /contatos?pesquisa=` (devolve
  `[{id:777,nome:'Bianca Sofia de Souza Vilas Boas',celular:'11977776666'}]` só para
  `pesquisa` começando com "bianca") e `GET /contatos/777` (200) / `GET /contatos/999` (404).
  Novos checks: `?clientes=bi` sem sessão → 401; membro → 403; `?clientes=bianca` → contém
  777 com `origem:'bling'`; `?clientes=jáexiste` (só local) → `fonte` continua ok; um cliente
  local `origem='bling'` id 900000501 volta com `bling_id: 501`; **POST venda com
  `bling_contato_id: 777`** → `contato.reutilizado=true`, NENHUM `post-contatos-*.json` novo e
  `post-pedidos-vendas` com `contato.id=777`; **POST com `bling_contato_id: 999`** → 4xx/502,
  `etapa:'contato'`, nenhum `post-contatos` nem `post-pedidos`; `?contato=777` → 200 com nome.
- `deploy/test-shell-paginas.sh` continua verde (ids do shell); `node --check` nos JS;
  `node deploy/test-cadastro-totais.mjs`; `php -l` nos PHP.
- **Mutações obrigatórias (cole a saída, desfaça):** (1) remova a chamada `bling_contato()` na
  verificação do id → o check "999 → erro" TEM que falhar (o pedido seria criado num contato
  inexistente); (2) faça o merge não dedupar por `bling_id` → o check de 777 sem duplicata falha.
- Harness de layout (só se `google-chrome`/`chromium` existir na máquina): abra
  `cadastro.php?tela=pedido` na bancada e confira que o dropdown de clientes abre; senão registre
  "sem Chrome" no relato — o operador confere no navegador.

## Fora de escopo
- Não mexa em `clientes_db.php` além de ler; não toque em `app-gestao.js`, `api/clientes.php`
  nem no collector (outro executor está no plano 273).
- Não altere `roles.php` (menu continua "Cadastro").

## Critérios de aceite
1. `bash deploy/test-cadastro.sh` verde com todos os checks novos; as 2 mutações derrubam.
2. Tela Cliente salva só o cliente; tela Pedido exige cliente + itens; `+` abre o mesmo
   formulário do cliente e, salvo, deixa o cliente selecionado sem recarregar a página.
3. Nenhum arquivo > 500 linhas.

## O que o executor deve relatar (RELATO-274.md na raiz do worktree)
- `wc -l` dos arquivos; saída dos testes; saída das 2 mutações; divergências do plano;
  se dividiu o JS e como; qualquer campo do Bling que o `GET /contatos?pesquisa=` devolveu
  diferente do esperado (só se tiver testado contra o Bling real — não é obrigatório).
