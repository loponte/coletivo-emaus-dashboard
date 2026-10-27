# Dashboard (painel + coletor)

Publicado em `painelemaus.site` (HostGator). Fluxo: `collector/` (Python, `uv`) puxa Instagram Graph API + Meta Ads API + Loja Integrada, gera JSONs em `web/data/*.json`, e o Claude (`collector/llm.py`, único provedor de IA) escreve as seções analíticas. As páginas PHP em `web/` servem esses JSONs.

```bash
php -S localhost:8100 -t web   # dev local — precisa de painel-config.php configurado acima do docroot
```

- A coleta diária roda sozinha via GitHub Actions (`.github/workflows/coleta-diaria.yml`), não via cron local.
- `shopify-app/` é um scaffold de migração LI→Shopify **parado** — não alimenta o painel nem o bot.
- Detalhes de arquitetura, RBAC de papéis e módulos: `README.md`.
