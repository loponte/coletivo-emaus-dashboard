"""sync_pedidos_rapido.py — sincronização RÁPIDA do banco de clientes/pedidos
(Plano 060). Roda com alta frequência (via launchd, Step 10) para manter
clientes.sqlite fresco entre as coletas diárias completas (Plano 044, 1x/dia
06:30). NÃO faz IG/Ads/GA4/catálogo/estoque — só pedidos recentes + upsert.
Deve terminar em segundos; se falhar (rede, sem credencial), sai OK mesmo
assim (a próxima chamada, minutos depois, tenta de novo — e a coleta diária
pesada é a rede de segurança que nunca deixa nada permanentemente desatualizado)."""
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
