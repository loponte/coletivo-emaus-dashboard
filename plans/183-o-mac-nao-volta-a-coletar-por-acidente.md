# Plano 183 — O Mac não volta a coletar por acidente

**Escrito contra o commit:** `10c9186`
**Prioridade:** P1 (armadilha latente, não defeito ativo)
**Esforço:** S
**Risco da mudança:** baixo (só acrescenta guarda e comentários; nenhum caminho ativo muda)

---

## O que está errado

A coleta diária migrou para o GitHub Actions (`.github/workflows/coleta-diaria.yml`,
cron `13 9 * * *` = **06:13 BRT**). O Mac do operador não roda mais nada: os três
plists instalados em `~/Library/LaunchAgents/` estão renomeados para `.disabled` e
`launchctl list` não lista nada de `emaus`.

**Mas os plists dentro do repositório, em `automation/`, não foram desativados** — e
`automation/install.sh` existe justamente para instalá-los e carregá-los. Quem rodar
esse script (o operador daqui a seis meses, um agente seguindo a documentação, alguém
explorando a pasta) reativa o agendamento no Mac.

Três consequências concretas, todas verificadas nos arquivos:

1. **Coleta imediata, sem esperar horário.** `automation/com.emaus.dashboard.daily.plist`
   contém `<key>RunAtLoad</key>`. O `launchctl bootstrap` na linha 30 do `install.sh`
   dispara o job **no ato da instalação**.

2. **Dois escritores no mesmo arquivo não-regenerável.** O job do Mac roda às
   06:30/12:00/20:00 (as três entradas de `StartCalendarInterval` do plist) e executa
   `collect.py` no checkout `/Users/mac/Documents/Emaus/Dashboard`. O CI roda 06:13 e
   escreve os mesmos `data/history/*.jsonl`. Essa série é acumulada e **não é
   regenerável** — o git é a única cópia dela. O plano 179 tornou a escrita atômica
   (uma falha no meio não trunca mais o arquivo), mas atomicidade **não** resolve dois
   escritores: o do Mac lê o arquivo, o CI commita, o do Mac grava por cima do que leu.

3. **Um segundo job, a cada 10 minutos.** `automation/com.emaus.clientes.sync.plist`
   tem `<key>StartInterval</key><integer>600</integer>` e roda
   `collector/sync_pedidos_rapido.py`, que escreve no `clientes.sqlite` local.

Nada dispara `install.sh` sozinho — nenhum workflow, script ou documento o invoca
(verificado por busca no repositório). Por isso isto é P1 e não P0: é uma armadilha
para o futuro, não um incêndio.

### O achado irmão: copiar a skill na direção errada quebra a skill

`docs/painel-atualiza.SKILL.md` é um **espelho** de `~/.claude/skills/painel-atualiza/SKILL.md`
(a cópia que o agente realmente executa). O espelho começa com um comentário HTML de
6 linhas explicando isso.

O comentário empurra o frontmatter YAML (`---\nname: ...\n---`) para depois da linha 1.
Se alguém copiar **repo → instalada** (a direção inversa da documentada), o frontmatter
deixa de ser lido e a skill perde nome e descrição — passa a ser listada com o texto do
comentário no lugar da descrição.

Isto **não é teórico**: aconteceu em 05/08/2026, durante a sessão que escreveu este
plano. A cópia foi feita nessa direção e a skill apareceu na listagem como
`painel-atualiza: <!-- ESPELHO. O arquivo que roda é ...`. Foi consertado na hora
removendo o comentário da cópia instalada, mas o espelho no repo continua sem avisar
que a direção inversa quebra.

---

## Arquivos no escopo

- `automation/install.sh` — recebe a guarda
- `automation/com.emaus.dashboard.daily.plist` — recebe comentário de aviso
- `automation/com.emaus.clientes.sync.plist` — recebe comentário de aviso
- `docs/painel-atualiza.SKILL.md` — recebe uma frase no comentário de espelho
- `collector/test_automacao_desligada.py` — **arquivo novo**, o teste

## Arquivos FORA do escopo — não toque

- `automation/run_daily.sh` e `automation/run_sync_clientes.sh` — continuam válidos e
  corretos; o que muda é *quando* rodam, não *o que fazem*. Não edite.
- `~/Library/LaunchAgents/` e `~/Library/Application Support/emaus-automation` — fora do
  repositório. Não copie, não apague, não rode `launchctl`.
- `.github/workflows/coleta-diaria.yml` — o caminho que funciona hoje. Não mexa.
- `collector/collect.py`, `collector/sync_pedidos_rapido.py` — não mexa.
- Qualquer coisa em `web/` — **um push em `main` que toque `web/**` dispara deploy para
  produção sozinho.** Este plano não tem motivo algum para tocar em `web/`.

---

## Convenções deste repositório

**Testes.** Rodam com `uv run <arquivo>`, nunca com pytest. Vivem em `collector/test_*.py`.
Cada arquivo tem funções `def test_*()` **e** um bloco `if __name__ == "__main__":` que as
chama — o CI executa o arquivo diretamente. Leia `collector/test_ai_preserva.py` inteiro
antes de escrever o novo teste e siga a mesma forma.

**Comentários.** Este repositório comenta o *porquê*, em português, com acentuação
correta. Não escreva comentários que apenas repitam o que o código faz.

**O CI conta os testes.** `.github/workflows/testes.yml` tem uma guarda que falha se o
número de arquivos `collector/test_*.py` não bater com o valor esperado. Hoje são **18**
e o workflow confere `-ne 18`. Este plano acrescenta **um** arquivo, então esse número
precisa virar **19**. Encontre a linha com `ne 18` no workflow e ajuste. Se o número que
você encontrar lá não for 18, **PARE e reporte** — significa que a base mudou.

---

## Passos

### Step 1 — A guarda em `automation/install.sh`

O arquivo hoje começa assim (linhas 12–18):

```bash
# Uso: bash automation/install.sh   (re-rode sempre que editar os scripts/plists)
set -euo pipefail
REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
STATE_DIR="$HOME/Library/Application Support/emaus-automation"
AGENTS="$HOME/Library/LaunchAgents"
UID_N="$(id -u)"
mkdir -p "$STATE_DIR" "$AGENTS"
```

Insira a guarda **imediatamente depois de `set -euo pipefail`** e **antes** da linha
`REPO=`. Ela precisa sair antes de qualquer efeito colateral — inclusive antes do
`mkdir`.

```bash
set -euo pipefail

# ⛔ DESLIGADO EM 05/08/2026 — a coleta mudou para o GitHub Actions.
# Quem coleta hoje é .github/workflows/coleta-diaria.yml (cron 13 9 * * * = 06:13 BRT).
# Rodar este script de volta cria DOIS escritores em data/history/*.jsonl, que é série
# acumulada e NÃO regenerável (o git é a única cópia). Pior: o daily.plist tem RunAtLoad,
# então o bootstrap abaixo dispararia uma coleta na hora, sem esperar horário nenhum.
# Os arquivos ficam aqui porque a explicação de TCC/FDA neles ainda vale se um dia
# precisarmos voltar — não porque o agendamento deva voltar.
if [ "${EMAUS_LAUNCHD_SIM:-}" != "1" ]; then
  echo "install.sh está desligado: a coleta roda no GitHub Actions às 06:13 (BRT)." >&2
  echo "Reativar agenda no Mac cria dois escritores em data/history/ e perde dado." >&2
  echo "Se você realmente precisa (ex.: o Actions caiu), rode:" >&2
  echo "    EMAUS_LAUNCHD_SIM=1 bash automation/install.sh" >&2
  echo "e DESATIVE o schedule de coleta-diaria.yml antes, para não ter os dois." >&2
  exit 1
fi
```

**Verificação do Step 1** — execute o script e confirme que ele recusa sem efeito:

```bash
cd <raiz do repositório>
bash automation/install.sh; echo "exit=$?"
```

Esperado: as cinco linhas da recusa e `exit=1`. **A saída não pode conter
`==> copiando scripts`** — se contiver, a guarda ficou no lugar errado (depois do
ponto em que o script já age).

### Step 2 — O aviso dentro dos dois plists

Quem abre um plist não vê o `install.sh`. Acrescente, em **cada** um dos dois arquivos,
um comentário XML logo depois da linha `<!DOCTYPE ...>` e antes de `<plist ...>`.

Em `automation/com.emaus.dashboard.daily.plist`:

```xml
<!-- ⛔ NÃO INSTALE. Desligado em 05/08/2026: a coleta roda no GitHub Actions
     (.github/workflows/coleta-diaria.yml, 06:13 BRT). Este plist tem RunAtLoad e
     agenda 06:30/12:00/20:00 — carregá-lo coleta na hora e cria um segundo escritor
     em data/history/*.jsonl, série acumulada e não regenerável. Ver automation/install.sh. -->
```

Em `automation/com.emaus.clientes.sync.plist`:

```xml
<!-- ⛔ NÃO INSTALE. Desligado em 05/08/2026 junto com o daily: roda
     sync_pedidos_rapido.py a cada 10 minutos no Mac. Ver automation/install.sh. -->
```

**Verificação do Step 2** — os plists precisam continuar sendo XML válido:

```bash
plutil -lint automation/com.emaus.dashboard.daily.plist automation/com.emaus.clientes.sync.plist
```

Esperado: `OK` para os dois. (`plutil` existe no macOS. Se você estiver em Linux e o
comando não existir, use `python3 -c "import plistlib,sys; [plistlib.load(open(p,'rb')) for p in sys.argv[1:]]; print('OK')" automation/*.plist` e reporte qual dos dois usou.)

### Step 3 — O aviso na direção de cópia da skill

`docs/painel-atualiza.SKILL.md` começa com este comentário (linhas 1–6):

```
<!-- ESPELHO. O arquivo que roda é ~/.claude/skills/painel-atualiza/SKILL.md.
     Esta cópia existe só para a skill ter histórico no git — ela já mudou
     em silêncio antes (29/07/2026: mandava publicar por `git add`, prática
     recusada desde o PR #10, e não havia diff para ninguém revisar).
     Ao editar a skill, copie de novo:
       cp ~/.claude/skills/painel-atualiza/SKILL.md docs/painel-atualiza.SKILL.md -->
```

Acrescente, **dentro do mesmo comentário**, antes do `-->` final:

```
     ⚠️ A cópia só vale NESTA direção. Copiar repo → instalada arrasta este
     comentário para o topo, empurra o frontmatter YAML para baixo da linha 1 e a
     skill perde nome e descrição (aconteceu em 05/08/2026). Para restaurar a
     instalada a partir daqui, pule este bloco:
       tail -n +8 docs/painel-atualiza.SKILL.md > ~/.claude/skills/painel-atualiza/SKILL.md
```

**Verificação do Step 3** — o comentário precisa continuar fechado e o frontmatter
precisa continuar começando exatamente onde o `tail -n +8` promete:

```bash
head -1 docs/painel-atualiza.SKILL.md
tail -n +8 docs/painel-atualiza.SKILL.md | head -1
```

Esperado: a primeira linha é a que abre `<!-- ESPELHO...`; a segunda saída é exatamente
`---`. **Se a segunda saída não for `---`**, o número de linhas do comentário mudou —
ajuste o `8` no texto que você acabou de escrever para o número correto e refaça a
conferência. Os dois têm que casar.

### Step 4 — O teste

Crie `collector/test_automacao_desligada.py`. Ele **executa o `install.sh` de verdade**
— não lê o arquivo procurando texto. Um teste que apenas procurasse a palavra "desligado"
no script passaria mesmo se a guarda estivesse depois do `mkdir`.

O teste precisa afirmar três coisas:

1. o script sai com código diferente de zero;
2. a saída menciona o GitHub Actions (a explicação chegou ao operador);
3. a saída **não** contém `copiando scripts` — ou seja, ele parou antes de agir.

A afirmação (3) é a que tem valor: sem ela, o teste passaria por acidente em qualquer
máquina onde `launchctl` não existe.

Siga a forma de `collector/test_ai_preserva.py`: funções `def test_*()`, `assert`, e o
bloco `if __name__ == "__main__":` no fim chamando cada uma e imprimindo o resultado.
O teste roda a partir de `collector/`, então o caminho até o script é `../automation/install.sh`
— resolva-o com `pathlib.Path(__file__).resolve().parent.parent`, não com caminho relativo
solto, porque o CI pode invocar de outro diretório.

Use `subprocess.run([...], capture_output=True, text=True)` e junte `stdout + stderr`
antes de conferir o texto: as mensagens da guarda vão para o stderr.

**Verificação do Step 4:**

```bash
cd collector && uv run test_automacao_desligada.py
```

Esperado: sai 0 e **imprime** algo (o CI reprova teste que sai 0 calado).

**Prova por mutação — obrigatória, não pule.** Um teste só vale se ficar vermelho quando
o defeito volta. Faça, nesta ordem:

1. Edite `automation/install.sh` e mova o bloco `if [ "${EMAUS_LAUNCHD_SIM:-}" ...` para
   **depois** da linha `echo "==> copiando scripts para $STATE_DIR"`.
2. Rode `cd collector && uv run test_automacao_desligada.py` — **tem que falhar**.
3. Desfaça a mudança (o bloco volta para logo depois de `set -euo pipefail`).
4. Rode de novo — tem que passar.

Relate no seu resumo final o que aconteceu no passo 2. **Se o teste passar com a guarda
no lugar errado, ele não está testando nada — PARE e reporte em vez de seguir.**

### Step 5 — O contador do CI

Em `.github/workflows/testes.yml`, encontre a guarda que confere a quantidade de arquivos
de teste (procure por `ne 18`) e mude para `19`.

**Verificação do Step 5:**

```bash
ls collector/test_*.py | wc -l
```

Esperado: `19`, e o número no workflow tem que ser esse mesmo.

---

## Critérios de pronto

Todos verificáveis por comando. Rode os cinco e cole a saída no seu relatório.

```bash
# 1) o install.sh recusa, e recusa ANTES de agir
bash automation/install.sh > /tmp/i.out 2>&1; echo "exit=$? (esperado 1)"
grep -q "Actions" /tmp/i.out && echo "explicou ✓"
grep -q "copiando scripts" /tmp/i.out && echo "FALHOU: agiu antes de recusar" || echo "não agiu ✓"

# 2) os plists continuam XML válido
plutil -lint automation/*.plist

# 3) o tail -n +8 da skill continua caindo no frontmatter
tail -n +8 docs/painel-atualiza.SKILL.md | head -1   # tem que ser exatamente ---

# 4) a suíte inteira passa
cd collector && for f in test_*.py; do uv run "$f" > /dev/null 2>&1 || echo "FALHOU $f"; done; echo "suíte ok"; cd ..

# 5) o contador do CI bate
ls collector/test_*.py | wc -l    # tem que ser 19, e igual ao número no testes.yml
```

E, fora dos comandos: o relatório precisa dizer **o que aconteceu na prova por mutação do
Step 4**.

---

## PARE e reporte — não improvise

- Se o número de testes que você encontrar no `testes.yml` **não** for 18.
- Se o teste **passar** com a guarda deslocada (Step 4, mutação) — o teste não serve.
- Se `tail -n +8` na skill **não** cair exatamente em `---`.
- Se qualquer arquivo fora da lista "no escopo" precisar mudar para os testes passarem.
- Se você se pegar prestes a rodar `launchctl`, `cp` para `~/Library/`, ou
  `EMAUS_LAUNCHD_SIM=1` — **nada neste plano pede isso.** Instalar a automação é
  exatamente o que ele existe para impedir.
- **Se algum critério de verificação deste plano não bater, desconfie do critério antes
  de mudar o código.** Quem escreveu este plano contou ocorrências de texto errado nove
  vezes no lote anterior, sempre esquecendo as que estão dentro dos próprios comentários
  que o plano manda colar. Reporte a divergência; **nunca** apague um comentário para
  fazer um número bater.

---

## Nota de manutenção

O que observar no futuro:

- **Se o Actions cair de novo** (já caiu em 04/08/2026, por billing), a saída é
  `EMAUS_LAUNCHD_SIM=1 bash automation/install.sh` — mas **desative o `schedule` do
  `coleta-diaria.yml` antes**, ou os dois escrevem no mesmo `data/history/`. A mensagem
  da guarda diz isso; mantenha-a dizendo.
- **Se `automation/` for apagado um dia**, leve junto a explicação de TCC/FDA que está no
  cabeçalho do `install.sh` e do `run_daily.sh` — ela é a razão de os scripts rodarem de
  `~/Library` e não do repositório, e não está escrita em nenhum outro lugar.
- **Este plano não desativa os `.disabled` em `~/Library/LaunchAgents/`** porque eles já
  estão desativados e ficam fora do repositório. Se um dia `launchctl list` voltar a
  mostrar algo com `emaus`, o caminho não foi este script — investigue como foi carregado.
