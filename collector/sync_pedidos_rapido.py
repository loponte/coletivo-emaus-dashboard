"""sync_pedidos_rapido.py — sincronização RÁPIDA do banco de clientes/pedidos
(Plano 060). NÃO faz IG/Ads/GA4/catálogo/estoque — só pedidos recentes + upsert,
em segundos. Se falhar (rede, sem credencial), sai OK mesmo assim.

FERRAMENTA MANUAL DE BANCADA — não é mais agendado, e não deve voltar a ser:

  * launchd: era o `com.emaus.clientes.sync.plist`, a cada ~10min. Está
    `.disabled` desde o plano 138 e não roda desde 17/07/2026.
  * produção: quem mantém pedido fresco no servidor é o webhook da Loja
    Integrada (web/api/webhook_loja_pedido.php, Plano 063), e ele já dispara
    exatamente no evento que este script ia buscar por polling — o payload da LI
    traz `situacao.situacao_alterada`, que o handler usa como dedup. Este script
    grava em collector/data/clientes.sqlite, um banco LOCAL; nada do que ele faz
    chega em produção sem o deploy/deploy-clientes-db.sh.
  * CI: agendá-lo no Actions não funcionaria. O runner nasce sem o sqlite, e
    publicar exigiria o deploy-clientes-db.sh, que o coleta-diaria.yml proíbe
    ali de propósito (banco frio sobrescreve dado real de produção).

O que sobrou pra ele: reparar o espelho LOCAL depressa, sem pagar o
collect.py inteiro (que também sincroniza ~15k produtos e estoque). Rodar os
dois em sequência é redundante — ver a nota no fim de coleta_manual.sh."""
import sys

# Janela de dias para o sync rápido. NÃO precisa ser tão larga quanto o
# RECENT_DAYS=95 da coleta pesada — só precisa cobrir pedidos ainda "em
# trânsito" (não entregues/cancelados) o bastante para capturar mudança de
# status a tempo. 14 dias é generoso pro ciclo normal de entrega da loja;
# ajuste aqui se precisar (não é uma constante crítica).
QUICK_SYNC_DAYS = 14


def main() -> int:
    import loja_api
    import clientes_db

    raw = loja_api.sync_recent_orders(QUICK_SYNC_DAYS)
    if raw.get("status") != "ok":
        print(f"sync rápido: pulado ({raw.get('status')} — {raw.get('reason')})", file=sys.stderr)
        return 0   # não é erro fatal — sem credencial/rede momentânea; tenta de novo na próxima
    conn = clientes_db.connect()
    n = clientes_db.upsert_from_raw(conn, raw)
    conn.close()
    print(f"sync rápido: {n} pedidos upsertados (janela {QUICK_SYNC_DAYS}d)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
