"""test_apply_ai_nomes_clientes.py — o --apply-ai preenche o nome do cliente (plano 305). SEM REDE.

Roda com: uv run test_apply_ai_nomes_clientes.py

O prompt de IA da Loja não leva nome de cliente (passa pelo git no branch ia/prompts —
Plano 139). A IA cita o cliente como `[cliente:<id>]` e o --apply-ai troca pelo nome que
o loja.json já traz da API da Loja Integrada. Id desconhecido vira "cliente #<id>".
"""
import json
import tempfile
from pathlib import Path

import analyze
import collect
import llm


def _janelas(texto):
    return {k: {"diagnostico": texto, "recomendacoes": []} for k in analyze.WINDOWS}


def teste_troca_token_pelo_nome_e_id_desconhecido_vira_cliente_numero():
    tmp = Path(tempfile.mkdtemp())
    loja = tmp / "loja.json"
    loja.write_text(json.dumps({
        "clientes_inativos": [{"cliente_id": "93061400", "nome_completo": "Fulano de Tal"}],
        "clientes": [{"cliente_id": 777, "nome_completo": "Beltrana"}],
    }), encoding="utf-8")
    collect._AI_TARGETS["loja"] = loja
    respostas = tmp / "ai_answers.json"
    respostas.write_text(json.dumps([{"id": "loja", "ai": {"por_janela": _janelas(
        "Reative [cliente:93061400], [cliente:777] e [cliente:111].")}}]), encoding="utf-8")

    assert collect.apply_ai(str(respostas)) == 0
    texto = json.loads(loja.read_text(encoding="utf-8"))["ai"]["por_janela"]["7d"]["diagnostico"]
    assert texto == "Reative Fulano de Tal, Beltrana e cliente #111.", texto
    print("ok — token trocado pelo nome; id desconhecido vira 'cliente #id'")


def teste_prompt_da_loja_nao_leva_nome_e_pede_o_token():
    body = {"estoque": {}, "clientes_inativos": [
        {"cliente_id": "1", "nome_completo": "Fulano de Tal", "total_gasto": 10}]}
    prompt, _, _ = llm.build_loja(body)
    geral = llm._loja_payload_geral(body)
    assert "Fulano" not in geral and '"cliente_id": "1"' in geral, geral
    assert "[cliente:<cliente_id>]" in prompt
    print("ok — prompt sem nome de cliente e com a instrução do token")


if __name__ == "__main__":
    teste_troca_token_pelo_nome_e_id_desconhecido_vira_cliente_numero()
    teste_prompt_da_loja_nao_leva_nome_e_pede_o_token()
