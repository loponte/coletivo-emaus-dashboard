#!/usr/bin/env python3
"""registrar_webhook.py — Cadastra (ou remove) o Webhook Pedidos da Loja
Integrada, que passa a mandar cada pedido criado/atualizado para o nosso
endpoint público (web/api/webhook_loja_pedido.php), em tempo real (Plano 063).

⚠️ Isto faz uma chamada real contra a CONTA DE PRODUÇÃO da Loja Integrada —
rode manualmente, com o operador ciente do que está fazendo. Nunca automatize
isto num pipeline/cron.

Uso:
  uv run registrar_webhook.py --url https://SEU-DOMINIO/api/webhook_loja_pedido.php --token SEU_TOKEN
  uv run registrar_webhook.py --remove --url ... --token ...   # desfaz o cadastro
"""
import argparse
import os
from pathlib import Path

import requests
from dotenv import load_dotenv

load_dotenv(Path(__file__).resolve().parent / ".env", override=False)


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--url", required=True, help="URL pública do endpoint (https://.../api/webhook_loja_pedido.php)")
    ap.add_argument("--token", default=os.environ.get("LOJA_WEBHOOK_TOKEN", ""),
                     help="segredo que a LI devolve em 'Authorization: Bearer <token>' (default: LOJA_WEBHOOK_TOKEN do .env)")
    ap.add_argument("--remove", action="store_true", help="remove o cadastro em vez de criar")
    args = ap.parse_args()

    if not args.token:
        print("Erro: informe --token ou defina LOJA_WEBHOOK_TOKEN em collector/.env")
        return 1
    if not args.url.startswith("https://"):
        print("Erro: --url precisa ser https (a LI não deveria mandar dado de pedido em texto plano).")
        return 1

    api = os.environ["LOJA_API_KEY"]
    app = os.environ.get("LOJA_APP_KEY", "")
    headers = {
        "Authorization": (f"chave_api {api} aplicacao {app}").strip(),
        "Content-Type": "application/json",
    }
    body = {"notifyUrl": args.url, "token": args.token}
    method = requests.delete if args.remove else requests.put
    r = method("https://api.awsli.com.br/webhooks/v1/pedido", headers=headers, json=body, timeout=30)
    print(f"status: {r.status_code}")
    print(r.text)
    return 0 if r.ok else 1


if __name__ == "__main__":
    raise SystemExit(main())
