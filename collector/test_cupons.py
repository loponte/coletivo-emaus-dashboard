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

# 5) página que falha NÃO pode sumir em silêncio. A versão antiga de _fetch_all_parallel
#    fazia `(d or {}).get("objects") or []` — _get_json devolvendo None (a LI derruba req
#    sob concorrência) virava lista vazia e a página inteira evaporava sem erro: foi assim
#    que o cupons.json commitado perdeu 44 cupons. Agora a página falha é re-tentada e, se
#    não voltar, a função LEVANTA (a blindagem do chamador preserva o último JSON bom).
_PAGE, _TOTAL = 50, 150     # 3 páginas: offsets 0, 50, 100
_orig_get_json = loja_api._get_json
_orig_sleep = loja_api._PAGE_RETRY_SLEEP
loja_api._PAGE_RETRY_SLEEP = 0       # não dormir de verdade no teste

def _stub_get_json(falhas_no_50):
    """_get_json falso: falha (None) nas `falhas_no_50` primeiras chamadas do offset 50."""
    estado = {"n": 0}
    def fake(path, params=None, **kw):
        off = (params or {}).get("offset", 0)
        if off == 50 and estado["n"] < falhas_no_50:
            estado["n"] += 1
            return None                      # <- exatamente o que a LI faz sob carga
        return {"meta": {"total_count": _TOTAL},
                "objects": [{"i": off + j} for j in range(_PAGE)]}
    return fake

try:
    # 5a) falha só na 1ª tentativa → a re-tentativa recupera a página: 150 objetos, nada perdido.
    loja_api._get_json = _stub_get_json(falhas_no_50=1)
    objs = loja_api._fetch_all_parallel("cupom/", page=_PAGE, workers=8)
    assert len(objs) == _TOTAL, f"página que falhou não foi recuperada: {len(objs)} de {_TOTAL}"
    assert [o["i"] for o in objs] == list(range(_TOTAL)), "página recuperada fora de ordem/faltando"

    # 5b) falha em TODAS as rodadas → tem que LEVANTAR, nunca devolver 100 de 150 calado.
    loja_api._get_json = _stub_get_json(falhas_no_50=99)
    try:
        curto = loja_api._fetch_all_parallel("cupom/", page=_PAGE, workers=8)
    except RuntimeError as exc:              # LojaError herda de RuntimeError
        assert "cupom/" in str(exc) and "100/150" in str(exc), exc
    else:
        raise AssertionError(f"devolveu {len(curto)} de {_TOTAL} objetos em SILÊNCIO — "
                             "é exatamente o bug que some com 44 cupons")
finally:
    loja_api._get_json = _orig_get_json
    loja_api._PAGE_RETRY_SLEEP = _orig_sleep
print("OK: página que falha é re-tentada; se não voltar, levanta (nunca trunca em silêncio)")

# 6) a PRIMEIRA página é o mesmo bug com outra roupa: `if not isinstance(first, dict):
#    return []` devolvia lista vazia calada quando _get_json falhava no offset 0. Em
#    /cupom/ isso é inofensivo (_write_cupons só grava `if cupons:`), mas fetch_catalog()
#    e fetch_stock() NÃO têm essa guarda — engoliriam [] e leriam a loja como se ela não
#    tivesse produto nenhum. Falha de rede tem que LEVANTAR; coleção legitimamente vazia
#    (total_count=0) tem que continuar devolvendo [] sem erro. São coisas diferentes.
loja_api._PAGE_RETRY_SLEEP = 0
try:
    # 6a) 1ª página falhou (rede) → levanta, nunca devolve [].
    loja_api._get_json = lambda *a, **k: None
    try:
        vazio = loja_api._fetch_all_parallel("produto/", page=50, workers=8)
    except RuntimeError as exc:              # LojaError herda de RuntimeError
        assert "produto/" in str(exc), exc
    else:
        raise AssertionError(f"1ª página falhou e devolveu {vazio!r} em SILÊNCIO — "
                             "fetch_catalog/fetch_stock leriam a loja como se estivesse vazia")

    # 6b) coleção LEGITIMAMENTE vazia (total_count=0) → [] normal, SEM levantar.
    loja_api._get_json = lambda *a, **k: {"meta": {"total_count": 0}, "objects": []}
    assert loja_api._fetch_all_parallel("cupom/", page=50, workers=8) == [], \
        "coleção vazia de verdade não pode levantar — só a FALHA levanta"
finally:
    loja_api._get_json = _orig_get_json
    loja_api._PAGE_RETRY_SLEEP = _orig_sleep
print("OK: 1ª página que falha levanta; coleção vazia de verdade segue devolvendo []")

print("OK", "test_cupons: 6/6 checks")
