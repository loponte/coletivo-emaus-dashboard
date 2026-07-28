#!/usr/bin/env python3
"""registrar_webhook.py — Cadastra (ou remove) os webhooks da Loja Integrada, que passam a
mandar cada mudança para um endpoint público nosso, em tempo real (Plano 063; produto: 152).

Dois tópicos, os DOIS que a LI expõe (medido em 27/07/2026 — GET nos dois devolve 405
"método não permitido", qualquer outro nome devolve 404; confirmado na coleção Postman
oficial em api-docs.lojaintegrada.com.br, seções "Webhook Pedidos" e "Webhook Produtos"):
  pedido  → web/api/webhook_loja_pedido.php   (Plano 063, no ar)
  produto → web/api/webhook_loja_produto.php  (Plano 152)

⚠️ Isto faz uma chamada real contra a CONTA DE PRODUÇÃO da Loja Integrada —
rode manualmente, com o operador ciente do que está fazendo. Nunca automatize
isto num pipeline/cron.

Uso:
  uv run registrar_webhook.py --url https://SEU-DOMINIO/api/webhook_loja_pedido.php --token SEU_TOKEN
  uv run registrar_webhook.py --topico produto --url https://SEU-DOMINIO/api/webhook_loja_produto.php --token SEU_TOKEN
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
    ap.add_argument("--topico", choices=("pedido", "produto"), default="pedido",
                     help="qual webhook da LI cadastrar (default: pedido, p/ compatibilidade)")
    args = ap.parse_args()

    if not args.token:
        print("Erro: informe --token ou defina LOJA_WEBHOOK_TOKEN em collector/.env")
        return 1
    if not args.url.startswith("https://"):
        print("Erro: --url precisa ser https (a LI não deveria mandar dado de pedido em texto plano).")
        return 1
    # Errar o par tópico↔endpoint faz a LI mandar produto pro handler de pedido (e vice-versa):
    # o token bate, o handler recebe um payload que não entende e o cadastro fica "ok". Barra aqui.
    esperado = f"webhook_loja_{args.topico}.php"
    if esperado not in args.url:
        print(f"Erro: --topico {args.topico} espera uma --url terminando em {esperado} "
              f"(recebi: {args.url}). Confira o par tópico↔endpoint.")
        return 1

    api = os.environ["LOJA_API_KEY"]
    app = os.environ.get("LOJA_APP_KEY", "")
    headers = {
        "Authorization": (f"chave_api {api} aplicacao {app}").strip(),
        "Content-Type": "application/json",
    }
    body = {"notifyUrl": args.url, "token": args.token}
    method = requests.delete if args.remove else requests.put
    r = method(f"https://api.awsli.com.br/webhooks/v1/{args.topico}",
               headers=headers, json=body, timeout=30)
    print(f"{'removendo' if args.remove else 'cadastrando'} webhook '{args.topico}' -> {args.url}")
    print(f"status: {r.status_code}")
    print(r.text)
    return 0 if r.ok else 1


if __name__ == "__main__":
    raise SystemExit(main())
