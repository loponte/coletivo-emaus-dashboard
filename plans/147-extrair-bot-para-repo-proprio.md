# Plano 147: Extrair o whatsapp-bot num repo próprio (histórico preservado) e removê-lo do monorepo

> **Este é um RUNBOOK de operador**, não um plano de executor-código. Envolve criar um
> repositório no GitHub, mover pastas, migrar estado de runtime (auth/data) e recarregar
> o launchd — ações que um executor automático não faz. Rode com o operador, passo a
> passo, confirmando cada verificação. **Nada aqui reescreve o histórico do monorepo**
> (o `subtree split` cria um branch; a remoção é um commit normal, reversível).

## Status

- **Priority**: P1 (o objetivo final da separação)
- **Effort**: L (operador-heavy)
- **Risk**: MED (mexe em launchd + move estado de runtime; mitigado por o bot estar DESLIGADO)
- **Depends on**: **145 e 146 mergeados** (paths por env + PII cortada) — pré-condição dura
- **Category**: migration / ops
- **Planned at**: commit `405a276`, 2026-07-23

## Why this matters

O `whatsapp-bot/` é uma folha do monorepo — nada em `web/`/`collector/`/`deploy/` depende
dele (grep reverso confirmou). Separá-lo dá ao bot um repo próprio, limpo, sem a PII da
loja no passado, e desamarra o painel do bot. Os 145/146 já deixaram o bot **independente
de localização** (paths por env) e **sem PII** (lê `vendas_por_sku.json`, não o
`clientes.sqlite`). Falta a extração física.

**Pré-condições (confirme antes de começar):**
```
git -C /Users/mac/Documents/Emaus/Dashboard log --oneline | grep -E "145|146"   # ambos mergeados
```
E o bot tem que estar **DESLIGADO** (é o estado atual: plist `.disabled`) —
`launchctl list | grep emaus.whatsapp` deve ser vazio.

## Decisões do operador (defina antes)

- **Local em disco do repo novo:** sugestão `~/Documents/Emaus/whatsapp-bot` (irmão do
  Dashboard, mesma máquina — os paths do collector continuam alcançáveis por caminho
  absoluto). Ajuste se preferir.
- **Repo no GitHub:** sugestão `loponte/emaus-whatsapp-bot`, **PRIVADO** (o `package.json`
  já se chama `emaus-whatsapp-bot`).

## Steps

### Passo 1 — Provar que o bot separado FUNCIONA antes de mover (validação em seco)

Ainda no monorepo, materialize os dados e prove que o bot sobe lendo por env (simulando
o repo separado). Materialize os 2 arquivos que o bot precisa (sem rede, derivando do
loja.json / clientes.sqlite existentes) OU rode o collector:
```
cd /Users/mac/Documents/Emaus/Dashboard/collector && /Users/mac/.local/bin/uv run collect.py --only-loja
ls -la ../web/data/loja_catalogo.json ../web/data/vendas_por_sku.json
```
Depois, um boot de fumaça do índice (sem abrir o WhatsApp) apontando os envs:
```
cd /Users/mac/Documents/Emaus/Dashboard/whatsapp-bot
BOT_LOJA_JSON="$PWD/../web/data/loja_catalogo.json" \
BOT_LOJA_CACHE="$PWD/../collector/data/loja_cache.json" \
BOT_VENDAS_JSON="$PWD/../web/data/vendas_por_sku.json" \
node -e "import('./src/catalogo_vivo.js').then(m=>{const fs=require('node:fs');const loja=JSON.parse(fs.readFileSync(process.env.BOT_LOJA_JSON));console.log('índice:', m.montarIndice(loja).index.length, 'peças')})"
```
Esperado: imprime um número de peças > 0.
> **STOP condition:** se falhar aqui, o problema é do 145/146, não da extração — PARE e
> reabra o plano correspondente.

### Passo 2 — Extrair o histórico do bot num branch (subtree split, num CLONE)

Faça num **clone descartável** pra nunca arriscar o monorepo:
```
cd /tmp && rm -rf dash-clone
git clone /Users/mac/Documents/Emaus/Dashboard dash-clone
cd dash-clone
git subtree split -P whatsapp-bot -b bot-only
git log --oneline bot-only | wc -l    # ~55 commits, só do bot, com whatsapp-bot/ na RAIZ
git ls-files bot-only | head           # src/…, package.json na raiz (sem o prefixo whatsapp-bot/)
```
Esperado: ~55 commits; os arquivos do bot na raiz do branch.
> `subtree split` NÃO toca o monorepo (só cria o branch `bot-only` no clone). Reversível.

### Passo 3 — Criar o repo no GitHub e publicar o histórico do bot

```
gh repo create loponte/emaus-whatsapp-bot --private --disable-wiki
cd /tmp/dash-clone
git push https://github.com/loponte/emaus-whatsapp-bot.git bot-only:main
```
Esperado: push cria `main` no repo novo com os 55 commits.

### Passo 4 — Clonar o repo novo no local final e configurar

```
cd ~/Documents/Emaus && git clone https://github.com/loponte/emaus-whatsapp-bot.git whatsapp-bot
cd whatsapp-bot
npm ci                        # ou npm install; usa o package-lock versionado
cp .env.example .env          # e PREENCHA .env com as chaves reais + paths (ver abaixo)
```
No `.env` (NUNCA commitado — o `.gitignore` do 145 cobre): preencha `LOJA_API_KEY`,
`LOJA_APP_KEY`, `BOT_ALLOWLIST`, e os 3 paths apontando pro monorepo na MESMA máquina:
```
BOT_LOJA_JSON=/Users/mac/Documents/Emaus/Dashboard/web/data/loja_catalogo.json
BOT_LOJA_CACHE=/Users/mac/Documents/Emaus/Dashboard/collector/data/loja_cache.json
BOT_VENDAS_JSON=/Users/mac/Documents/Emaus/Dashboard/web/data/vendas_por_sku.json
```
> As chaves da LI: pegue de `collector/.env` (as MESMAS `LOJA_API_KEY`/`LOJA_APP_KEY`).
> NÃO commite o `.env`. NÃO copie o `collector/.env` inteiro (tem ~20 segredos; o bot só
> precisa de 2).

**Verificação:** `node test/selfcheck.js` → exit 0 (o repo novo roda os testes sozinho).

### Passo 5 — Migrar o estado de runtime (conversas SIM, auth re-pareia)

O `data/` (conversas, opt-out — **LGPD**) e o `auth/` (sessão do WhatsApp) são gitignored
e ficam no monorepo. Traga o que importa:
```
# conversas + opt-out: PRESERVAR (LGPD — não perca o histórico nem os opt-outs)
cp -R /Users/mac/Documents/Emaus/Dashboard/whatsapp-bot/data ~/Documents/Emaus/whatsapp-bot/data
# auth/: NÃO copie a sessão atual — ela está corrompida (registered:false, ver re-pareamento
# pendente). Re-pareie no local NOVO, do zero (rm -rf auth && Terminal + QR). 1 pareamento só.
```
> **REGRA CRÍTICA:** nunca 2 instâncias no mesmo `auth/`. Garanta que a antiga está OFF
> (plist `.disabled`) antes de parear a nova.

### Passo 6 — launchd no local novo

Traga o template do plist e a doc pro repo novo, e ajuste o `WorkingDirectory`:
```
cp /Users/mac/Documents/Emaus/Dashboard/automation/com.emaus.whatsapp.bot.plist ~/Documents/Emaus/whatsapp-bot/
cp /Users/mac/Documents/Emaus/Dashboard/automation/bot-launchd.md ~/Documents/Emaus/whatsapp-bot/  # ou funda no README
```
Edite, no plist do repo novo, o `WorkingDirectory` (linha ~21) de
`/Users/mac/Documents/Emaus/Dashboard/whatsapp-bot` para `/Users/mac/Documents/Emaus/whatsapp-bot`.
Mantenha o PATH com `~/.local/bin` (o CLI `claude`). NÃO carregue ainda (o bot só liga
quando o operador pedir + após re-parear).

> O plist ATIVO em `~/Library/LaunchAgents/com.emaus.whatsapp.bot.plist.disabled` (do
> Dashboard) deve ser substituído pelo novo quando for religar — `launchctl unload` do
> antigo primeiro.

### Passo 7 — Remover o bot do monorepo (só DEPOIS de tudo acima validado)

No monorepo Dashboard:
```
cd /Users/mac/Documents/Emaus/Dashboard
git rm -r whatsapp-bot
git rm automation/com.emaus.whatsapp.bot.plist automation/bot-launchd.md
```
Confirme que nada do painel/collector quebra (nada depende do bot — já verificado):
```
grep -rl "whatsapp-bot" web/ collector/ deploy/ automation/ .github/ 2>/dev/null || echo "sem refs ao bot — seguro"
```
Commit + push:
```
git commit -m "chore: extrai o whatsapp-bot pra repo proprio (loponte/emaus-whatsapp-bot)

O bot virou repo autocontido, preservando os 55 commits (planos 071-144) via subtree
split. Nada no monorepo dependia dele (relacao era mao-unica). O collector segue gerando
loja_catalogo.json/loja_cache.json/vendas_por_sku.json que o bot le por caminho configuravel."
git push origin main
```
Esperado: `whatsapp-bot/` some do monorepo; painel/collector intactos.
> Reversível: se algo der errado, `git revert` do commit traz a pasta de volta (o
> histórico do bot no monorepo permanece até o revert; e o repo novo já é independente).

### Passo 8 — Limpar os backups de auth com PII do WhatsApp

Depois de validado, os `auth.bak-*` do monorepo (sessões antigas do WhatsApp = credencial)
não têm mais motivo:
```
ls -d /Users/mac/Documents/Emaus/Dashboard/whatsapp-bot* 2>/dev/null   # já foi com o git rm; confira sobras
# se sobrou algo em disco fora do git (gitignored), remova conscientemente.
```

## Out of scope — NÃO faça

- NÃO reescrever o histórico do monorepo (filter-repo/force-push) — a PII do painel é
  outro tema (plano 139, decisão adiada). Este plano só MOVE o bot, não purga o passado.
- NÃO copiar o `auth/` corrompido — re-parear no local novo.
- NÃO copiar `collector/.env` inteiro — só as 2 chaves da LI, no `.env` do bot.
- NÃO religar o bot sem o operador pedir + sem re-parear.

## STOP conditions

- Passo 1 (boot de fumaça) falhar → PARE, é do 145/146.
- `subtree split` não gerar ~55 commits → PARE e reporte.
- `gh repo create` falhar (auth/nome) → PARE.
- Selfcheck no repo novo falhar → PARE (não remova do monorepo).
- Qualquer dúvida sobre 2 instâncias no mesmo auth/ → PARE (risco de corromper credencial).

## Done criteria

1. Repo `loponte/emaus-whatsapp-bot` existe (privado) com ~55 commits e `main`.
2. `~/Documents/Emaus/whatsapp-bot` clonado, `npm ci` ok, `node test/selfcheck.js` exit 0.
3. `data/` (conversas/opt-out) migrado.
4. Plist novo com `WorkingDirectory` no local novo (ainda NÃO carregado).
5. `whatsapp-bot/` removido do monorepo; `grep -rl whatsapp-bot web/ collector/ deploy/` vazio; painel/collector intactos; commit pushado.
6. O collector do monorepo segue gerando os 3 arquivos que o bot lê.

## Maintenance notes

- **A dependência de dados vira explícita:** o repo do bot depende, em runtime, dos 3
  arquivos que o collector do Dashboard gera (mesma máquina, paths no `.env`). Se um dia o
  bot rodar em OUTRA máquina, ou o collector servir por HTTP (evolução futura, só pros
  PII-free), esses paths viram URLs — mas isso é outro passo.
- **Re-pareamento pendente:** o bot está sem sessão válida do WhatsApp (`registered:false`).
  Fazer o re-pareamento **no local novo** (Terminal + QR, removendo aparelhos antigos) —
  1 pareamento só, no destino final.
- **O collector NÃO muda de lugar** — fica no monorepo, gerando os dados. Só o CONSUMIDOR
  (bot) saiu.
