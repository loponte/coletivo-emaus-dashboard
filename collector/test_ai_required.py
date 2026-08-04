"""Ancora _AI_REQUIRED_KEYS: 'ads' não pode voltar a exigir roteiro (Plano 164),
e 'organico' NÃO pode perder 'roteiros' (Plano 158 escondeu a tela, não a geração)."""
import collect

def test_chaves_obrigatorias():
    assert collect._AI_REQUIRED_KEYS["ads"] == {"diagnostico", "recomendacoes"}
    assert collect._AI_REQUIRED_KEYS["organico"] == {"por_janela", "roteiros", "retencao_video"}
    assert collect._AI_REQUIRED_KEYS["loja"] == {"por_janela"}

if __name__ == "__main__":
    test_chaves_obrigatorias()
    print("ok")
