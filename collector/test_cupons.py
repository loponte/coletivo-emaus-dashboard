"""test_cupons.py — checks mínimos do catálogo de cupons da LI (Plano 070).
Estilo lazy do repo: asserts + print("OK"), sem framework. Rode:
cd collector && uv run python test_cupons.py"""
import tempfile
from pathlib import Path

import loja_api
import collect

# 1) descarta só o código PURAMENTE numérico — o filtro "começa com dígito" mataria
#    cupons reais como '10WIL' (§0.2 do Plano 070). Stuba _fetch_all_parallel (rede)
#    com objetos crus do jeito que a API devolve.
_STUB_OBJS = [
    {"codigo": "260799412914149", "ativo": True, "quantidade": "50", "quantidade_usada": "1"},  # voucher Fidelizar Mais
    {"codigo": "IGOR10", "ativo": True, "quantidade": "1", "quantidade_usada": "0", "quantidade_por_cliente": "100.0"},
    {"codigo": "10WIL", "ativo": True, "quantidade": "10.0", "quantidade_usada": "3"},           # cupom real, começa com dígito
    {"codigo": "", "ativo": True, "quantidade": "5", "quantidade_usada": "0"},                    # sem código
]

_orig_fetch_all = loja_api._fetch_all_parallel
loja_api._fetch_all_parallel = lambda *a, **k: _STUB_OBJS
try:
    cupons = loja_api.fetch_cupons()
finally:
    loja_api._fetch_all_parallel = _orig_fetch_all

cods = {c["codigo"] for c in cupons}
assert "IGOR10" in cods, cods
assert "10WIL" in cods, "'10WIL' é cupom real (como '377OFF'/'6919FRETE') — 'começa com dígito' mataria ele"
assert "260799412914149" not in cods, "voucher 100% numérico vazou"
assert len(cupons) == 2, f"esperava 2 (IGOR10, 10WIL), veio {len(cupons)}"
print("OK: descarta só o 100% numérico ('10WIL' sobrevive)")

# 2) 'quantidade'/'quantidade_usada' vêm como STRING decimal ('10.0') — precisa ser
#    int(_num(...)), nunca int(...) cru (que levantaria ValueError e mataria fetch_cupons
#    inteira, apagando o catálogo em silêncio — Passo 1a do Plano 070).
w = next(c for c in cupons if c["codigo"] == "10WIL")
assert w["restante"] == 10, w
assert w["usos_li"] == 3, w
print("OK: 'quantidade' decimal (string) parseada sem ValueError")

# 3) falha no catálogo NÃO derruba a coleta nem suja o cupons.json existente. Isola só
#    o bloco de escrita (collect._write_cupons()) — NÃO chama run_loja() cru, que faz
#    loja_api.collect_all() (rede+credenciais reais) e sobrescreveria o loja.json
#    versionado se falhasse (ver §6 do Plano 070).
tmp = Path(tempfile.mkdtemp()) / "cupons.json"
tmp.write_text('{"status": "ok", "cupons": ["preexistente"]}', encoding="utf-8")
orig_path = collect.CUPONS_JSON
orig_fetch_cupons = loja_api.fetch_cupons
collect.CUPONS_JSON = tmp
loja_api.fetch_cupons = lambda: (_ for _ in ()).throw(RuntimeError("API de cupons fora do ar"))
try:
    collect._write_cupons()   # não deve levantar
finally:
    collect.CUPONS_JSON = orig_path
    loja_api.fetch_cupons = orig_fetch_cupons

conteudo = tmp.read_text(encoding="utf-8")
assert conteudo == '{"status": "ok", "cupons": ["preexistente"]}', \
    f"cupons.json pré-existente foi sobrescrito numa falha — deveria ficar intacto: {conteudo!r}"
print("OK: falha no catálogo não derruba a coleta (cupons.json anterior intacto)")

# 4) 'quantidade_por_cliente' também vem como string decimal ('100.0') — mesmo cuidado
#    do check 2, agora pro campo novo que alimenta a detecção de cadastro invertido.
igor = next(c for c in cupons if c["codigo"] == "IGOR10")
assert igor["por_cliente"] == 100, igor
print("OK: 'quantidade_por_cliente' decimal (string) parseada sem ValueError")

print("OK", "test_cupons: 4/4 checks")
