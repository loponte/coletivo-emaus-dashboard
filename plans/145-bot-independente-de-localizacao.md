# Plano 145: Deixar o bot independente de localização (paths por env + credencial própria + andaime de repo)

> **Executor instructions**: Siga passo a passo. Rode as verificações. STOP conditions
> valem. Ao terminar, atualize a linha em `plans/README.md`.
>
> **Passo 0 obrigatório:** `git merge main --no-edit` no worktree (nasce de
> `origin/main`, ~N commits atrás). `git log --oneline | grep 405a276` tem que achar.
> Conflito → STOP.
>
> **Ambiente do worktree:** `whatsapp-bot/node_modules` e `collector/data/loja_cache.json`
> não existem no worktree → symlink pro principal (gitignored, fora do diff):
> `ln -s /Users/mac/Documents/Emaus/Dashboard/whatsapp-bot/node_modules whatsapp-bot/node_modules`
> e `mkdir -p collector/data && ln -s /Users/mac/Documents/Emaus/Dashboard/collector/data/loja_cache.json collector/data/loja_cache.json`.
>
> **Testes:** `cd whatsapp-bot && node test/selfcheck.js` (Node 24, NÃO pytest).
> **NÃO rode o bot** (`node src/index.js` abre o WhatsApp).

## Status

- **Priority**: P1 (base da separação — planos 146 e 147 dependem deste)
- **Effort**: M
- **Risk**: LOW (env com fallback pro path atual → comportamento preservado no monorepo)
- **Depends on**: nenhum
- **Category**: architecture / migration
- **Planned at**: commit `405a276`, 2026-07-23

## Why this matters

O `whatsapp-bot/` vai virar um **repositório próprio** (planos 146/147), rodando local,
sempre só-leitura em relação ao painel. Hoje ele escapa do próprio diretório por 4
caminhos `../../` — 2 já são configuráveis por env (`BOT_CLIENTES_DB`, `LOJA_ENV`), mas
**2 são hardcoded** e o **boot morre** sem o primeiro:

- `web/data/loja_catalogo.json` (índice nome→id/sku + estoque) — `index.js:71`, `outlet.js:21`
- `collector/data/loja_cache.json` (coleção bloqueada) — `catalogo_vivo.js:46`

Fora do monorepo, `../../web/data` não existe → `index.js` faz `process.exit(1)`. Este
plano parametriza esses 2 paths por env (com **fallback pro path atual**, então nada
muda no monorepo), decopla a credencial da LI (o bot passa a ler as chaves do próprio
ambiente antes de cair no `collector/.env`), e cria o **andaime** que falta pra ser um
repo autocontido (README, `.gitignore` próprio, `.env.example`, `.nvmrc`).

Tudo é testável DENTRO do monorepo — a extração física é o plano 147.

## Current state

`whatsapp-bot/src/index.js:71`:
```js
const LOJA_JSON = path.join(import.meta.dirname, '..', '..', 'web', 'data', 'loja_catalogo.json');
```
`whatsapp-bot/src/outlet.js:21`:
```js
const LOJA_JSON = path.join(import.meta.dirname, '..', '..', 'web', 'data', 'loja_catalogo.json');
```
`whatsapp-bot/src/catalogo_vivo.js:45-46`:
```js
const CACHE_LOJA = new URL('../../collector/data/loja_cache.json', import.meta.url);
// usado em nomesBloqueados(): JSON.parse(fs.readFileSync(CACHE_LOJA, 'utf8')).catalog
```
`whatsapp-bot/src/loja_viva.js:8-20` (credencial — hoje SÓ do arquivo):
```js
const ENV_LOJA = process.env.LOJA_ENV ||
  path.join(import.meta.dirname, '..', '..', 'collector', '.env');
function lerCredencial() {
  try {
    const txt = fs.readFileSync(ENV_LOJA, 'utf8');
    const pega = k => txt.match(new RegExp(`^${k}=(.*)$`, 'm'))?.[1]?.trim().replace(/^["']|["']$/g, '');
    const api = pega('LOJA_API_KEY'), app = pega('LOJA_APP_KEY');
    if (!api) return null;
    return { Authorization: app ? `chave_api ${api} aplicacao ${app}` : `chave_api ${api}` };
  } catch { return null; }
}
```
> O bot já REMOVE `LOJA_API_KEY` do env do CLI filho (`conversa.js:318`), então ler a
> chave de `process.env` no bot é seguro e compatível.

Já configuráveis (NÃO mexer): `outlet.js:22` `BOT_CLIENTES_DB`, `loja_viva.js:8` `LOJA_ENV`.
`package.json` já existe (`emaus-whatsapp-bot`, `type: module`, `engines: node>=22`,
`package-lock.json` versionado). O `.gitignore` RAIZ cobre `whatsapp-bot/node_modules|auth*|data*|cli-workdir|.env|**/creds.json`.

## Steps

### Passo 1 — `BOT_LOJA_JSON` (as 2 consts hardcoded do catálogo)

Em `index.js:71` E `outlet.js:21`, troque (as duas idênticas):
```js
const LOJA_JSON = path.join(import.meta.dirname, '..', '..', 'web', 'data', 'loja_catalogo.json');
```
por:
```js
const LOJA_JSON = process.env.BOT_LOJA_JSON ||
  path.join(import.meta.dirname, '..', '..', 'web', 'data', 'loja_catalogo.json');   // env p/ repo separado; fallback = monorepo (145)
```

**Verificação:**
```
cd whatsapp-bot && node --check src/index.js && node --check src/outlet.js
grep -c "process.env.BOT_LOJA_JSON" src/index.js src/outlet.js   # 1 em cada
# funcional: env redireciona a leitura (const é lida no load, então setar ANTES do import)
BOT_LOJA_JSON=/naoexiste/x.json node -e "import('./src/outlet.js').then(m=>{try{m.comSku(['x'])}catch(e){console.log(/x\.json/.test(e.message)?'redirecionou':'FALHOU:'+e.message)}})"
```
Esperado: sintaxe ok; `1` e `1`; `redirecionou` (o erro cita o path do env, provando o override).

### Passo 2 — `BOT_LOJA_CACHE` (o cache da coleção bloqueada)

Em `catalogo_vivo.js:45-46`, troque:
```js
const CACHE_LOJA = new URL('../../collector/data/loja_cache.json', import.meta.url);
```
por:
```js
// env p/ repo separado; fallback = monorepo. fs.readFileSync aceita string OU URL. (145)
const CACHE_LOJA = process.env.BOT_LOJA_CACHE ||
  new URL('../../collector/data/loja_cache.json', import.meta.url);
```

**Verificação:**
```
cd whatsapp-bot && node --check src/catalogo_vivo.js
grep -c "process.env.BOT_LOJA_CACHE" src/catalogo_vivo.js   # 1
node test/selfcheck.js   # grupo 39 (ofertavel) ainda OK — o fallback lê o mesmo arquivo
```
Esperado: sintaxe ok; `1`; selfcheck exit 0 (o grupo 39 usa o loja_cache.json via fallback).

### Passo 3 — credencial: ler do próprio ambiente antes do arquivo

Em `loja_viva.js`, `lerCredencial()` — faça-a ler `process.env` PRIMEIRO (o `.env` do
bot, carregado por `--env-file-if-exists` no start) e só então cair no arquivo:
```js
function lerCredencial() {          // parse mínimo, SEM poluir process.env
  // 1) do próprio ambiente do bot (.env do bot no repo separado). O bot já limpa essas
  //    chaves do env do CLI filho (conversa.js), então lê-las aqui é seguro. (145)
  let api = process.env.LOJA_API_KEY, app = process.env.LOJA_APP_KEY;
  // 2) fallback: parsear o arquivo (LOJA_ENV → default collector/.env) — retrocompat no monorepo.
  if (!api) {
    try {
      const txt = fs.readFileSync(ENV_LOJA, 'utf8');
      const pega = k => txt.match(new RegExp(`^${k}=(.*)$`, 'm'))?.[1]?.trim().replace(/^["']|["']$/g, '');
      api = pega('LOJA_API_KEY'); app = pega('LOJA_APP_KEY');
    } catch { /* sem arquivo: fica no que veio do env */ }
  }
  if (!api) return null;
  return { Authorization: app ? `chave_api ${api} aplicacao ${app}` : `chave_api ${api}` };
}
```

**Verificação:**
```
cd whatsapp-bot && node --check src/loja_viva.js
node -e "process.env.LOJA_API_KEY='TESTE123'; process.env.LOJA_ENV='/naoexiste'; import('./src/loja_viva.js').then(m=>console.log(m.TEM_CRED?'leu-do-env':'FALHOU'))"
```
Esperado: sintaxe ok; `leu-do-env` (achou a chave no `process.env` mesmo sem arquivo).
> NÃO reproduza credencial real. `TESTE123` é fake de propósito.

### Passo 4 — andaime de repo autocontido

Crie, dentro de `whatsapp-bot/`:

**4a. `whatsapp-bot/.gitignore`** (o repo separado não herda mais o raiz):
```
node_modules/
auth*/
data*/
cli-workdir/
.env
**/creds.json
```

**4b. `whatsapp-bot/.nvmrc`**:
```
22
```

**4c. `whatsapp-bot/.env.example`** (documenta as env vars SEM valores reais):
```
# Credenciais da Loja Integrada (obrigatórias p/ preço/estoque/link ao vivo)
LOJA_API_KEY=
LOJA_APP_KEY=

# Allowlist de telefones autorizados a falar com o bot (separados por vírgula)
BOT_ALLOWLIST=

# Caminhos dos dados que o collector gera (no monorepo, na MESMA máquina).
# Aponte pros arquivos reais; sem eles o bot degrada (ou não sobe, no caso do catálogo).
BOT_LOJA_JSON=/Users/mac/Documents/Emaus/Dashboard/web/data/loja_catalogo.json
BOT_LOJA_CACHE=/Users/mac/Documents/Emaus/Dashboard/collector/data/loja_cache.json
BOT_CLIENTES_DB=/Users/mac/Documents/Emaus/Dashboard/collector/data/clientes.sqlite

# (opcionais — têm default no código) BOT_OUTLET_JANELA_DIAS, BOT_SITEMAP_URL, etc.
```

**4d. `whatsapp-bot/README.md`** — adapte de `automation/bot-launchd.md` (leia-o inteiro
primeiro). Deve cobrir, em português: (1) o que o bot é (SDR de WhatsApp, lê tudo ao
vivo, só-leitura em relação ao painel); (2) requisitos (Node ≥22, o CLI `claude` no PATH
logado no plano Max — é o motor de LLM, `conversa.js`); (3) `npm start` / `node test/selfcheck.js`;
(4) as env vars (aponte pro `.env.example`); (5) a REGRA que não pode quebrar: **nunca
2 instâncias no mesmo `auth/`** (corrompe a credencial do WhatsApp — ver histórico); (6)
launchd (o plist vem junto no plano 147).

**Verificação:**
```
cd whatsapp-bot
ls .gitignore .nvmrc .env.example README.md   # os 4 existem
grep -q "node_modules/" .gitignore && grep -q "auth" .gitignore && echo "gitignore ok"
grep -q "BOT_LOJA_JSON" .env.example && grep -q "LOJA_API_KEY" .env.example && echo "env.example ok"
# .env.example NÃO pode ter valor real de credencial (só a chave= vazia):
grep -E "^(LOJA_API_KEY|LOJA_APP_KEY)=." .env.example && echo "PERIGO: valor na .env.example" || echo "env.example sem segredo"
```
Esperado: os 4 arquivos; `gitignore ok`; `env.example ok`; `env.example sem segredo`.

> **STOP condition:** se qualquer valor real de credencial acabar no `.env.example` ou
> no README → PARE e reporte (nunca versionar segredo).

### Passo 5 — selfcheck completo (nada regrediu)

```
cd whatsapp-bot && node test/selfcheck.js
```
Esperado: exit 0, TODOS os grupos OK (os fallbacks preservam o comportamento no monorepo).

## Out of scope — NÃO toque

- `outlet.js` `vendasPorSku`/`CLIENTES_DB` — o corte de PII (clientes.sqlite → JSON) é o
  plano 146. Aqui `BOT_CLIENTES_DB` já é configurável; não mexer.
- `collector/` — o produtor dos dados não muda neste plano.
- O plist / a extração git / remover do monorepo — plano 147.
- `guarda.js`, `conversa.js` (fora o `lerCredencial` do loja_viva) — não tocar.

## STOP conditions

- `git merge main` conflitar → PARE.
- `node --check` falhar em qualquer módulo → PARE.
- Selfcheck regredir (grupo que passava antes quebrar) → PARE.
- Valor real de segredo aparecer em `.env.example`/README → PARE.

## Done criteria (verificáveis por comando)

1. `grep -c "process.env.BOT_LOJA_JSON" whatsapp-bot/src/index.js whatsapp-bot/src/outlet.js` → 1 e 1
2. `grep -c "process.env.BOT_LOJA_CACHE" whatsapp-bot/src/catalogo_vivo.js` → 1
3. `node -e "process.env.LOJA_API_KEY='X'; process.env.LOJA_ENV='/naoexiste'; import('./whatsapp-bot/src/loja_viva.js').then(m=>process.exit(m.TEM_CRED?0:1))"` → exit 0
4. Os 4 arquivos de andaime existem (`.gitignore`, `.nvmrc`, `.env.example`, `README.md`)
5. `.env.example` não contém valor real de credencial
6. `cd whatsapp-bot && node test/selfcheck.js` → exit 0, todos OK

## Test plan

As mudanças de path/credencial são provadas pelos checks funcionais dos Passos 1-3
(env redireciona a leitura) + o selfcheck que confirma que o fallback preserva o
comportamento no monorepo. O andaime é validado por existência + ausência de segredo.
Não há grupo novo no selfcheck (os overrides são load-time, difíceis de testar via
import estático — daí os checks standalone `node -e`).

## Maintenance notes

- Depois deste plano, o bot roda de qualquer pasta desde que as 3 env vars de path
  (`BOT_LOJA_JSON`, `BOT_LOJA_CACHE`, `BOT_CLIENTES_DB`) e as 2 de credencial
  (`LOJA_API_KEY`, `LOJA_APP_KEY`) estejam no ambiente. O `.env.example` é o contrato.
- O fallback pro path do monorepo continua valendo — no monorepo, sem env, nada muda.
- Se um path novo pro monorepo surgir no código do bot, ele também precisa de env var,
  senão reabre o acoplamento que o plano 147 vai cortar fisicamente.
