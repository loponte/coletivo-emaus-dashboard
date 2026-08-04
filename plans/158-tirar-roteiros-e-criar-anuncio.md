# Plan 158: Ocultar Roteiros no Orgânico e REMOVER Criar anúncio (inclusive o endpoint que escreve na Meta)

> **Executor instructions**: siga passo a passo, rode toda verificação, pare nas
> "STOP conditions". Ao terminar, atualize a linha deste plano em `plans/README.md`.
>
> **Drift check (rode primeiro)**:
> `git diff --stat adf6a29..HEAD -- web/index.php web/app-organico.js web/app-anuncios.js web/api/ads_publish.php`
> Divergência com "Current state" = STOP.

## Status

- **Priority**: P2
- **Effort**: S
- **Risk**: LOW no Orgânico · MED nos Anúncios (some um endpoint de escrita)
- **Depends on**: nenhum
- **Category**: direction / security (limpeza de endpoint órfão)
- **Planned at**: commit `adf6a29`, 2026-08-03

## Why this matters

Duas seções deixaram de servir e o operador pediu para tirar. **Com verbos
diferentes, e a diferença é o plano inteiro**:

- **Roteiros (Orgânico) → "ocultar"**. O texto é escrito pelo Claude e pode ser
  editado à mão; `collect.py` tem um mecanismo dedicado só para não perdê-lo
  (`_roteiros_author`). E `web/data/dashboard.json` é **gitignored** — não há
  cópia no git. Já houve um incidente em que texto de IA do painel foi apagado
  por um fallback e não voltou. Então: some da tela, **continua sendo gerado e
  guardado**. Reverter é uma linha.
- **Criar anúncio (Anúncios) → "remover"**. Aqui não há texto autoral a
  preservar, e há o oposto de um motivo para hesitar: por trás da seção existe
  `web/api/ads_publish.php`, um endpoint autenticado que **cria campanha, adset e
  anúncio na conta de anúncios paga da Meta** via Graph API. Tirar só o botão
  deixaria esse endpoint no ar sem nenhuma tela apontando para ele — a pior
  categoria de código: escreve em sistema externo, custa dinheiro, e ninguém
  lembra que existe. Sai a seção **e** sai o endpoint.

## Current state

### Roteiros — Orgânico

- `web/app-organico.js:16` — entrada no menu de seções:
  ```js
    ['sec-scripts', 'Roteiros', 'clapperboard'],
  ```
- `web/index.php:309-315` — a seção:
  ```html
  <section id="sec-scripts" class="scroll-mt-24 space-y-4">
    <div class="flex items-center gap-2">
      <i data-lucide="clapperboard" class="w-5 h-5 text-brand-cyan"></i>
      <h2 class="font-display text-lg font-semibold text-white">10 · Roteiros — no padrão dos melhores vídeos de mensagem</h2>
    </div>
    <div class="space-y-5" id="scripts"></div>
  </section>
  ```
- `web/app-organico.js:196-223` — a renderização, que lê `ai.roteiros`.

O dado a **preservar** vive em `collector/collect.py`:
```python
716:    "organico": {"por_janela", "roteiros", "retencao_video"},
765:            # mesma regra de main(): roteiros autorais do Claude não são perdidos se a
766:            if prev_ai.get("_roteiros_author") == "claude" and not ai.get("roteiros"):
767:                ai["roteiros"] = prev_ai.get("roteiros")
786:    ap.add_argument("--refresh-roteiros", …)
```

### Criar anúncio — Anúncios

- `web/app-anuncios.js:16` — entrada no menu:
  ```js
    ['sec-ads-script', 'Criar anúncio', 'megaphone'],
  ```
- `web/app-anuncios.js:157-162` — a seção (montada em JS, não no `.php`):
  ```js
      <section id="sec-ads-script" class="scroll-mt-24 space-y-4">
        <div class="flex items-center gap-2">
          <i data-lucide="megaphone" class="w-5 h-5 text-brand-violet"></i>
          <h2 class="font-display text-lg font-semibold text-white">9 · Criar anúncio</h2>
        </div>
        …<div id="ads-create" …>
      </section>
  ```
- `web/app-anuncios.js:249` — a chamada `renderCriarAnuncio();`
- `web/app-anuncios.js:501-665` — o bloco inteiro: `adWinner`, `adVideoCandidate`,
  `renderCriarAnuncio`, `acCard`, `acEmpty`, `ensureAdModal`, `metaStructureHTML`,
  `showAdStructure` e o estado `AD_DRAFT`.
- `web/app-anuncios.js:653` — a única chamada ao endpoint:
  ```js
    fetch('api/ads_publish.php', { method: 'POST', … })
  ```
- `web/api/ads_publish.php` (6.972 bytes) — endpoint de escrita. Cabeçalho real:
  ```php
  /* api/ads_publish.php — cria anúncio no Meta a partir do painel (Plan 018).
     GUARDRAILS (inegociáveis):
     - SEMPRE status=PAUSED em campaign/adset/ad. Nunca ACTIVE.
     - 'live' só executa as chamadas Graph se o body trouxer live=1 E houver token no servidor.
     - Token só server-side (CFG META_ADS_TOKEN ou env ADS_ACCESS_TOKEN). Nunca exposto ao JS. */
  ```
  Ele valida sessão (`current_user`), papel (`role_can($u['role'], 'anuncios')`) e
  CSRF, e usa `curl` contra `https://graph.facebook.com/v21.0`. Os ids da conta e
  da página estão em constante no arquivo (`AD_ACCOUNT`, `PAGE_ID`) — **não são
  segredo, mas não os reproduza em commit message nem em issue**; o token de fato
  fica em `painel-config.php`, fora do repo.

### Convenção do repo a respeitar

- Página `.php` = shell; conteúdo por JS. O Orgânico é a exceção: as seções são
  HTML estático no `index.php` e o JS só preenche.
- `NAV` / `ADS_NAV` alimentam **duas** coisas: o menu lateral de seções
  (`buildNav`/`buildSectionNav`) e o scroll-spy (`setupScrollSpy`/`setupSpy`, que
  faz `ADS_NAV.forEach(([id]) => obs.observe($(id)))`). Tirar um item do array
  resolve os dois — mas **só se a seção também sair do DOM**, senão o spy deixa
  de acompanhar uma seção que continua visível.

## Commands you will need

| Purpose | Command | Expected |
|---|---|---|
| Sintaxe JS | `for f in web/app-*.js; do node --check "$f" \|\| echo "FALHOU $f"; done` | sem "FALHOU" |
| Sintaxe PHP | `for f in web/*.php web/api/*.php; do php -l "$f" >/dev/null \|\| echo "FALHOU $f"; done` | sem "FALHOU" |
| Servidor local | `php -S localhost:8899 -t web` | serve |

## Scope

**In scope**:
- `web/index.php` (remover a seção 10)
- `web/app-organico.js` (remover do NAV e o render)
- `web/app-anuncios.js` (remover do ADS_NAV, a seção, o render e o bloco 501-665)
- `web/api/ads_publish.php` (**apagar o arquivo**)
- `README.md` (a linha que descreve "roteiros" como saída da IA)

**Out of scope**:
- `collector/collect.py`, `collector/analyze.py`, `collector/llm.py` — a geração
  de `ai.roteiros` **continua**. Não toque. Ver "Why this matters".
- `collector/ads_analyze.py` e as chaves `sugestao_anuncio` / `roteiro_anuncio`
  do `ads.json` — elas alimentam a seção **8 · Recomendações**, que fica. Só a
  seção 9 sai.
- `web/data/*.json` — não edite artefato à mão.
- Qualquer outra seção do Orgânico ou dos Anúncios.
- A numeração das seções restantes ("1 ·" … "9 ·"). Renumerar é churn: os títulos
  são texto solto e ninguém navega por número. Mantenha os números como estão,
  com um buraco no fim — é o menor diff e não confunde ninguém.

## Git workflow

- Branch: `advisor/158-tirar-roteiros-e-criar-anuncio`
- **Dois commits separados**, de propósito: um por seção. Se um dia o operador
  quiser Roteiros de volta, o revert é limpo.
  - `Ocultar a seção Roteiros do Orgânico (a geração continua)`
  - `Remover Criar anúncio e o endpoint ads_publish.php`

## Steps

### Step 1: Ocultar Roteiros no Orgânico

1. Em `web/app-organico.js`, apague a linha 16 do array `NAV`:
   ```js
     ['sec-scripts', 'Roteiros', 'clapperboard'],
   ```
   e deixe no lugar o comentário:
   ```js
     // Plano 158: 'Roteiros' saiu da tela por decisão do operador (2026-08-03).
     // A GERAÇÃO continua no collector — `ai.roteiros` segue no dashboard.json e
     // collect.py preserva os roteiros autorais do Claude (_roteiros_author).
     // Para trazer de volta: descomente a linha abaixo e a <section id="sec-scripts">
     // em index.php. Nada precisa ser regerado.
     // ['sec-scripts', 'Roteiros', 'clapperboard'],
   ```
2. Em `web/index.php`, apague a `<section id="sec-scripts">` inteira
   (linhas ~309-315), incluindo o `<div id="scripts">`.
3. Em `web/app-organico.js:196-223`, na função que renderiza, envolva o trecho de
   roteiros numa guarda em vez de apagá-lo:
   ```js
     // Plano 158: sem o alvo no DOM, nada a fazer. A guarda é o que permite
     // devolver a seção mexendo só no HTML.
     const alvoRoteiros = $('scripts');
     if (alvoRoteiros) {
       alvoRoteiros.innerHTML = '';
       (ai.roteiros || []).forEach((r, i) => { /* … código atual, sem mudanças … */ });
     }
   ```
   Confirme lendo o arquivo qual é a extensão exata do bloco — ele começa em
   `$('scripts').innerHTML = '';` e termina no fechamento do `forEach`.

**Verify**: `node --check web/app-organico.js` → exit 0
**Verify**: `php -l web/index.php` → `No syntax errors detected`
**Verify**: `grep -n "sec-scripts" web/index.php` → sem resultado
**Verify (navegador)**: `index.php` → o menu lateral vai de "Visão geral" até
"Recomendações", **sem** "Roteiros"; a página rola até o fim sem seção vazia; o
console fica limpo; o scroll-spy marca a seção certa ao rolar.
**Verify (dado intacto)**:
`python3 -c "import json;d=json.load(open('web/data/dashboard.json'));print(len(d.get('ai',{}).get('roteiros') or []))"`
→ o mesmo número de antes da mudança (anote os dois no PR).

### Step 2: Remover Criar anúncio da tela de Anúncios

Em `web/app-anuncios.js`:

1. Apague a linha 16 do `ADS_NAV`:
   ```js
     ['sec-ads-script', 'Criar anúncio', 'megaphone'],
   ```
2. Apague a `<section id="sec-ads-script">` do template de scaffold
   (linhas ~157-162) — a seção inteira, incluindo `<div id="ads-create">`.
3. Apague a chamada `renderCriarAnuncio();` (linha ~249).
4. Apague o bloco `// ---------- 9 · criar anúncio (Plan 018) ----------`
   (linha ~501) até o fim de `showAdStructure()` (linha ~665, imediatamente antes
   de `// ---------- nav / spy ----------`). Isso inclui: `adWinner`,
   `adVideoCandidate`, `renderCriarAnuncio`, `acCard`, `acEmpty`,
   `ensureAdModal`, `metaStructureHTML`, `showAdStructure` e a variável de estado
   `AD_DRAFT`.
5. Atualize o comentário do topo do arquivo (linhas 4-6), que descreve 9 seções:
   ```js
   /* app-anuncios.js — página Anúncios (Meta Ads).
      Depende de app-shared.js. Lê data/ads.json.
      8 seções: (1) visão geral · (2) performance por campanha · (3) criativos ·
      (4) retenção de vídeo · (5) público-alvo · (6) orgânico→anúncio ·
      (7) diagnóstico · (8) recomendações.
      A 9ª ("Criar anúncio", Plan 018) saiu no plano 158 junto com
      api/ads_publish.php — o painel não escreve mais na Meta. */
   ```

**Verify**: `node --check web/app-anuncios.js` → exit 0
**Verify**: `grep -n "AD_DRAFT\|renderCriarAnuncio\|ads-create\|sec-ads-script\|ensureAdModal\|showAdStructure\|metaStructureHTML\|adWinner\|adVideoCandidate\|acCard\|acEmpty" web/app-anuncios.js` → **sem resultado**

> Se algum desses nomes ainda aparecer, ou sobrou código morto, ou uma função
> removida ainda é chamada de outro lugar. As duas coisas são erro — resolva
> antes de seguir.

**Verify (navegador)**: `anuncios.php` → o menu lateral tem 8 itens, terminando
em "Recomendações"; a página rola até o fim; **console sem `ReferenceError`**
(este passo remove funções, e é exatamente o cenário em que `node --check` passa
e o navegador quebra).

### Step 3: Apagar o endpoint `api/ads_publish.php`

1. Confirme que **nada** mais o chama:
   ```
   grep -rn "ads_publish" web/ collector/ deploy/ automation/ README.md
   ```
   Deve sobrar no máximo menção em `plans/` (documentação histórica, tudo bem).
2. `git rm web/api/ads_publish.php`
3. Confira se `painel-config.php` guarda uma credencial que só esse endpoint
   usava. Procure por `META_ADS_TOKEN` / `ADS_ACCESS_TOKEN`:
   ```
   grep -rn "META_ADS_TOKEN\|ADS_ACCESS_TOKEN" web/ collector/ .painel-config.prod.php web/config.sample.php
   ```
   - Se **só** `ads_publish.php` usava, a chave ficou órfã. **Não a apague você**:
     escreva no PR que ela pode ser removida do `painel-config.php` de produção e
     **rotacionada** na Meta, e deixe a decisão com o operador (mexer no config de
     produção não é passo de front).
   - Se o collector também usa (`collector/ads_api.py` lê a própria credencial de
     `collector/.env`, que é outra), não há nada a fazer.
   - **Nunca escreva o valor do token** em commit, PR ou issue — só o nome da
     chave e o arquivo.

**Verify**: `grep -rn "ads_publish" web/ collector/ deploy/ automation/` → sem resultado
**Verify**: `test ! -f web/api/ads_publish.php && echo removido` → `removido`
**Verify**: `for f in web/api/*.php; do php -l "$f" >/dev/null || echo "FALHOU $f"; done` → vazio
**Verify (produção, depois do deploy)**: `curl -s -o /dev/null -w "%{http_code}"
https://painelemaus.site/api/ads_publish.php` → `404`
> Só faz sentido depois de o operador publicar. Registre no PR como pendência de
> deploy, não tente publicar por conta própria. **`deploy-manual.sh` usa
> espelhamento — confirme que ele APAGA arquivo removido no destino; se ele só
> copia, o endpoint continua vivo no servidor mesmo saindo do repo.** Isso é uma
> STOP condition.

### Step 4: Atualizar o README

Em `README.md`, a linha da tabela "quem mantém o painel atualizado":

```
| diagnóstico, recomendações, roteiros | skill `painel-atualiza` … | **sim** |
```

Troque para:

```
| diagnóstico, recomendações | skill `painel-atualiza` … | **sim** |
```

E acrescente logo abaixo da tabela:

```
> Os **roteiros** continuam sendo gerados e guardados em `dashboard.json`
> (`ai.roteiros`), mas saíram da tela em 03/08/2026 — ver `plans/158`.
> `dashboard.json` é gitignored: apagar a geração destruiria o texto autoral
> sem cópia de segurança.
```

**Verify**: `grep -n "roteiros" README.md` → só a nota nova

## Test plan

Não há suíte de front. A rede é:

1. `node --check` / `php -l`.
2. Os `grep` de código morto do Passo 2 e do Passo 3 — são o teste de verdade
   deste plano (remoção incompleta é o modo de falha típico).
3. **Navegador** em `index.php` e `anuncios.php`, rolando a página inteira, com o
   console aberto. Registre no PR: "0 erros no console em ambas".
4. **Regressão de dado**: o `len(ai.roteiros)` do `dashboard.json` antes e depois
   (Passo 1) — deve ser o mesmo número.

## Done criteria

- [ ] `grep -rn "sec-scripts" web/*.php web/app-*.js` → só o comentário comentado em `app-organico.js`
- [ ] `grep -rn "sec-ads-script\|AD_DRAFT\|renderCriarAnuncio\|ads_publish" web/` → sem resultado
- [ ] `test ! -f web/api/ads_publish.php`
- [ ] `for f in web/app-*.js; do node --check "$f" || echo F; done` → vazio
- [ ] `for f in web/*.php web/api/*.php; do php -l "$f" >/dev/null || echo F; done` → vazio
- [ ] `ai.roteiros` do `dashboard.json` com o mesmo comprimento de antes
- [ ] Console limpo em `index.php` e `anuncios.php` (registrado no PR)
- [ ] README atualizado
- [ ] Dois commits separados (Roteiros / Criar anúncio)
- [ ] `plans/README.md` atualizado

## STOP conditions

Pare e reporte se:

- `deploy/deploy-manual.sh` **não** apagar no servidor os arquivos removidos do
  repo. Nesse caso `ads_publish.php` continua no ar em produção depois do deploy,
  e o plano não cumpriu o que promete. Reporte — a remoção no servidor é ação do
  operador via SFTP, não sua.
- Alguma outra tela chamar `api/ads_publish.php` (o `grep` do Passo 3 achar algo
  fora de `app-anuncios.js`).
- Remover o bloco 501-665 quebrar alguma função das seções 1-8 (o `grep` do
  Passo 2 achar uma chamada remanescente). Não recrie a função removida:
  **reporte qual seção depende dela** — isso significa que o bloco tinha um
  helper compartilhado que o plano não previu.
- `collect.py` ou `analyze.py` precisar mudar para a tela ficar consistente. Não
  precisa, e mexer lá apaga texto sem backup.
- Os trechos de "Current state" não baterem com os arquivos.

## Maintenance notes

- **Como devolver Roteiros**: descomentar a linha no `NAV` de `app-organico.js` e
  recolocar a `<section id="sec-scripts">` em `index.php`. Nada precisa ser
  regerado — a guarda do Passo 1.3 já espera o alvo aparecer. Foi desenhado
  assim de propósito: o operador disse "ocultar", não "apagar".
- **Criar anúncio não volta assim.** Voltar significa reescrever o endpoint e
  reconceder o escopo de escrita na Meta. Se um dia for pedido, comece do
  histórico: `git log --all -- web/api/ads_publish.php`.
- **O que o revisor deve olhar**: (1) que `collector/` não foi tocado; (2) que o
  `grep` de nomes mortos volta vazio — sobrar `acCard` sem `renderCriarAnuncio`
  é dívida silenciosa; (3) que o token órfão foi **reportado**, não removido às
  escondidas nem exposto.
- **Pendência deixada para o operador** (escreva no PR): remover
  `META_ADS_TOKEN` do `painel-config.php` de produção e rotacioná-lo na Meta, se
  o `grep` do Passo 3 mostrar que ele ficou sem consumidor.
