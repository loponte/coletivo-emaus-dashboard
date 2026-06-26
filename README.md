# Dashboard de Analytics — Instagram @coletivo_emaus

Painel local que transforma os dados orgânicos do Instagram (Instagram Graph API)
em 9 seções analíticas, com gráficos e texto gerado por IA. **Atualiza sozinho
todos os dias** via `launchd`.

> Fase atual: **somente Analytics**. A aba **Estoque (Bling)** já aparece na
> barra lateral como _“em breve”_ e será implementada depois.

---

## Como ver o dashboard

**Opção fácil:** dê um duplo-clique em **`abrir-dashboard.command`** (Finder).
Ele sobe um servidor local e abre o navegador.

**Pelo terminal:**
```bash
cd "/Users/mac/Documents/Emaus/Estrutura/dashboard"
python3 -m http.server 8099 --directory web
# abra http://localhost:8099/index.html
```
> Sirva a pasta `web/` (que contém `index.html` e `data/dashboard.json`).

---

## Como funciona

```
Instagram Graph API ──► collector (Python) ──► data/dashboard.json ──► web/ (HTML+Chart.js)
                              │
                              └─ Gemini gera as seções 7, 8 e 9
```

- **Fonte de dados:** Instagram Graph API (`graph.instagram.com`), token `IGAA…`.
  As credenciais são **reaproveitadas** de `../claude-instagram/.env` (não há cópia).
- **IA das seções 7-9:** `GEMINI_API_KEY` de `../../Site/_tools/.env`
  (modelo `gemini-2.5-flash`). Se a IA falhar, o painel mostra um _fallback_
  factual em vez de inventar.

### Estrutura
```
dashboard/
├── abrir-dashboard.command     # duplo-clique p/ visualizar
├── collector/                  # pipeline Python (uv)
│   ├── ig_api.py  collect.py  analyze.py  gemini.py  pyproject.toml
├── data/
│   ├── history/*.jsonl         # snapshots diários (persistidos entre runs)
│   └── cache/media_insights.json
├── web/                        # ← pasta SERVIDA (Cloudflare Pages output dir)
│   ├── index.html  app.js
│   └── data/dashboard.json     # ARTEFATO PÚBLICO (único lido pelo front-end)
├── .github/workflows/daily.yml # atualização diária na nuvem (GitHub Actions)
└── automation/  run_daily.sh  com.emaus.dashboard.daily.plist  # (modo local, legado)
```

---

## Rodar a coleta manualmente

```bash
cd collector
uv run collect.py            # coleta completa (com IA)
uv run collect.py --no-ai    # pula o Gemini
```

---

## Deploy privado (Cloudflare Pages + Access) — modo atual

O dashboard é hospedado de forma **privada e acessível de qualquer lugar**:

```
Claude (Mac) edita o código ──git push──► GitHub (repo PRIVADO)
                                            ├─ Actions (cron diário) coleta com secrets,
                                            │   renova o token e commita web/data/dashboard.json
                                            └─ Cloudflare Pages publica a pasta web/
                                                  └─ Cloudflare Access exige login (2 e-mails) antes de servir
```

**Por que não GitHub Pages:** Pages de repo privado é público por URL (fora do
Enterprise) e login em site estático é contornável (o JSON é baixável direto).
O Cloudflare **Access** exige autenticação na borda, antes de servir qualquer arquivo.

### Atualização diária (GitHub Actions)
`.github/workflows/daily.yml` roda ~06:30 BRT (e via *Run workflow* manual). Lê os
**secrets** do repo, roda o coletor, renova o token e commita o `dashboard.json`
(o Cloudflare reimplanta no push). Secrets necessários:
`INSTAGRAM_ACCESS_TOKEN`, `INSTAGRAM_BUSINESS_ID`, `META_API_VERSION`,
`GEMINI_API_KEY` e (opcional, p/ renovar o token sozinho) `GH_PAT`.

### Acesso (Cloudflare Access)
Allowlist de e-mails (login por **código enviado ao e-mail**):
`loponteoficial@gmail.com`, `contato@coletivoemaus.com`. As senhas não são usadas
nesse modelo — a posse do e-mail é a autenticação.

### Segurança
- Repo **privado**; nenhum segredo no código (credenciais só em secrets / `.env`
  local fora do repo). `.gitignore` bloqueia `.env`, `.venv`, cache e logs.
- O `dashboard.json` (dados de negócio) só é servido **atrás do Access**.

### Modo local (legado — launchd)
O `automation/` ainda funciona para rodar localmente, mas com o deploy na nuvem o
launchd deve ficar **desligado** (evita commits divergentes):
```bash
launchctl unload ~/Library/LaunchAgents/com.emaus.dashboard.daily.plist
```

---

## Evolução de seguidores e taxa de crescimento

A curva de seguidores é **reconstruída retroativamente** (até ~90 dias) a partir
do `follower_count` da API (novos seguidores/dia, consultado com `since`/`until`),
ancorada no total atual. A partir daí, os **snapshots diários próprios** medem com
precisão e **têm precedência** sobre a reconstrução. Daí saem a taxa de
crescimento (% ao mês), novos/30d, novos/7d e a tendência de curto prazo.

> Ressalva honesta: a reconstrução histórica é uma **estimativa** (o
> `follower_count` conta novos follows e pode não descontar perfeitamente os
> unfollows). As medições diárias são exatas.

## Lacunas de dados (honestas, sem especular)

- **Benchmarks de mercado** não existem na API orgânica — usamos a **média
  histórica da própria conta** como referência interna.
- **“Impressões” = `views`** (a métrica `impressions` foi descontinuada pela Meta).
- **Views por dia** não vêm em série na API (só agregado) — usamos views por post
  e o total diário da conta.

---

## Refinar as seções de IA com o Claude (sob demanda)

Além da geração diária via Gemini, você pode pedir ao Claude para reescrever as
seções 7-9 com base nos números já calculados:

> “Releia `dashboard/data/dashboard.json`, analise a janela de 30 dias e
> reescreva o diagnóstico, as recomendações e os roteiros — sobrescreva os
> campos em `ai` mantendo o mesmo formato.”

---

## Notas técnicas

- Conta: **@coletivo_emaus** · ~270k seguidores · ~7,4k posts.
- A coleta de insights é limitada a uma **janela de 90 dias** + **cache
  incremental** por post (evita reprocessar milhares de posts por dia).
- O Tailwind é carregado via CDN (ok para uso local; para publicar online,
  troque por um build do Tailwind).
- As URLs de thumbnail do Instagram expiram — por isso o `dashboard.json` é
  regenerado diariamente com URLs novas.
```
