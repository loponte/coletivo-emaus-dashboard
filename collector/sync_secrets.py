#!/usr/bin/env python3
"""
sync_secrets.py — propaga o collector/.env (FONTE ÚNICA) para os GitHub Actions secrets.

Objetivo (Plano 046): o operador edita os segredos em UM lugar só (collector/.env) e este
script sincroniza os secrets ROTATIVOS no GitHub Actions (usados por daily.yml/deploy.yml),
para não precisar mais mexer no painel do Actions à mão.

Uso:
    python sync_secrets.py            # DRY-RUN: lista só os NOMES que seriam setados
    python sync_secrets.py --apply    # aplica de verdade via `gh secret set`

Segurança:
- NUNCA imprime o VALOR de um segredo (nem em dry-run, nem em apply).
- O valor é passado ao `gh` por STDIN — não aparece em `ps`/argv nem em log do shell.
- Segredos de INFRA (SSH_*/FTP_*) ficam FORA (mudam raramente, geridos à mão).

Pré-requisito: `gh` autenticado com escopo `repo` (o painel já usa em outros fluxos).
"""
from __future__ import annotations

import base64
import subprocess
import sys
from pathlib import Path

from dotenv import dotenv_values

# Segredos do COLETOR + Meta, que o Actions consome e que ROTACIONAM.
ROTATING_KEYS = [
    "INSTAGRAM_ACCESS_TOKEN",
    "INSTAGRAM_BUSINESS_ID",
    "ADS_ACCESS_TOKEN",
    "ADS_ACCOUNT_ID",
    "LOJA_API_KEY",
    "LOJA_APP_KEY",
    "ANTHROPIC_API_KEY",
    "META_API_VERSION",
]

# Segredos do APP PHP (Plano 046 opção A: fonte única = collector/.env). Vão para o Actions
# também, para o workflow sync-config.yml poder aplicá-los cirurgicamente no painel-config.php
# do servidor (RESEND_API_KEY / OTP_PEPPER / GOOGLE_CLIENT_ID; LOJA_* já está em ROTATING).
CONFIG_KEYS = [
    "RESEND_API_KEY",
    "OTP_PEPPER",
    "GOOGLE_CLIENT_ID",
]

# GA4 (Plano 040): o run diário headless precisa da propriedade + do JSON da conta de serviço.
# GA4_PROPERTY_ID vem direto do .env. GA4_SA_JSON_B64 é DERIVADO (base64 do arquivo apontado
# por GA4_SA_JSON) — ver _derived(): o headless não tem o arquivo, só o base64.
GA4_KEYS = ["GA4_PROPERTY_ID"]

# A chave paga da Anthropic NÃO vai para os secrets do repositório (plano 180):
# .github/workflows/coleta-diaria.yml declara que "a chave paga da API da
# Anthropic/Claude nunca entra neste ambiente", e o texto de IA do painel é gerado
# pela skill `painel-atualiza` no Claude Code local — nenhum workflow usa a chave.
# Depositá-la no cofre do repositório só ampliava a superfície de exposição de uma
# credencial que ninguém lá consome. Rotação local continua valendo (ROTATING_KEYS).
NAO_VAO_PARA_ACTIONS = {"ANTHROPIC_API_KEY"}

# Tudo o mais é sincronizado para o Actions (fonte única = collector/.env). Infra
# (SSH_*/FTP_*) fica fora.
ACTIONS_KEYS = [k for k in (ROTATING_KEYS + CONFIG_KEYS + GA4_KEYS) if k not in NAO_VAO_PARA_ACTIONS]

ENV_PATH = Path(__file__).resolve().parent / ".env"


def _derived(vals: dict) -> dict:
    """Segredos DERIVADOS do .env (não são chaves diretas). Hoje: GA4_SA_JSON_B64 = base64 do
    arquivo apontado por GA4_SA_JSON. Devolve {NOME: valor} pronto para o `gh secret set`."""
    out: dict = {}
    sa = (vals.get("GA4_SA_JSON") or "").strip()
    if sa:
        p = Path(sa)
        if not p.is_absolute():
            p = ENV_PATH.parent / p
        if p.exists():
            out["GA4_SA_JSON_B64"] = base64.b64encode(p.read_bytes()).decode("ascii")
        else:
            print(f"⚠️  GA4_SA_JSON aponta p/ arquivo inexistente: {p} — GA4_SA_JSON_B64 não será setado")
    return out


def main() -> int:
    apply = "--apply" in sys.argv[1:]

    if not ENV_PATH.exists():
        print(f"ERRO: {ENV_PATH} não existe — ele é a fonte única de segredos.")
        return 1

    vals = dotenv_values(ENV_PATH)
    present = [k for k in ACTIONS_KEYS if (vals.get(k) or "").strip()]
    missing = [k for k in ACTIONS_KEYS if not (vals.get(k) or "").strip()]

    # {NOME: valor} final a empurrar = chaves diretas do .env + derivadas (ex.: GA4_SA_JSON_B64)
    to_set = {k: vals[k] for k in present}
    to_set.update(_derived(vals))
    names = list(to_set.keys())

    print(f"Fonte única: {ENV_PATH}")
    print(f"Sincronizar para GitHub Actions ({len(names)}): {', '.join(names) or '(nenhuma)'}")
    if missing:
        print(f"⚠️  ausentes/vazias no .env (NÃO serão tocadas): {', '.join(missing)}")

    if not apply:
        print("\n[dry-run] nada foi alterado. Rode com --apply para setar no GitHub Actions.")
        return 0

    if not to_set:
        print("Nada a aplicar (nenhuma chave presente).")
        return 0

    for k, v in to_set.items():
        # valor via stdin: não aparece em argv/ps nem em log
        proc = subprocess.run(
            ["gh", "secret", "set", k],
            input=v,
            text=True,
            capture_output=True,
        )
        if proc.returncode != 0:
            # nunca ecoa o valor; só o erro do gh
            print(f"  ✗ {k}: falhou ({proc.stderr.strip()[:160]})")
            return 2
        print(f"  ✓ {k}")

    print(f"\n{len(to_set)} secrets sincronizados no GitHub Actions.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
