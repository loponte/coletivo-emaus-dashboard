# Plano 197: Apagar ficha para de deixar apontamento órfão

> **Instruções para o executor**: siga o plano passo a passo. Rode TODOS os
> comandos de verificação e confirme o resultado esperado antes de avançar. Se
> acontecer qualquer coisa da seção "Condições de PARADA", pare e reporte — não
> improvise. Ao terminar, atualize a linha deste plano em `plans/README.md`.
>
> **Checagem de deriva (rode primeiro)**:
> `git diff --stat 28dc3f3..HEAD -- web/api/ficha.php web/api/producao.php web/inc/db.php`
> Divergência com os trechos de "Estado atual" = condição de PARADA.

## Status

- **Prioridade**: P2
- **Esforço**: S
- **Risco**: LOW
- **Depende de**: nenhum
- **Categoria**: bug
- **Planejado em**: commit `28dc3f3`, 2026-08-06

## Por que isso importa

Quando uma ficha técnica é apagada, os **apontamentos de produção** dela ficam no
banco. A partir daí, dois números da **mesma tela** deixam de fechar, para
sempre, sem nenhum erro:

- `por_setor` e `serie` (`web/api/producao.php:47-60`) somam
  `producao_apontamentos` **inteira**, sem join — continuam contando as peças da
  OP apagada;
- a lista `ops` (`web/api/producao.php:118-128`) faz
  `SELECT ... FROM fichas WHERE id IN (...)` — a OP apagada **some** daqui.

Resultado: o total por setor e o gráfico diário mostram peças que não aparecem em
nenhuma OP da lista. E é sobre esses números que a meta do dia é rateada
(`web/api/producao.php:213-220`).

Não há `FOREIGN KEY` para segurar isso, apesar de `web/inc/db.php:19` ligar
`PRAGMA foreign_keys = ON` — a tabela `producao_apontamentos` simplesmente não
declara a restrição.

## Estado atual

### O delete sem cascata — `web/api/ficha.php:137-142`

```php
if ($action === 'delete') {
  $id = (string)($b['id'] ?? '');
  db()->prepare('DELETE FROM fichas WHERE id=?')->execute([$id]);
  audit('ficha_delete', $me['email'], $id);
  json_out(['ok' => true]);
}
```

Nem verifica se o id existe (apagar um id inexistente devolve `ok: true`), nem
limpa dependência.

### A tabela sem FK — `web/inc/db.php:126-138`

```php
  $pdo->exec("CREATE TABLE IF NOT EXISTS producao_apontamentos (
    id       INTEGER PRIMARY KEY AUTOINCREMENT,
    ficha_id TEXT NOT NULL,
    etapa    TEXT NOT NULL,
    linha    INTEGER NOT NULL DEFAULT 0,
    tamanho  INTEGER NOT NULL,
    qtd      INTEGER NOT NULL,
    por      TEXT NOT NULL,
    ts       TEXT NOT NULL,
    dia      TEXT NOT NULL,
    ip       TEXT,
    obs      TEXT
  )");
```

### Os agregados sem join — `web/api/producao.php:45-60`

```php
// ---- 1. total por setor no período ----
$st = db()->prepare('SELECT etapa, SUM(qtd) q FROM producao_apontamentos
                     WHERE dia BETWEEN ? AND ? GROUP BY etapa');
```
```php
// ---- 2. evolução diária (total geral por dia) ----
$st = db()->prepare('SELECT dia, SUM(qtd) q FROM producao_apontamentos
                     WHERE dia BETWEEN ? AND ? GROUP BY dia ORDER BY dia');
```

### A lista que já exclui a ficha apagada — `web/api/producao.php:121-125`

```php
  $st  = db()->prepare("SELECT id, cliente, nome, ref, status, prioridade, processo, updated_at
                        FROM fichas WHERE id IN ($in)");
```

## Comandos que você vai precisar

| Para quê | Comando | Esperado |
|---|---|---|
| Sintaxe PHP | `php -l web/api/ficha.php && php -l web/api/producao.php` | sem erro |
| Teste deste plano | `php deploy/test-ficha-delete.php` | `OK FICHA DELETE` |
| Ver órfãos existentes | comando do passo 1 | contagem |

## Escopo

**Em escopo**:
- `web/api/ficha.php` — a ação `delete`
- `deploy/test-ficha-delete.php` (criar)
- `.github/workflows/testes.yml`

**Fora de escopo**:
- Acrescentar `FOREIGN KEY` à tabela. SQLite **não permite** acrescentar FK a
  tabela existente — exigiria recriar a tabela e copiar os dados, num banco de
  produção com apontamentos reais da fábrica. Risco desproporcional ao ganho: a
  cascata no código resolve o mesmo problema com um diff de 3 linhas.
- Mudar os agregados de `producao.php` para usar join. Também resolveria, mas
  mexe nos números que a fábrica usa **agora** — e, com a cascata, não há mais
  órfão a excluir. Se o operador quiser a defesa dupla, é plano próprio.
- A limpeza dos órfãos que já existem — passo 1 mede, passo 5 reporta; a decisão
  de apagar dado histórico é do operador.

## Git

- Branch: `advisor/197-ficha-delete-cascata`
- Mensagem: `Plano 197: apagar ficha para de deixar apontamento orfao`
- **Não** faça push nem abra PR sem instrução do operador.

## Passos

### Passo 1: medir quantos órfãos já existem

```bash
sqlite3 .painel-data/app.sqlite "
SELECT COUNT(*) AS apontamentos_orfaos, COALESCE(SUM(qtd),0) AS pecas_fantasma
FROM producao_apontamentos a
WHERE NOT EXISTS (SELECT 1 FROM fichas f WHERE f.id = a.ficha_id);"
```

**Esperado**: dois números. Anote-os — vão para o relatório final.

> Se o arquivo `.painel-data/app.sqlite` não existir na sua máquina, use o
> caminho do `DB_PATH` do seu `painel-config.php`. Se não houver banco local
> nenhum, **pule este passo** e diga isso no relatório — o conserto não depende
> da medição.

### Passo 2: apagar em cascata, dentro de uma transação

Substitua o bloco `delete` de `web/api/ficha.php:137-142` por:

```php
if ($action === 'delete') {
  $id = (string)($b['id'] ?? '');
  /* Plano 197 — a ficha e os apontamentos dela caem JUNTOS, numa transação.
     Sem isto, `producao_apontamentos` guardava as linhas de uma OP que não existe
     mais, e api/producao.php somava as duas coisas de jeitos diferentes: por_setor
     e serie varrem a tabela inteira (linhas 47-60) e continuavam contando as peças;
     a lista `ops` faz JOIN com fichas (linha 122) e a OP sumia. Dois números da
     mesma tela deixavam de fechar, para sempre, sem erro nenhum — e a meta do dia
     é rateada em cima deles (producao.php:213-220).

     Não é FOREIGN KEY porque o SQLite não permite acrescentar FK a tabela que já
     existe: exigiria recriar producao_apontamentos e copiar os apontamentos reais
     da fábrica. Risco desproporcional para o que três linhas resolvem.

     Transação porque são dois DELETEs: falha no meio (timeout, disco) deixaria a
     ficha apagada e os apontamentos vivos — exatamente o estado que estamos
     consertando. Mesmo idioma da transação do webhook (inc/clientes_db.php:259). */
  $pdo = db();
  $pdo->beginTransaction();
  try {
    $ex = $pdo->prepare('SELECT 1 FROM fichas WHERE id=?');
    $ex->execute([$id]);
    if (!$ex->fetchColumn()) {
      $pdo->rollBack();
      json_out(['ok' => false, 'message' => 'Ficha não encontrada.'], 404);
    }
    $st = $pdo->prepare('DELETE FROM producao_apontamentos WHERE ficha_id=?');
    $st->execute([$id]);
    $apontamentos = $st->rowCount();
    $pdo->prepare('DELETE FROM fichas WHERE id=?')->execute([$id]);
    $pdo->commit();
  } catch (Throwable $e) {
    $pdo->rollBack();
    throw $e;
  }
  audit('ficha_delete', $me['email'], "$id (apontamentos removidos: $apontamentos)");
  json_out(['ok' => true, 'apontamentos_removidos' => $apontamentos]);
}
```

Duas mudanças de comportamento, ambas intencionais:
- id inexistente agora devolve **404**, não `ok: true`;
- a auditoria registra **quantos** apontamentos foram junto — é o número que
  alguém vai querer quando perguntar "cadê a produção da OP X?".

> ⚠️ `json_out()` encerra a execução. Por isso o `rollBack()` vem **antes** dele
> no ramo do 404 — senão a transação ficaria aberta. Confirme lendo
> `web/inc/util.php` que `json_out` de fato sai (`exit`).

**Verifique**: `php -l web/api/ficha.php` → `No syntax errors detected`

### Passo 3: escrever o teste

Crie `deploy/test-ficha-delete.php`, modelado em `deploy/test-webhook-tx.php`
(sqlite em memória, chama o código real, confere conteúdo e não contagem).

> Se a ação `delete` não for chamável isoladamente (por depender de
> `current_user()`), faça como `deploy/test-loja-vendas.sh`: suba `php -S`, forje
> a sessão de um papel com acesso a `ficha` e chame o endpoint por `curl`. Escolha
> o caminho que **execute o código de produção** — reimplementar a lógica no teste
> é o defeito que os planos 177 e 182 já corrigiram neste repositório.

Casos obrigatórios:

| Caso | Esperado |
|---|---|
| ficha com 3 apontamentos, apagada | `fichas` sem a linha **e** `producao_apontamentos` sem as 3 |
| apontamentos de **outra** ficha | **continuam lá** (o delete não pode ser largo demais) |
| id inexistente | 404, e nada é apagado |
| resposta traz `apontamentos_removidos` | igual ao número real |
| soma de `por_setor` depois do delete | igual à soma das OPs listadas |

O último é o que amarra o plano ao sintoma: é a igualdade que estava quebrada.

Prova por mutação:

```php
// PROVA POR MUTAÇÃO (à mão, fora do CI):
//  1) remova o DELETE de producao_apontamentos: o check "os 3 apontamentos sumiram"
//     TEM de falhar.
//  2) troque o WHERE ficha_id=? por um DELETE sem WHERE: o check "apontamentos de
//     OUTRA ficha continuam la" TEM de falhar.
// Os dois precisam falhar.
```

**Verifique**: `php deploy/test-ficha-delete.php` → imprime `OK FICHA DELETE`, exit 0
**Verifique as duas mutações**: aplique, confirme a falha, desfaça.

### Passo 4: pôr no CI

Em `.github/workflows/testes.yml`, no step de testes PHP de borda (crie-o se
ainda não existir — hoje o CI **não roda** nenhum `.php` de `deploy/`):

```yaml
      - name: Testes PHP de borda
        run: |
          set -euo pipefail
          php deploy/test-ficha-delete.php
```

**Verifique**: `grep -c "test-ficha-delete.php" .github/workflows/testes.yml` → `1`

### Passo 5: o que dizer ao operador

Com o número do passo 1:

> Apagar uma ficha agora apaga junto os apontamentos de produção dela, e a
> auditoria registra quantos foram. Isso conserta daqui pra frente.
> **Os órfãos que já existem continuam lá**: são **N apontamentos / M peças** que
> aparecem no total por setor mas não pertencem a nenhuma OP da lista. Apagá-los
> é decisão sua — é dado histórico de produção.
> A query para apagá-los, se você quiser:
> `DELETE FROM producao_apontamentos WHERE ficha_id NOT IN (SELECT id FROM fichas);`

**Não execute essa query.** Só a ofereça.

## Plano de teste

- **Arquivo novo**: `deploy/test-ficha-delete.php` com os 5 casos do passo 3.
- **Padrão**: `deploy/test-webhook-tx.php` (transação + conteúdo) ou
  `deploy/test-loja-vendas.sh` (se precisar de sessão).
- **O caso que define o plano**: "apontamentos de outra ficha continuam lá". Um
  `DELETE` largo demais passaria em todos os outros checks.

## Critérios de pronto

- [ ] `php -l web/api/ficha.php` → sem erro
- [ ] `php deploy/test-ficha-delete.php` → `OK FICHA DELETE`
- [ ] As duas mutações do passo 3 derrubam os checks (testado e desfeito)
- [ ] `grep -c "test-ficha-delete.php" .github/workflows/testes.yml` → 1
- [ ] `web/inc/db.php` **não** foi modificado (sem FK, conforme o escopo)
- [ ] `web/api/producao.php` **não** foi modificado
- [ ] Os números do passo 1 estão no relatório final
- [ ] Linha do 197 atualizada em `plans/README.md`

## Condições de PARADA

- `json_out()` não encerrar a execução (`exit`). Se ele apenas retornar, a
  transação do ramo 404 fica aberta — leia `web/inc/util.php` antes de fechar.
- Alguma tela depender de `apontamentos` de ficha apagada (improvável, mas
  confira: `grep -rn "producao_apontamentos" web/`).
- Você resolver acrescentar a `FOREIGN KEY`. Está fora de escopo por bom motivo —
  recriar tabela de produção em banco vivo é risco de perder apontamento real.
- Você executar o `DELETE` de limpeza do passo 5. **Não é sua decisão.**

## Notas de manutenção

- **O que revisar no PR**: o `WHERE ficha_id=?` no delete dos apontamentos, e que
  os dois deletes estão na mesma transação.
- **Se um dia a tabela for recriada** (migração maior), aí sim declare
  `FOREIGN KEY (ficha_id) REFERENCES fichas(id) ON DELETE CASCADE` — o
  `PRAGMA foreign_keys = ON` de `web/inc/db.php:19` já está ligado e passaria a
  valer sozinho.
- **Apagar continua sendo destrutivo**: diferente de `relatorios_meta`, que marca
  `apagado=1` em vez de remover (ver o comentário em `web/inc/db.php:150-151`),
  a ficha some de verdade. Se o operador pedir "desfazer", o caminho é o mesmo
  daquela tabela — marca em vez de `DELETE` —, e aí é plano próprio.
