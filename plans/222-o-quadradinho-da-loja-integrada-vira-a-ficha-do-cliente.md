# Plano 222: o quadradinho que abria a Loja Integrada vira a ficha do cliente, com WhatsApp e e-mail

> **Executor instructions**: siga o plano passo a passo. Rode cada comando de
> verificação e confirme o resultado esperado antes de ir para o próximo passo.
> Se algo em "STOP conditions" acontecer, pare e reporte — não improvise. Ao
> terminar, atualize a linha de status deste plano em `plans/README.md`.
>
> **Drift check (rode primeiro)**:
> `git diff --stat 37250c4..HEAD -- web/api/clientes.php web/app-gestao.js web/inc/clientes_db.php`
> Se algum arquivo mudou desde que este plano foi escrito, compare os trechos
> de "Estado atual" com o código vivo antes de prosseguir; se não baterem,
> trate como STOP condition.

## Status

- **Priority**: P1
- **Effort**: M
- **Risk**: MED (expõe dados pessoais numa tela — leia a seção de PII)
- **Depends on**: none
- **Blocks**: os planos das abas "Sugestões de WhatsApp" e "Leads" reusam o
  endpoint e o componente criados aqui. **Execute este primeiro.**
- **Category**: direction
- **Planned at**: commit `37250c4`, 2026-08-12

## Por que isto importa

Pedido do operador (2026-08-12): *"em clientes e vendas, quando clicar no
quadradinho para abrir a loja integrada, não vamos mais entrar na loja
integrada, tem que aparecer direto todas as infos do cliente (…) no lugar do
quadradinho que abre a LI, abrir um popup com os dados dos clientes, endereço,
e link para mandar mensagem para o número de whatsapp, email, etc..."*

Hoje, para ver o telefone de um cliente, o operador sai do painel, entra no
admin da Loja Integrada, procura o cliente e volta. Os dados **já estão no
nosso banco** — 99,7% dos clientes têm telefone e endereço preenchidos — mas
nenhuma tela os mostra.

Este plano cria duas coisas que os próximos planos vão reusar:
1. **Um endpoint de detalhe** que devolve a ficha completa de um cliente;
2. **Um componente de ficha (popup)** com endereço, telefone, e-mail e os
   botões de ação — WhatsApp e e-mail — abrindo direto no aplicativo.

O clique no **nome** continua fazendo o que já faz (expandir pedidos e
sugestões). Só o **ícone** muda de destino.

## 🔒 Isto expõe dados pessoais — leia antes de codar

O que esta tela passa a mostrar (nome, telefone, e-mail, endereço completo,
CPF/CNPJ) é **dado pessoal de clientes reais**. Três regras não negociáveis:

1. **Busque sob demanda, nunca em lote.** O endpoint devolve **um** cliente por
   vez, quando o operador clica. Não acrescente telefone/endereço ao
   `$selectCols` da listagem: isso mandaria os dados de 50 clientes no payload
   de toda tela, para todos os papéis, sempre — inclusive quando ninguém abre
   ficha nenhuma.
2. **Respeite o papel.** O ícone hoje só aparece para `admin` e `loja` (a
   variável `podeLinkLI`, `web/app-gestao.js:691`). A ficha nova deve seguir a
   **mesma** regra, e o **backend** precisa checar também — controle só no
   front não é controle.
3. **Nunca logue o conteúdo.** Não acrescente `error_log` com o payload da
   ficha, nem em depuração temporária.

Existe um verificador de PII no CI deste repositório
(`deploy/checar-pii-no-git.sh`). Rode-o antes de terminar.

## Estado atual

### 1. O ícone que abre a Loja Integrada

`web/app-gestao.js:32-35` — os helpers de link:

```js
// Links pro painel da Loja Integrada (portado de app-loja.js — Planos 029/030). Só linka id numérico.
const LI_BASE = 'https://app.lojaintegrada.com.br/painel';
const cliUrl = (id) => /^\d+$/.test(String(id || '')) ? `${LI_BASE}/cliente/${id}/detalhar` : null;
const liLink = (url, html) => url ? `<a href="${url}" target="_blank" rel="noopener" class="hover:text-brand-cyan underline-offset-2 hover:underline">${html}</a>` : html;
```

`web/app-gestao.js:691` e `705-708` — quem vê e como é renderizado:

```js
  const podeLinkLI = (window.__ROLE === 'admin' || window.__ROLE === 'loja');   // só quem já acessa a LI de verdade
```

```js
  const liDe = (c) => {
    const cu = cliUrl(c.cliente_id);
    return (podeLinkLI && cu) ? ' ' + liLink(cu, '<i data-lucide="external-link" class="w-3 h-3 inline text-slate-600 hover:text-brand-cyan"></i>') : '';
  };
```

`liDe(c)` é usado em **dois** lugares — a tabela desktop (linha 717/719) e o
card mobile (linha 733). Os dois precisam mudar.

### 2. O clique no nome (NÃO mexa — continua igual)

`web/app-gestao.js:715-728`. Clicar na linha expande um `<tr>` extra com
`pedidosDoClienteHtml(...)` + `sugestoesClienteHtml(...)`, controlado por
`CLI_EXPANDED`. **Este comportamento fica.**

### 3. O que o banco tem (medido em 2026-08-12)

Tabela `clientes` em `collector/data/clientes.sqlite`, colunas:

`id`, `email`, `nome`, `tipo`, `cpf`, `cnpj`, `razao_social`, `telefone`,
`cidade`, `estado`, `cep`, `bairro`, `endereco`, `data_nascimento`,
`data_criacao`, `ativo`, `situacao`, `origem`, `updated_at`

Preenchimento sobre 49.324 clientes:

| campo | preenchidos | % |
|---|---|---|
| e-mail | 49.324 | 100% |
| telefone | 49.154 | 99,7% |
| endereço | 49.154 | 99,7% |
| cidade | 49.154 | 99,7% |
| CNPJ | 387 | 0,8% |

**Formato do telefone** (isto decide o link do WhatsApp): guardado **sem
máscara**, só dígitos — 47.424 registros com 11 dígitos (DDD + celular), 1.729
com 10 dígitos, 1 com 9. Apenas **2 registros** em 49.154 contêm algum
caractere não-numérico. Ou seja: `wa.me` funciona concatenando `55` + o valor,
mas **normalize defensivamente** removendo não-dígitos.

### 4. O que a API devolve hoje (e o que falta)

`web/api/clientes.php:332-347`, o `$selectCols` da listagem. Ele traz
`cliente_id`, `nome`, `email`, `tipo`, `cidade`, `estado`, `local_cidade`,
`local_estado`, `pessoa_juridica`, `atacado`, `max_pecas_pedido`,
`total_pedidos`, `total_gasto`, `ultima_compra`, `dias_sem_comprar`.

**Não traz**: `telefone`, `endereco`, `bairro`, `cep`, `cpf`, `cnpj`,
`razao_social`, `data_criacao`. São esses que faltam — e é por isso que o
endpoint novo existe.

### 5. Como o endpoint é estruturado

`web/api/clientes.php` responde a `GET` com o parâmetro `recorte`
(`lista|top|top20`) e, separadamente, a `?locais=1` (o recorte geográfico, ver
linha ~95-105). Ou seja: **já existe o idioma de "um parâmetro liga um modo
diferente de resposta"**. Siga-o — `?ficha=<id>` é o formato natural aqui.

O arquivo abre a conexão via `clientes_pdo()` de `web/inc/clientes_db.php`.
Veja o começo do arquivo para o padrão de bootstrap, sessão e resposta JSON
(`json_out` ou equivalente — leia as primeiras 60 linhas antes de escrever).

### Convenções deste repositório

- **PHP sem framework**, PDO com **bind nomeado** (`:param`). Nunca interpole
  valor de request em SQL.
- **JS vanilla, sem build.** `esc()` escapa; `gesTag()` desenha etiquetas;
  `lucide.createIcons()` depois de injetar HTML com ícones.
- **Comentários em português** explicando o *porquê*.
- **Papéis**: `web/inc/roles.php` centraliza permissão. Veja
  `gestao_sub_can()` e a constante `GESTAO_SUB`.

## Comandos que você vai precisar

| Propósito | Comando | Esperado |
|---|---|---|
| Sintaxe do PHP | `php -l web/api/clientes.php` | `No syntax errors detected` |
| Sintaxe do JS | `node --check web/app-gestao.js` | exit 0 |
| Verificador de PII | `bash deploy/checar-pii-no-git.sh` | sem achado novo |
| Testes de clientes | `bash deploy/test-clientes-publico.sh` | sem "FALHA" |
| Servidor local | `php -S 127.0.0.1:8080 -t web` | sobe sem erro |

⚠️ **A verificação no navegador é OBRIGATÓRIA neste repositório.**

## Escopo

**In scope**:
- `web/api/clientes.php` — acrescentar o modo `?ficha=<id>`
- `web/app-gestao.js` — trocar o destino do ícone e criar o componente de ficha
- `deploy/test-clientes-ficha.sh` — **criar**, no padrão dos outros scripts

**Out of scope** (NÃO toque):
- O `$selectCols` da **listagem** — não acrescente PII ali (ver regra 1).
- O clique no **nome** e o drilldown de pedidos/sugestões — continuam iguais.
- `web/inc/clientes_db.php` — a conexão e as constantes já servem; não é
  preciso migração nem coluna nova.
- `web/app-loja.js` — tem uma tabela de clientes própria (linha 444+) com o
  mesmo tipo de link. Fora deste plano; se o operador quiser lá também, é outro
  plano.
- A **divergência consciente** de critério de pedido pago documentada em
  `web/api/clientes.php:156-161`. Não alinhe.

## Git workflow

- Branch: `advisor/222-ficha-do-cliente`
- Commits no estilo do repositório (conventional commits em português).
  Exemplo real: `feat(processos): API devolve meta e feito TOTAIS por setor`
- **Não** faça push nem abra PR a menos que o operador peça.

## Passos

### Passo 1: criar o modo `?ficha=<id>` no endpoint

Em `web/api/clientes.php`, **logo depois do bloco que trata `?locais=1`** (para
seguir o mesmo idioma e sair antes de montar os CTEs pesados da listagem),
acrescente o modo ficha.

Requisitos:

- **Valide o id**: só inteiro positivo. Qualquer outra coisa → HTTP 400 com
  `{"ok":false}`. Não confie no front.
- **Cheque o papel no servidor**: só `admin` e `loja`. Qualquer outro →
  HTTP 403. Use o mesmo mecanismo de papel que o resto do arquivo usa (leia o
  topo do arquivo; provavelmente `$_SESSION` via bootstrap + `roles.php`).
- **Use bind nomeado** no `WHERE c.id = :id`.
- Devolva os campos de cadastro **e** um resumo de pedidos, para a ficha não
  precisar de segunda requisição:

```php
/* Plano 222: ficha de UM cliente, sob demanda. Os campos de contato (telefone,
   endereço, CPF/CNPJ) NÃO entram no $selectCols da listagem de propósito: lá eles
   viajariam para 50 clientes por página, em toda tela, mesmo sem ninguém abrir
   ficha nenhuma. Dado pessoal se busca quando se vai usar. */
```

Forma-alvo da resposta:

```json
{
  "ok": true,
  "cliente": {
    "cliente_id": 0, "nome": "", "email": "", "telefone": "",
    "endereco": "", "bairro": "", "cidade": "", "estado": "", "cep": "",
    "tipo": "", "cpf": "", "cnpj": "", "razao_social": "",
    "data_criacao": "", "cliente_desde": "",
    "total_pedidos": 0, "total_gasto": 0.0,
    "ultima_compra": null, "dias_sem_comprar": null,
    "atacado": 0, "max_pecas_pedido": 0, "pessoa_juridica": 0
  }
}
```

Para `total_pedidos` / `total_gasto` / `ultima_compra` / `atacado`, **reuse a
mesma lógica da listagem** (o CTE `agg` e o `pecas`), restrita a um cliente —
assim a ficha não contradiz a linha da tabela. Se copiar a expressão de
`atacado`, use a **mesma** constante `{$minPecas}`
(`ATACADO_MIN_PECAS_PEDIDO`), nunca um `10` literal.

⚠️ **Cuidado com o critério**: a listagem corta por `cancelado = 0` (não por
`PEDIDO_PAGO_SQL`) — está documentado nas linhas 156-161 como divergência
consciente. A ficha deve usar **o mesmo critério da listagem**, para que o
"total gasto" da ficha bata com o da linha. Não "melhore" isso aqui.

**Verify**:
```bash
php -l web/api/clientes.php
```
→ `No syntax errors detected`

### Passo 2: escrever o teste do endpoint

Crie `deploy/test-clientes-ficha.sh` seguindo a estrutura de
`deploy/test-clientes-publico.sh` (que monta config + banco sintéticos, sobe
`php -S`, forja sessão e confere o JSON com a função `check`). Leia aquele
arquivo inteiro primeiro — ele é o modelo.

Casos a cobrir:

| Caso | Espera |
|---|---|
| `?ficha=<id existente>` como `admin` | `ok:true`, `cliente.telefone` preenchido |
| `?ficha=<id existente>` como `vendedor` | **HTTP 403** |
| `?ficha=999999` (não existe) | `ok:false`, HTTP 404 |
| `?ficha=abc` | `ok:false`, HTTP 400 |
| `?ficha=1 OR 1=1` | `ok:false`, HTTP 400 — e **não** devolve lista |
| `total_gasto` da ficha | igual ao `total_gasto` da mesma linha em `?recorte=lista` |

O último caso é o que impede a ficha de contradizer a tabela.

**Verify**: `bash deploy/test-clientes-ficha.sh` → todos "ok", nenhuma "FALHA"

### Passo 3: criar o componente de ficha no front

Em `web/app-gestao.js`, crie um modal reusável. Ele será chamado também pelos
planos das abas "Sugestões" e "Leads", então **escreva-o no escopo do módulo**,
não dentro de `drawClientesTable`.

```js
/* Plano 222: ficha do cliente em modal. Criada aqui porque três telas a usam —
   Clientes & Vendas, Sugestões de WhatsApp e Leads. Busca sob demanda (api
   clientes.php?ficha=<id>): dado pessoal não viaja em listagem. */
const CLI_FICHA_CACHE = {};   // id -> objeto; evita rebuscar ao reabrir na mesma sessão

/* Só dígitos + 55 na frente. O banco guarda sem máscara (medido: 47.424 com 11
   dígitos, 1.729 com 10), mas normalizar é barato e cobre o registro sujo. */
function waLink(tel) {
  const d = String(tel || '').replace(/\D/g, '');
  if (d.length < 10) return null;                 // sem DDD não dá para montar link
  return 'https://wa.me/55' + d;
}

async function abreFichaCliente(id) { /* … */ }
```

Requisitos do modal:

- **Fecha** com clique no ✕, clique no fundo e tecla **Esc**.
- **Estado de carregando** enquanto busca, e mensagem de erro se falhar.
- Mostra: nome, etiquetas (Atacado/Varejo, PJ), e-mail, telefone, endereço
  completo (endereço, bairro, cidade/UF, CEP), cliente desde, total de pedidos,
  total gasto, última compra, dias sem comprar.
- **Ações**:
  - **WhatsApp** — `<a href="${waLink(c.telefone)}" target="_blank" rel="noopener">`.
    Se `waLink` devolver `null`, mostre o botão **desabilitado** com o motivo
    ("sem telefone cadastrado"), não um link quebrado.
  - **E-mail** — `<a href="mailto:${c.email}">`.
  - **Copiar telefone** — opcional, mas útil; use `navigator.clipboard`.
- **Acessibilidade**: `role="dialog"`, `aria-modal="true"`, foco no botão de
  fechar ao abrir.
- **Escape**: todo campo passa por `esc()`. `mailto:` e `wa.me` recebem valores
  já normalizados.

⚠️ **Não use `alert()` nem `confirm()`** em nenhum ponto.

**Verify**: `node --check web/app-gestao.js` → exit 0

### Passo 4: trocar o destino do ícone

Substitua `liDe` (linhas 705-708) por uma versão que abre a ficha em vez da LI:

```js
  /* Plano 222: este ícone abria o cliente no admin da Loja Integrada. Agora abre a
     ficha AQUI — os dados (telefone, endereço) já estão no nosso banco, e sair do
     painel para ver um telefone era o pedido do operador em 2026-08-12.
     A regra de papel é a mesma de antes (admin/loja) e o backend também a checa. */
  const fichaDe = (c) => podeVerFicha
    ? ` <button type="button" class="cli-ficha p-0.5 align-middle cursor-pointer" data-cid="${c.cliente_id}" aria-label="Ver ficha de ${esc(c.nome || 'cliente')}" title="Ver ficha do cliente"><i data-lucide="id-card" class="w-3.5 h-3.5 inline text-slate-600 hover:text-brand-cyan"></i></button>`
    : '';
```

- Renomeie `podeLinkLI` para `podeVerFicha` (a semântica mudou) **ou** mantenha
  o nome e ajuste o comentário — escolha uma e seja consistente.
- Troque as **duas** chamadas de `liDe(c)`: a da tabela desktop e a do card
  mobile.
- Ligue o handler junto dos outros binds da tabela (perto da linha 791, onde
  está o `bindSort`), usando delegação ou `querySelectorAll('.cli-ficha')`.
  ⚠️ O clique no botão **não pode** disparar o clique da linha (que expande o
  drilldown) — chame `e.stopPropagation()`.

**Decida sobre `cliUrl`/`liLink`/`LI_BASE`**: se depois desta troca eles
ficarem sem uso em `app-gestao.js`, remova-os do arquivo (código morto) —
**mas confira antes** se `app-loja.js` tem cópia própria ou importa daqui:

```bash
grep -n "cliUrl\|liLink\|LI_BASE" web/app-gestao.js web/app-loja.js
```

Se `app-loja.js` tiver a própria cópia, pode remover de `app-gestao.js` sem
afetar nada. Se compartilharem, **não remova** — está fora de escopo.

**Verify**:
```bash
node --check web/app-gestao.js
grep -c "cli-ficha" web/app-gestao.js    # → ≥ 3 (desktop, mobile, handler)
```

### Passo 5: verificar no navegador (obrigatório)

1. Suba: `php -S 127.0.0.1:8080 -t web`
2. Abra `http://127.0.0.1:8080/gestao.php`, aba **Clientes & Vendas**.
3. Como **admin**:
   - [ ] O ícone aparece ao lado do nome de cada cliente.
   - [ ] Clicar no ícone abre o modal com a ficha — e **não** navega para a
         Loja Integrada.
   - [ ] O modal mostra telefone, e-mail e endereço completo.
   - [ ] O botão **WhatsApp** abre `wa.me/55…` com o número certo.
   - [ ] O botão **E-mail** abre o cliente de e-mail.
   - [ ] Um cliente **sem** telefone mostra o botão desabilitado com o motivo,
         não um link quebrado.
   - [ ] Fecha com ✕, com clique no fundo e com **Esc**.
   - [ ] Clicar no ícone **não** expande a linha (o drilldown de pedidos só
         responde ao clique no nome).
   - [ ] Clicar no **nome** continua expandindo pedidos e sugestões,
         exatamente como antes.
4. Como **vendedor** (troque o papel da sessão de teste):
   - [ ] O ícone **não aparece**.
   - [ ] Chamar `api/clientes.php?ficha=<id>` direto pela URL devolve **403**.
5. Console (F12):
   - [ ] nenhum erro.

**Verify**: os 11 checkboxes, console limpo.

### Passo 6: verificação de PII

```bash
bash deploy/checar-pii-no-git.sh
```
→ nenhum achado novo. Se acusar algo, é porque você deixou dado real num
fixture de teste — troque por dado sintético.

Confirme também que nenhum log foi acrescentado:
```bash
git diff | grep -n "error_log\|var_dump\|console.log"
```
→ vazio (ou só linhas que já existiam).

## Test plan

**Teste a escrever**: `deploy/test-clientes-ficha.sh` (Passo 2), cobrindo os 6
casos da tabela — em especial o **403 para vendedor** e a **rejeição de id não
numérico**, que são as duas portas de segurança deste plano.

Modelo estrutural: `deploy/test-clientes-publico.sh`.

Rede de segurança:
```bash
bash deploy/test-clientes-publico.sh
bash deploy/test-clientes-atacado.sh
```
→ ambos sem "FALHA" (garantem que a listagem não regrediu).

## Done criteria

Todos devem valer:

- [ ] `php -l web/api/clientes.php` → `No syntax errors detected`
- [ ] `node --check web/app-gestao.js` → exit 0
- [ ] `bash deploy/test-clientes-ficha.sh` → sem "FALHA", com os 6 casos
- [ ] `bash deploy/test-clientes-publico.sh` → sem "FALHA"
- [ ] `bash deploy/checar-pii-no-git.sh` → sem achado novo
- [ ] `grep -c "cli-ficha" web/app-gestao.js` → ≥ 3
- [ ] `grep -c "wa.me" web/app-gestao.js` → ≥ 1
- [ ] `grep -c "telefone" web/api/clientes.php` → ≥ 1 (só no modo ficha)
- [ ] O `$selectCols` da **listagem** continua **sem** telefone/endereço:
      `sed -n '/^\$selectCols/,/^";/p' web/api/clientes.php | grep -c "telefone"`
      → **0**
- [ ] Os 11 checkboxes do Passo 5 confirmados, console sem erro
- [ ] `git status` não mostra arquivo fora do escopo
- [ ] Linha deste plano atualizada em `plans/README.md`

## STOP conditions

Pare e reporte (não improvise) se:

- O código nas linhas citadas não bater com "Estado atual".
- Você concluir que precisa acrescentar telefone/endereço ao `$selectCols` da
  listagem para o modal funcionar — **não precisa**, e isso viola a regra 1 de
  PII. O modal busca sob demanda.
- Não conseguir descobrir como o arquivo checa papel no servidor. **Não invente
  uma checagem nova nem pule a checagem**: leia `web/inc/roles.php` e o topo de
  `web/api/clientes.php`, e se ainda assim não estiver claro, pare e pergunte.
- O `total_gasto` do modal **não bater** com o da linha da tabela para o mesmo
  cliente — significa que você usou critério diferente do da listagem.
- `deploy/checar-pii-no-git.sh` acusar algo que você não sabe explicar.

## Maintenance notes

- **Este plano é fundação.** As abas "Sugestões de WhatsApp" e "Leads" reusam
  `abreFichaCliente()`, `waLink()` e o endpoint `?ficha=`. Quem mexer aqui mexe
  nas três telas — o que é o objetivo; só não duplique o componente.
- **O que revisar no PR**: (1) que a listagem continua sem PII no payload;
  (2) que o 403 é do **servidor**, não só do front; (3) que `e.stopPropagation()`
  está no handler do ícone — sem ele o clique abre a ficha **e** expande a
  linha.
- **Deferido de propósito**: editar dados do cliente pela ficha. Ela é
  **somente leitura**. Escrita passaria por `loja_write.php`, exigiria CSRF e
  levantaria a questão de quem é a fonte da verdade — nós ou a Loja Integrada.
  Não abra essa porta neste plano.
- **Limite conhecido**: os dados vêm do nosso sqlite, alimentado pelo webhook
  de pedido. Um cliente que atualizou o telefone na LI **sem fazer pedido novo**
  continua com o telefone antigo aqui. Se isso incomodar, a saída é um botão
  "atualizar da LI" — outro plano, com custo de chamada externa.
