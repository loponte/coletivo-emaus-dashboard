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

# Tudo é sincronizado para o Actions (fonte única = collector/.env). Infra (SSH_*/FTP_*) fica fora.
ACTIONS_KEYS = ROTATING_KEYS + CONFIG_KEYS

ENV_PATH = Path(__file__).resolve().parent / ".env"


def main() -> int:
    apply = "--apply" in sys.argv[1:]

    if not ENV_PATH.exists():
        print(f"ERRO: {ENV_PATH} não existe — ele é a fonte única de segredos.")
        return 1

    vals = dotenv_values(ENV_PATH)
    present = [k for k in ACTIONS_KEYS if (vals.get(k) or "").strip()]
    missing = [k for k in ACTIONS_KEYS if not (vals.get(k) or "").strip()]

    print(f"Fonte única: {ENV_PATH}")
    print(f"Sincronizar para GitHub Actions ({len(present)}): {', '.join(present) or '(nenhuma)'}")
    if missing:
        print(f"⚠️  ausentes/vazias no .env (NÃO serão tocadas): {', '.join(missing)}")

    if not apply:
        print("\n[dry-run] nada foi alterado. Rode com --apply para setar no GitHub Actions.")
        return 0

    if not present:
        print("Nada a aplicar (nenhuma chave presente).")
        return 0

    for k in present:
        # valor via stdin: não aparece em argv/ps nem em log
        proc = subprocess.run(
            ["gh", "secret", "set", k],
            input=vals[k],
            text=True,
            capture_output=True,
        )
        if proc.returncode != 0:
            # nunca ecoa o valor; só o erro do gh
            print(f"  ✗ {k}: falhou ({proc.stderr.strip()[:160]})")
            return 2
        print(f"  ✓ {k}")

    print(f"\n{len(present)} secrets sincronizados no GitHub Actions.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
