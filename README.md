# Painel Emaús — analytics @coletivo_emaus + Meta Ads + Loja Integrada

Painel **PHP** publicado em **painelemaus.site** (HostGator). Um **coletor Python**
puxa os dados (Instagram Graph API, Meta Ads, Loja Integrada), gera os JSONs e
grava texto analítico por **IA (Claude)**. O coletor roda **sozinho, uma vez por
dia (06:13 BRT)** pelo GitHub Actions (`coleta-diaria.yml`).

Módulos (páginas): **Orgânico** (`index.php`), **Anúncios** (`anuncios.php`),
**Loja Integrada** (`loja.php`), **Gestão da loja** (`gestao.php`), **Ficha
Técnica** (`ficha.php`), **Studio** (`studio.php`), **Admin** (`admin.php`).
Login por **código no e-mail (OTP) + papéis (RBAC)**.

---

## Como ver

- **Produção:** https://painelemaus.site (login por e-mail → código OTP).
- **Local (dev):** é PHP, então precisa do servidor do PHP (não serve como
  estático) e de um `painel-config.php` acima do docroot:
  ```bash
  cd "/Users/mac/Documents/Emaus/Dashboard"
  php -S localhost:8100 -t web        # requer painel-config.php configurado
  # abra http://localhost:8100/index.php
  ```
  > `abrir-dashboard.command` é **legado** (subia um servidor estático + `index.html`
  > da versão single-page antiga). Não serve mais para o painel PHP.

---

## Como funciona

```
Instagram Graph API ┐
Meta Ads API        ├─► coletor (Python, uv) ─► web/data/*.json ─► páginas PHP (web/) ─► painelemaus.site
Loja Integrada API  ┘         │
                              └─ Claude gera as seções de IA (diagnóstico, recomendações, roteiros)
```

- **Fontes de dados:** Instagram Graph API, Meta Marketing API (Ads) e Loja
  Integrada. As credenciais do IG são **reaproveitadas** de `../claude-instagram/.env`;
  Ads e Loja têm as próprias em `collector/.env`.
- **IA:** **Claude é o provedor ÚNICO** (`collector/llm.py`), via `ANTHROPIC_API_KEY`,
  modelo `claude-sonnet-4-6` (`CLAUDE_MODEL`). **Gemini foi removido** (nada mais o
  usa; o caminho de fallback existe desligado). Se a IA falhar, o painel mostra um
  _fallback_ factual em vez de inventar.

### Estrutura
```
dashboard/                       # repositório git próprio (deploy pra HostGator)
├── collector/                   # pipeline Python (uv)
│   ├── ig_api.py  collect.py  analyze.py        # Instagram orgânico
│   ├── ads_api.py  ads_analyze.py               # Meta Ads
│   ├── loja_api.py  loja_analyze.py             # Loja Integrada
│   ├── llm.py                                    # IA (Claude único)
│   ├── (o código da migração LI→Shopify saiu no plano 198; a decisão e o
│   │    scaffold ficam em shopify-app/README.md — migração PARADA em 28/07/2026)
│   └── .env  pyproject.toml
├── shopify-app/                 # ⛔ scaffold da migração LI→Shopify — PARADA em 28/07,
│                                #    NÃO alimenta o painel nem o bot (leia o README de lá)
├── web/                         # ← pasta SERVIDA (docroot na HostGator = public_html/)
│   ├── home.php (raiz: redireciona p/ a home do papel) index.php anuncios.php loja.php gestao.php ficha.php studio.php admin.php login.php
│   ├── inc/                     # bootstrap, auth (sessão/OTP/CSRF), db, roles, guard
│   ├── api/                     # endpoints (ficha.php, loja proxy, logout, etc.)
│   ├── assets/  app-*.js  theme.css
│   └── data/                    # dashboard.json · loja.json · ads.json — NÃO são públicos:
│                                #   web/.htaccess bloqueia ^data/ (loja.json tem nome,
│                                #   e-mail e CEP por pedido). Quem serve é api/data.php,
│                                #   com checagem de papel.
├── .painel-config.php           # config DEV (gitignored)
├── .painel-config.prod.php      # config PROD (vai pra painel-config.php acima do docroot)
├── .github/workflows/           # 6 workflows
│   ├── deploy.yml               # sobe web/ pra HostGator em todo push que toca web/**
│   ├── coleta-diaria.yml        # coleta + publica os JSON, 06:13 BRT
│   ├── testes.yml               # testes do collector + os scripts shell de deploy/
│   ├── sync-config.yml          # aplica segredos no painel-config.php do servidor
│   ├── update-session-config.yml
│   └── diag-server.yml          # diagnóstico do servidor por SFTP
└── DEPLOY-AUTH.md               # notas de deploy da camada de auth
```

---

## Rodar a coleta manualmente

```bash
cd collector
uv run collect.py            # coleta os números (a IA NÃO roda: IA_VIA_API é off por
                             # padrão — o texto vem da skill painel-atualiza)
uv run collect.py --no-ai    # idem, explicitando que não há IA no caminho
uv run test_provider.py      # confere que o provedor é Claude e que IA_VIA_API está off
```

---

## Deploy (HostGator)

> **O GitHub Actions é o caminho normal de deploy e de coleta desde 04-05/08/2026.**
> O bloqueio por billing que durou de ~10/07 a 04/08 foi resolvido.
>
> - **Código**: todo push no `main` que toca `web/**` dispara o `deploy.yml`, que
>   ANTES de publicar roda um gate de sintaxe (`php -l` em todo `.php` de web/ e
>   `node --check` nos `.js`) — falhar no gate significa não publicar — e só então
>   espelha `web/` para `public_html/` (exceto `data/`).
> - **Dado**: `coleta-diaria.yml` roda às 06:13 (BRT), coleta e publica pelo
>   `deploy/deploy-data.sh`.
>
> Os scripts de `deploy/` continuam existindo para publicação manual sob demanda:
> **dado** = `./deploy/deploy-data.sh`, **código** = `./deploy/deploy-manual.sh`.
>
> ⚠️ **Não rode `collect.py` no Mac no mesmo dia em que o CI rodou**: os dois
> escrevem `data/history/*.jsonl`, que é série acumulada e não regenerável.

Quem mantém o painel atualizado, hoje:

| dado | como atualiza | Claude? |
|---|---|---|
| pedidos | **webhook da LI** → `api/webhook_loja_pedido.php` → sqlite do host (tempo real) | não |
| produtos, preços, estoque | **webhook da LI** → `api/webhook_loja_produto.php` → sqlite do host (tempo real) | não |
| produtos do Bling (Cadastro) | espelho `bling_produtos`, sync cutucado ao abrir o Cadastro (> 6 h) e por webhook `product.*` do Bling (freio de 5 min); o cron `financeiro-sync.yml` foi removido em 05/09/2026 — o Financeiro sincroniza em 2º plano ao abrir a página (> 30 min) e na cutucada de qualquer webhook do Bling | não |
| cupons, clientes, metas | derivados/endpoints PHP em cima do mesmo sqlite | não |
| GA4, Meta Ads, Instagram | pull de API pelo collector (`uv run collect.py --no-ai`) | não |
| diagnóstico, recomendações | skill **`painel-atualiza`** (Claude Code local) → `--apply-ai` | **sim** |

>
> Os **roteiros** continuam sendo gerados e guardados em `dashboard.json`
> (`ai.roteiros`), mas saíram da TELA em 03/08/2026 — ver `plans/158`.
> `dashboard.json` é gitignored: apagar a geração destruiria texto autoral sem
> cópia de segurança.

A regra é essa: **Claude só entra onde o trabalho é gerar texto/análise.** Pedido, produto e
estoque mudam na Loja Integrada quando um colaborador mexe lá, e chegam aqui por webhook —
sem IA no caminho e sem rodar o collector.

### Configuração e auth
- **Config:** `painel-config.php` fica **acima do docroot** (bloqueado por HTTP). Em
  produção é o `.painel-config.prod.php` deste repo. Guarda DB, dirs privados
  (`PRIV_DIR`, `FICHA_DIR`), sessão e OTP. Modelo: `web/config.sample.php`.
- **Login:** OTP por e-mail (código com validade `OTP_TTL`) + papéis (`inc/roles.php`).
- **Sessão:** expira em **24h** (`SESSION_IDLE`/`SESSION_ABSOLUTE`). Em hospedagem
  compartilhada, usa um `save_path` próprio (`SESSION_PATH`) para o GC de sessão de
  outras contas não derrubar o login cedo.
- **Segurança:** nenhum segredo no código (só em secrets do Actions / `.env` /
  `painel-config.php` fora do repo). `.gitignore` bloqueia `.env`, `.venv`, cache, logs.

---

## Refinar as seções de IA com o Claude (sob demanda)

O caminho suportado é a skill **`painel-atualiza`**: ela roda
`collect.py --emit-ai` (números frescos + prompts, zero chamada de API), você
escreve as 3 respostas, e `collect.py --apply-ai` faz o merge validando o schema
— inclusive a exigência das **cinco** janelas (`7d/14d/30d/60d/90d`), que é o que
impede publicar um painel com janela vazia.

**Não edite `web/data/*.json` à mão.** O `--apply-ai` existe para não depender
disso, e a edição manual pula a validação sem avisar.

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
- **"Impressões" = `views`** (a métrica `impressions` foi descontinuada pela Meta).
- **Views por dia** não vêm em série na API (só agregado) — usamos views por post
  e o total diário da conta.

## Notas técnicas

- Conta: **@coletivo_emaus** · ~270k seguidores · ~7,4k posts.
- A coleta de insights é limitada a uma **janela de 90 dias** + **cache
  incremental** por post (evita reprocessar milhares de posts por dia).
- As URLs de thumbnail do Instagram expiram — por isso os JSONs são regenerados
  algumas vezes ao dia com URLs novas.
