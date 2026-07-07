# Plan 031: Aba Vendas — "Criar pedido" gravando na Loja Integrada (preview → confirma → grava)

> **❌ REJECTED 2026-07-07** — Decisão do operador: o painel é **espelho 100% leitura**;
> criar pedido é escrita e foi **cancelado** (pedidos criam-se só na própria Loja Integrada).
> Coerente com 051 (produtos read-only), 032 (superseded) e 041 (blocked). **Não implementar.**
> Consequência: a sub-aba "Criar pedido" some do Plano 030 (a aba Vendas fica só "Listar").
> Se um dia reabrir, exige decisão explícita — hoje `loja_write.php` só trata as 5 ações de
> produto (todas 403); criar pedido seria uma ação nova, a ser adicionada de propósito.

> **Executor instructions**: Este plano **grava na Loja Integrada de PRODUÇÃO**.
> Toda escrita é preview (dry-run) → confirma → grava. Siga passo a passo, rode cada
> verificação, e em qualquer "STOP condition" pare e reporte. Ao terminar, atualize
> `plans/README.md`.
>
> **Drift check (rode primeiro)**:
> `cd dashboard && git diff --stat e4142c9..HEAD -- web/api/loja_write.php web/app-gestao.js web/inc/loja_client.php`
> Confirme que 030 (sub-aba "Criar pedido" stub) landou. Em divergência, trate como STOP.

## Status

- **Priority**: P2 (🟠 — completa a aba Vendas)
- **Effort**: L
- **Risk**: HIGH (cria pedido real na loja de produção)
- **Depends on**: plans/030 (sub-aba Criar pedido), plans/024 (padrão de escrita `loja_write.php`)
- **Category**: feature
- **Planned at**: commit `e4142c9`, 2026-07-01

## Why this matters

O operador quer criar pedido **no nosso painel e subir pela API da Loja Integrada** — o
mesmo modelo do "Criar produto", que **já está no ar** (`create_produto`). Ou seja, a
**escrita na LI está comprovada** em produção (`POST produto/` funciona via
`loja_write.php`), o que **destrava** a criação de pedido: o gate de escrita do Plano 024
está, na prática, resolvido. Falta descobrir o **contrato do endpoint de PEDIDO** (é um
recurso diferente de produto) e ligar a UI, reusando o padrão dry-run→confirma→grava.

## Current state

**Padrão de escrita comprovado** — `web/api/loja_write.php`:
- Guard (`loja_write.php:11-13`): exige login e `role ∈ {admin,loja}` (senão 401/403).
- Cada ação monta `[$method,$path,$body]` e **não envia nada** até `live=1`
  (`loja_write.php:75-80` = dry-run devolve o preview; `:82-86` grava e audita).
- Exemplo de **criação** já no ar (`create_produto`, `loja_write.php:50-55`):
  ```php
  } elseif ($action === 'create_produto') {
    $nome = trim((string) ($in['nome'] ?? ''));
    if ($nome === '') { http_response_code(400); exit('{"ok":false,"error":"nome obrigatório"}'); }
    $body = ['nome' => $nome, 'ativo' => !empty($in['ativo'])];
    if (!empty($in['sku'])) $body['sku'] = (string) $in['sku'];
    $req = ['POST', 'produto/', $body];
  }
  ```
- Auditoria: `loja_audit(...)` (`loja_write.php:73,76,84`).
- **NÃO existe** ação `create_pedido` (verificado — ações são set_estoque, set_ativo,
  delete_produto, create_produto, update_produto).

**Cliente HTTP da LI**: `web/inc/loja_client.php` expõe `loja_get($path)` e
`loja_write_req($method,$path,$body)` (usados no `loja_write.php`).

**Front** (Plano 030): sub-aba "Criar pedido" é um stub em `renderVendas()`
(`app-gestao.js`, ramo `vendas`). Helpers de escrita `postWrite(body)` já existem no
`app-gestao.js` (Plano 025/026) — reuse.

**Leitura ao vivo**: `loja_proxy.php:13` libera `pedido` (para buscar cliente/produto ao montar o pedido, `produto` também está liberado).

## Commands you will need

| Propósito | Comando | Esperado |
|-----------|---------|----------|
| Sintaxe PHP | `php -l web/api/loja_write.php` | "No syntax errors" |
| Sintaxe JS | `cd dashboard && node --check web/app-gestao.js` | exit 0 |
| Auditar escrita | após teste, `tail` do log de auditoria (ver `loja_audit` em `inc/loja_client.php`) | entrada `action=create_pedido` |

## Suggested executor toolkit

- Antes de codar, leia a doc do endpoint de pedido da Loja Integrada API
  (`app.lojaintegrada.com.br` / dev docs) para saber os **campos obrigatórios** de
  `POST pedido/` (tipicamente: cliente, itens[{sku/produto_id, quantidade, preço}],
  forma de envio/pagamento, situação inicial). O Step 1 é um **spike** exatamente disso.

## Scope

**In scope**:
- `web/api/loja_write.php` — nova ação `create_pedido` (dry-run→grava), com whitelist de campos.
- `web/app-gestao.js` — `renderCriarPedido()` (formulário) no sub-ramo `criar` da Vendas.
- `plans/README.md` — status.

**Out of scope**:
- Alterar/cancelar pedido, nota fiscal, relatórios — não é este plano.
- Outras ações do `loja_write.php` — não tocar.

## Git workflow

- Branch: `advisor/031-gestao-criar-pedido`
- Commits `feat(gestao):`.
- Sem push/PR sem o operador (o operador testa a gravação real).

## Steps

### Step 1: SPIKE — descobrir o contrato de `POST pedido/` (dry-run primeiro)

Antes de construir o formulário, valide o contrato. Adicione a ação `create_pedido` no
`loja_write.php` **montando** o `[$method,$path,$body]` a partir de um payload mínimo, e
teste **em dry-run** (`live` ausente) para inspecionar o preview; depois um teste `live=1`
com **um pedido-teste** controlado (o operador executa/aprova o `live=1`).

Molde a ação no `create_produto` (`loja_write.php:50-55`):
```php
} elseif ($action === 'create_pedido') {
  // WHITELIST dos campos que a UI pode mandar; o resto a LI calcula.
  $cliente = $in['cliente'] ?? null;         // {nome, cpf/cnpj, email, ...} ou id
  $itens   = $in['itens'] ?? null;           // [{sku|produto_id, quantidade, preco}]
  if (!is_array($itens) || !$itens) { http_response_code(400); exit('{"ok":false,"error":"itens obrigatórios"}'); }
  $body = ['cliente' => $cliente, 'itens' => $itens];
  foreach (['forma_envio','forma_pagamento','situacao','observacoes'] as $k)
    if (isset($in[$k])) $body[$k] = $in[$k];
  $req = ['POST', 'pedido/', $body];   // AJUSTAR path/shape conforme o spike da API
}
```

**STOP** — Este é o ponto de decisão. Rode o dry-run e, se possível, **um** `live=1`
com pedido-teste:
- Se `POST pedido/` responder **2xx** → contrato validado, siga para o Step 2.
- Se responder **401/403** → a LI não permite criar pedido com a credencial atual
  (diferente de produto). **PARE** e reporte: "criar pedido" fica BLOCKED até liberar
  escopo na API; a aba mantém o stub.
- Se responder **400/422** → ajuste o `$body` conforme a mensagem (campos obrigatórios)
  e repita o dry-run; documente o shape final.
- Se responder **405** → o método/rota está errado; consulte a doc e ajuste `$path`.

**Verify**: um dry-run `create_pedido` retorna `{"ok":true,"live":false,"preview":{...}}`
com `method=POST` e `path=pedido/` (ou o path corrigido pelo spike).

### Step 2: Formulário "Criar pedido" na sub-aba

Só execute **se o Step 1 confirmou 2xx**. No sub-ramo `criar` da Vendas
(`renderVendas`), troque o stub por `renderCriarPedido()`:
- **Cliente**: busca por nome/CPF (leitura ao vivo via proxy `produto`/`cliente` ou
  seleção da lista snapshot) ou campos manuais (nome, CPF, e-mail).
- **Itens**: adicionar linhas {produto (busca por SKU ao vivo via
  `api/loja_proxy.php?path=produto/?sku=...`), quantidade, preço}. Some o total na tela.
- **Forma de envio/pagamento/situação inicial**: selects com os valores válidos
  (reuse os distintos dos pedidos existentes, `fillPedidoSelects` do Plano 030).
- **Botão "Revisar"** → `postWrite({action:'create_pedido', ...})` **sem** `live` →
  mostra o preview retornado. **Botão "Confirmar e criar"** → repete com `live:1`.
- Em sucesso: mostra o número do pedido criado e um link para o painel da LI.

Reuse `postWrite`/`flashRow` (Plano 025/026) e as tags/`coloredTag` (Plano 020).

**Verify**: preencher 1 item + cliente → "Revisar" mostra o preview; "Confirmar" (com
`live`) cria o pedido e a resposta traz status 2xx (o operador valida no painel da LI).

### Step 3: Auditoria e limites

- Confirme que `create_pedido` passa pela mesma auditoria (`loja_audit`) das demais ações
  (é automático se você seguiu o fluxo comum `loja_write.php:72-86` — não crie um caminho
  paralelo que pule a auditoria).
- Garanta que o guard de papel (`loja_write.php:13`) cobre a nova ação (é automático —
  a checagem é no topo do arquivo).

**Verify**: chamar `create_pedido` sem sessão → 401; com papel `analitico` → 403.

## Test plan

- Sem suíte formal. O teste é o dry-run + um pedido-teste `live` aprovado pelo operador.
- Casos: (a) dry-run devolve preview; (b) sem itens → 400; (c) sem sessão → 401;
  (d) papel analítico → 403; (e) `live=1` cria e retorna 2xx.

## Done criteria

- [ ] `php -l web/api/loja_write.php` sem erros e `node --check web/app-gestao.js` exit 0
- [ ] Ação `create_pedido` existe, com whitelist de campos e via fluxo dry-run→grava→auditoria
- [ ] Step 1 confirmou 2xx no endpoint (senão: BLOCKED documentado, não improvisar)
- [ ] Formulário cria pedido com preview antes de gravar
- [ ] Guard de papel e auditoria cobrindo a nova ação
- [ ] `git status` sem arquivos fora do escopo
- [ ] status atualizado em `plans/README.md`

## STOP conditions

- Drift nos excertos — pare.
- `POST pedido/` retorna 401/403/405 no spike (Step 1) — pare, marque BLOCKED, mantenha o stub.
- Precisar tocar outra ação do `loja_write.php` — fora do escopo.
- Verificação falha 2× após conserto razoável.

## Maintenance notes

- Se a LI mudar o contrato de `pedido/`, ajustar só a montagem do `$body` na ação
  `create_pedido` (ponto único).
- Revisor: escrutine a whitelist de campos (nada calculado/arbitrário deve passar) e que
  `live=0` é o default (nunca gravar sem confirmação).
- Follow-ups deferidos: editar/cancelar pedido, nota fiscal — não entram aqui.
