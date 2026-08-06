# Plano 192: A série histórica é commitada mesmo quando a publicação falha

> **Instruções para o executor**: siga o plano passo a passo. Rode TODOS os
> comandos de verificação e confirme o resultado esperado antes de avançar. Se
> acontecer qualquer coisa da seção "Condições de PARADA", pare e reporte — não
> improvise. Ao terminar, atualize a linha deste plano em `plans/README.md`.
>
> **Checagem de deriva (rode primeiro)**:
> `git diff --stat 28dc3f3..HEAD -- .github/workflows/coleta-diaria.yml`
> Divergência com os trechos de "Estado atual" = condição de PARADA.

## Status

- **Prioridade**: P0
- **Esforço**: S
- **Risco**: MED — mexe no workflow que roda sozinho todo dia às 06:13 BRT; um
  erro de YAML quebra a coleta inteira
- **Depende de**: `plans/191-coleta-degradada-para-de-apagar-medicao-boa.md` —
  **execute o 191 antes**. Este plano faz o histórico ser commitado mesmo em run
  problemático; sem a fusão do 191, isso significaria versionar mais registros
  degradados.
- **Categoria**: bug
- **Planejado em**: commit `28dc3f3`, 2026-08-06

## Por que isso importa

`data/history/*.jsonl` é a série que a API do Instagram **não devolve
retroativo**. O git é a única cópia fora do disco do runner — que é efêmero e
some ao fim do job.

O step que commita esse arquivo é o **último** do workflow e não tem `if:`, o que
no GitHub Actions significa `success()`: ele só roda se **todos** os steps
anteriores passaram. Entre a coleta e ele estão a conferência da IA e a
**publicação por SFTP para a HostGator**. Ou seja: servidor fora do ar, `lftp`
lento, guarda de IA recusando — e o dia coletado morre com o runner.

Não é hipótese. Medido em `data/history/followers.jsonl` em 2026-08-06:

- **30 registros** cobrindo o intervalo de 2026-06-17 a 2026-08-06 — que tem
  **51 dias**
- **21 dias faltando** (41% da janela), entre eles a sequência
  `07-07`, `07-08`, `07-09`, depois `07-11`, `07-12`, `07-13`…

Buracos em bloco, não isolados — o padrão de infraestrutura falhando por dias
seguidos, não de erro aleatório de coleta.

O comentário que está lá hoje justifica a ordem assim: *"se a coleta falhou, não
existe histórico novo confiável para commitar"*. A premissa é razoável para
**falha de coleta** — mas o step está atrás de **publicação**, que não tem nada a
ver com a validade do dado coletado. Um `deploy-data.sh` que falha por rede
descarta um snapshot perfeitamente bom.

## Estado atual

### A ordem dos steps finais — `.github/workflows/coleta-diaria.yml`

| Linha | Step |
|---|---|
| 178 | `Coletar (Instagram + GA4 + Meta Ads + Loja) — sem IA` |
| 195 | `Conferir que a IA sobreviveu à coleta (antes de publicar)` |
| 221 | `Publicar dados (deploy/deploy-data.sh)` |
| 227 | `Commitar data/history/` ← **último, e só em caso de sucesso total** |

### O step de commit — `.github/workflows/coleta-diaria.yml:224-245`

```yaml
      # Roda por último e só se tudo antes teve sucesso (sem `if:` = default do
      # Actions): se a coleta falhou, não existe histórico novo confiável para
      # commitar.
      - name: Commitar data/history/
        run: |
          set -euo pipefail
          git config user.name "emaus-dashboard-bot"
          git config user.email "bot@coletivoemaus.com"
          git add data/history
          if git diff --staged --quiet; then
            echo "Sem mudanças em data/history/ para commitar."
          else
            git commit -m "chore: coleta diária ($(date -u +%F))"
            # Rebase + retry (plano 179): (...)
            for tentativa in 1 2 3; do
              if git push; then
                echo "push ok na tentativa $tentativa"
                break
```

Repare que o próprio comentário do retry (plano 179) já reconhece o problema
gêmeo: *"o job fica vermelho DEPOIS de publicar e a linha do dia se perde se
ninguém reparar, em dado que não dá para recoletar"*.

### O que o `collect.py` promete e o workflow não cumpre — `collector/collect.py:1039`

Existe um comentário no tratamento de erro dizendo que *"o commit do daily.yml
roda com `if: always()`"*. **Isso não é verdade neste workflow** — o `daily.yml`
foi removido em 27/07/2026 e o `coleta-diaria.yml` que o substituiu não tem
`if:`. É documentação defasada dentro do código, e o passo 3 a corrige.

## Comandos que você vai precisar

| Para quê | Comando | Esperado |
|---|---|---|
| Validar o YAML | `python3 -c "import yaml,sys; yaml.safe_load(open('.github/workflows/coleta-diaria.yml')); print('yaml ok')"` | `yaml ok` |
| Ver a ordem dos steps | `grep -n "^      - name:\|if:" .github/workflows/coleta-diaria.yml` | commit antes de publicar |
| Contar buracos na série | comando do passo 1 | — |

## Escopo

**Em escopo**:
- `.github/workflows/coleta-diaria.yml` — mover o step e dar `if: always()`
- `collector/collect.py` — corrigir **só** o comentário defasado da linha ~1039

**Fora de escopo**:
- Os outros 5 workflows.
- `deploy/deploy-data.sh` e a guarda de IA. A publicação continua exatamente como
  está — inclusive podendo falhar. A mudança é sobre o que se **preserva** quando
  ela falha.
- Reconstruir os 21 dias perdidos. Não é possível.
- Qualquer arquivo em `data/history/`.

## Git

- Branch: `advisor/192-commit-history-sempre`
- Mensagem: `Plano 192: a serie historica e commitada mesmo quando a publicacao falha`
- **Não** faça push nem abra PR sem instrução do operador.

## Passos

### Passo 1: medir o estrago atual (para comparar depois)

```bash
python3 -c "
import json,datetime
ds=[json.loads(l)['date'] for l in open('data/history/followers.jsonl') if l.strip()]
d0=datetime.date.fromisoformat(ds[0]); d1=datetime.date.fromisoformat(ds[-1])
todos={(d0+datetime.timedelta(days=i)).isoformat() for i in range((d1-d0).days+1)}
falta=sorted(todos-set(ds))
print(f'{len(ds)} registros de {ds[0]} a {ds[-1]} ({len(todos)} dias) — faltam {len(falta)}')
print('faltando:', ', '.join(falta))
"
```

Anote o número. Ele vai no relatório final e é a régua para saber, daqui a um mês,
se o conserto funcionou.

**Esperado**: imprime a contagem e a lista.

### Passo 2: mover o commit para logo depois da coleta

No `.github/workflows/coleta-diaria.yml`:

**2a.** Recorte o step `Commitar data/history/` inteiro (da linha 224 até o fim do
bloco, incluindo o laço de retry e o que vier depois dele dentro do mesmo step).

**2b.** Cole-o **imediatamente após** o step `Coletar (Instagram + GA4 + Meta Ads
+ Loja) — sem IA` (que termina na linha 190) e **antes** do step `Conferir que a
IA sobreviveu à coleta`.

**2c.** Substitua o comentário e acrescente o `if:`:

```yaml
      # Plano 192 — ANTES de conferir a IA e ANTES de publicar, com if: always().
      #
      # Este step era o ÚLTIMO e sem `if:`, o que no Actions significa success(): ele
      # só rodava se a conferência de IA E a publicação por SFTP tivessem passado.
      # Resultado medido em 2026-08-06: followers.jsonl tinha 30 registros num intervalo
      # de 51 dias — 21 dias perdidos, em buracos de 3 e 4 dias seguidos, o padrão de
      # servidor fora do ar. É o ÚNICO dado do repositório que a API não devolve
      # retroativo, e o runner é efêmero: o que não é commitado some com ele.
      #
      # A publicação continua podendo falhar, e continua deixando o job vermelho. O que
      # muda é que o dia coletado deixa de depender dela para sobreviver.
      #
      # `always()` e não `success() || failure()`: queremos o commit até se o job for
      # cancelado no meio (timeout do runner), que é justamente quando mais se perde.
      - name: Commitar data/history/
        if: always()
        run: |
          set -euo pipefail
          ...
```

> ⚠️ **Cuidado com o `set -euo pipefail` sob `always()`**: se a coleta falhou e o
> arquivo não mudou, `git diff --staged --quiet` devolve 0 e o script imprime
> "Sem mudanças" — comportamento correto, já tratado. Não acrescente `|| true` em
> lugar nenhum: mascararia falha de push, que é o que o retry existe para tratar.

**Verifique**:
```bash
python3 -c "import yaml; yaml.safe_load(open('.github/workflows/coleta-diaria.yml')); print('yaml ok')"
grep -n "^      - name:" .github/workflows/coleta-diaria.yml
```
→ `yaml ok`, e na listagem o `Commitar data/history/` aparece **antes** de
`Conferir que a IA sobreviveu` e de `Publicar dados`.

**Verifique**: `grep -A1 "name: Commitar data/history/" .github/workflows/coleta-diaria.yml | grep -c "if: always()"` → `1`

### Passo 3: corrigir o comentário defasado no `collect.py`

Em `collector/collect.py`, por volta da linha 1039, existe um comentário que
afirma que o commit roda com `if: always()`. Isso passou a ser verdade agora —
mas ele cita o `daily.yml`, que **não existe mais** (removido em 27/07/2026).

Localize com:
```bash
grep -n "always()\|daily.yml" collector/collect.py
```

E atualize a referência para `coleta-diaria.yml`, mencionando o plano 192.
**Não** mude nenhuma linha de código neste passo — só o comentário.

**Verifique**: `grep -c "daily.yml" collector/collect.py` → `0`
**Verifique**: `cd collector && uv run python -c "import collect"` → exit 0

### Passo 4: provar que a mudança funciona, sem esperar um mês

Não dá para testar um workflow do Actions localmente com fidelidade. O que dá
para provar é a **condição**: que o step está marcado para rodar mesmo em falha,
e que está antes da publicação. Escreva essa verificação como script, para não
depender de alguém reler o YAML:

Crie `deploy/test-workflow-history.sh`:

```bash
#!/usr/bin/env bash
# Guarda do plano 192: o commit de data/history/ tem de rodar SEMPRE e ANTES de publicar.
#
# Não testa o Actions (não dá, localmente). Testa a ORDEM e a CONDIÇÃO declaradas no YAML,
# que é exatamente o que regrediu: o step existia, estava correto por dentro, e mesmo assim
# 21 dias se perderam — porque estava no lugar errado da lista, sem `if:`.
#
# NOTA sobre `set -e`: de propósito NÃO usamos `pipefail` com grep aqui. `grep -n ... | cut`
# que não casa nada faria a ATRIBUIÇÃO abortar o script inteiro antes de qualquer check
# rodar — o script sairia 1 sem dizer o que houve. Queremos o contrário: cada busca que
# falha vira um check FALHA nomeado. Por isso cada grep leva `|| true` e `head -1`, e os
# números são validados antes de qualquer comparação aritmética.
set -uo pipefail
Y=".github/workflows/coleta-diaria.yml"
falhas=0
check() { if [ "$2" = "$3" ]; then echo "  ok  $1"; else echo "  FALHA  $1: got='$2' esperado='$3'"; falhas=$((falhas+1)); fi; }

# head -1: se o texto aparecer também num comentário, queremos a PRIMEIRA ocorrência,
# não duas linhas (que quebrariam a comparação aritmética com "integer expression expected").
linha_de() { grep -n "$1" "$Y" 2>/dev/null | head -1 | cut -d: -f1 || true; }
# devolve "sim" só quando os dois são números E a<b; qualquer coisa fora disso devolve
# o motivo, que aparece no `got=` da falha e diz onde procurar.
antes_de() {
  case "$1$2" in (*[!0-9]*|'') echo "step nao encontrado"; return;; esac
  [ "$1" -lt "$2" ] && echo "sim" || echo "nao"
}

lin_commit="$(linha_de 'name: Commitar data/history/')"
lin_publicar="$(linha_de 'name: Publicar dados')"
lin_ia="$(linha_de 'name: Conferir que a IA sobreviveu')"

check "o step de commit existe"          "${lin_commit:+sim}"                    "sim"
check "commit vem ANTES de publicar"     "$(antes_de "$lin_commit" "$lin_publicar")" "sim"
check "commit vem ANTES da guarda de IA" "$(antes_de "$lin_commit" "$lin_ia")"       "sim"
# Janela de 4 linhas depois do `- name:`: no GitHub Actions o `if:` é irmão de `name:` e
# costuma vir logo abaixo, mas pode haver `id:`/`env:` entre os dois. 4 cobre isso sem
# alcançar o step seguinte.
if [ -n "$lin_commit" ]; then
  janela="$(sed -n "${lin_commit},$((lin_commit+4))p" "$Y")"
  tem_always="$(printf '%s' "$janela" | grep -c 'if: always()' || true)"
else
  tem_always="step nao encontrado"
fi
check "o commit tem if: always()"        "$tem_always"                           "1"

if [ "$falhas" = 0 ]; then echo "test-workflow-history: TODOS OS CHECKS PASSARAM"; else echo "test-workflow-history: $falhas CHECK(S) FALHARAM"; exit 1; fi
```

> ⚠️ Rode o script **a partir da raiz do repositório** (`bash deploy/test-workflow-history.sh`).
> O caminho de `$Y` é relativo; rodar de dentro de `deploy/` não acha o YAML e os
> três primeiros checks falham com `step nao encontrado`.

**Verifique**: `bash deploy/test-workflow-history.sh` → `TODOS OS CHECKS PASSARAM`
**Verifique a mutação**: remova a linha `if: always()` do YAML, rode o script,
confirme que **falha**, e recoloque.

### Passo 5: pôr no CI

Em `.github/workflows/testes.yml`, no step dos testes shell, acrescente:
```
          bash deploy/test-workflow-history.sh
```

**Verifique**: `grep -c "test-workflow-history.sh" .github/workflows/testes.yml` → `1`

### Passo 6: o que dizer ao operador

No relatório final, escreva:

> A partir de agora, o dia coletado é commitado **antes** de publicar, e mesmo se
> a publicação falhar. Isso não conserta os 21 dias já perdidos (a API do
> Instagram não devolve retroativo), mas para a sangria.
> **Como conferir daqui a um mês**: rode o comando do passo 1 e veja se a
> contagem de "faltam N" parou de crescer.

## Plano de teste

- **Arquivo novo**: `deploy/test-workflow-history.sh`, com os 4 checks do passo 4.
- **Por que testar YAML e não código**: o step sempre esteve correto por dentro. O
  que falhou foi a **posição** e a **condição** — e é isso que a guarda protege
  contra alguém reordenar sem perceber.

## Critérios de pronto

- [ ] `python3 -c "import yaml; yaml.safe_load(open('.github/workflows/coleta-diaria.yml'))"` → sem exceção
- [ ] `bash deploy/test-workflow-history.sh` → TODOS OS CHECKS PASSARAM
- [ ] A mutação do passo 4 derruba o check do `if: always()` (testado e desfeito)
- [ ] `grep -c "daily.yml" collector/collect.py` → 0
- [ ] `grep -c "test-workflow-history.sh" .github/workflows/testes.yml` → 1
- [ ] `git status` não mostra alteração em `data/history/`
- [ ] O número medido no passo 1 está no relatório final
- [ ] Linha do 192 atualizada em `plans/README.md`

## Condições de PARADA

- O YAML não validar depois da mudança. Este workflow roda sozinho às 06:13 BRT —
  YAML quebrado significa nenhuma coleta. **Não deixe assim nem por um commit.**
- Você notar que o step de commit depende de algo que só existe depois da
  publicação (uma variável, um arquivo gerado pelo `deploy-data.sh`). Leia o
  script inteiro antes de mover — se houver dependência, PARE e reporte.
- Der vontade de acrescentar `|| true` ou `continue-on-error` em qualquer step
  para "garantir" que o commit rode. Isso esconderia falha de publicação, que
  precisa continuar deixando o job vermelho.

## Notas de manutenção

- **O que revisar no PR**: a posição do step na lista e o `if: always()`. É uma
  mudança de 2 linhas com consequência grande, e o diff de um YAML movido é
  difícil de ler — confira pela saída de `grep -n "^      - name:"`, não pelo diff.
- **Interação com o plano 191**: aquele faz o registro degradado não apagar o bom.
  Os dois juntos significam "commita sempre, e o que se commita nunca é uma
  regressão". Sozinho, este plano versionaria mais registros pela metade.
- **O que observar**: se o job passar a ficar vermelho com o commit já feito, o
  operador vai ver "falhou" e o dado estará salvo. É o comportamento desejado, mas
  precisa estar claro para quem lê o e-mail de falha do Actions.
