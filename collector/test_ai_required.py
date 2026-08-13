"""Ancora _AI_REQUIRED_KEYS: 'ads' não pode voltar a exigir roteiro (Plano 164) e 'organico'
não pode voltar a exigir 'roteiros' (13/08/2026).

Esta segunda linha era o CONTRÁRIO até 13/08/2026: o teste cravava que 'organico' NÃO podia
perder 'roteiros', porque o Plano 158 tinha escondido a ABA sem parar a GERAÇÃO. O operador
encerrou a geração ("não temos mais roteiros") e a âncora inverteu junto. Não é o teste que
afrouxou: continua sendo proibido mexer nessas chaves por acidente — só mudou qual é o valor
certo. A prova completa (prompt, schema, apply-ai e fallback juntos, com mutação) está em
deploy/test-sem-roteiros.sh; aqui fica a âncora mínima que roda no CI do collector.

⚠️ Se um dia os roteiros voltarem: mudar aqui não basta e nem adianta. Tem que voltar junto
em llm._SCHEMA_V2 e no item (B) do prompt de llm.build_organico() — exigir a chave aqui sem
o prompt pedir lá faz TODO --apply-ai abortar sem gravar nada, em silêncio."""
import collect
import llm

def test_chaves_obrigatorias():
    assert collect._AI_REQUIRED_KEYS["ads"] == {"diagnostico", "recomendacoes"}
    assert collect._AI_REQUIRED_KEYS["organico"] == {"por_janela", "retencao_video"}
    assert collect._AI_REQUIRED_KEYS["loja"] == {"por_janela"}

def test_required_do_apply_casa_com_o_schema_do_prompt():
    """O par que quebraria em silêncio: se um pedir o que o outro não manda, apply-ai aborta.
    Ancorar os dois lados separadamente deixaria passar justamente a divergência entre eles."""
    assert collect._AI_REQUIRED_KEYS["organico"] == set(llm._SCHEMA_V2["required"])

if __name__ == "__main__":
    test_chaves_obrigatorias()
    test_required_do_apply_casa_com_o_schema_do_prompt()
    print("ok")
