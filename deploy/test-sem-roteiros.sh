#!/usr/bin/env bash
# Teste da retirada dos roteiros do fluxo de IA do Orgânico (13/08/2026).
# Decisão do operador: "não temos mais roteiros" — a aba já estava escondida na tela desde o
# Plano 158 (03/08) e a geração seguia OBRIGATÓRIA, custando escrita autoral que ninguém lia.
#
# O que este teste protege, e por que cada check existe:
#   · o prompt do Orgânico não pode voltar a PEDIR roteiros (senão o texto volta a ser escrito);
#   · o schema não pode voltar a EXIGIR roteiros (senão a resposta sem eles é rejeitada);
#   · o --apply-ai tem que ACEITAR resposta sem roteiros — este é o ponto que quebraria o
#     fluxo inteiro em silêncio: `_AI_REQUIRED_KEYS` e `llm._SCHEMA_V2` são dois lugares
#     separados, e se um pedir o que o outro não manda, todo apply-ai aborta sem gravar;
#   · os roteiros JÁ GRAVADOS não podem ser apagados. Eles são texto autoral e `dashboard.json`
#     é gitignored: o que sumir dali não volta pelo git. A preservação por `_roteiros_author`
#     continua valendo e é o único guarda-corpo disso.
#   · 'retencao_video' e 'por_janela' CONTINUAM obrigatórios — a retirada é só dos roteiros.
#
# Sem framework, no mesmo espírito dos outros testes daqui: importa os módulos de verdade e
# roda o apply_ai real contra um dashboard.json de mentira, num diretório temporário.
set -euo pipefail
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
COLLECTOR="$(cd "$DIR/.." && pwd)/collector"

cd "$COLLECTOR"
uv run python - <<'PY'
import json
import sys
import tempfile
from pathlib import Path

import llm
import collect

falhas = 0


def check(nome, got, esperado):
    global falhas
    if got == esperado:
        print(f"  ok  {nome}")
    else:
        print(f"  FALHA  {nome}: got={got!r} esperado={esperado!r}")
        falhas += 1


# --- 1. schema e prompt do Orgânico -----------------------------------------------------
prompt, schema, _voz = llm.build_organico({}, {}, {})

check("schema não exige 'roteiros'", "roteiros" in schema["required"], False)
check("schema não declara 'roteiros'", "roteiros" in schema["properties"], False)
check("schema ainda exige 'por_janela'", "por_janela" in schema["required"], True)
check("schema ainda exige 'retencao_video'", "retencao_video" in schema["required"], True)

# O prompt é o que faz o texto ser escrito ou não. Ancorado no texto literal do item que foi
# removido, não na palavra solta — a palavra ainda aparece em comentário de código.
check("prompt não pede roteiros", "'roteiros'" in prompt, False)
check("prompt não traz a técnica de gancho de roteiro", "TÉCNICA DE GANCHO" in prompt, False)
check("prompt pede duas chaves", "duas chaves" in prompt, True)
check("prompt ainda pede retencao_video", "'retencao_video'" in prompt, True)

# --- 1b. o fallback também não pode fabricar roteiros ------------------------------------
# Se a IA falhar, o caminho de fallback grava sozinho. Devolver 'roteiros' aqui recriaria de
# máquina exatamente o que foi mandado parar de criar, em cima de quem ainda não tem autoral.
fb = llm._fallback_v2({}, "teste")
check("fallback não devolve 'roteiros'", "roteiros" in fb, False)
check("fallback ainda devolve 'retencao_video'", "retencao_video" in fb, True)
check("fallback ainda cobre as 5 janelas", sorted(fb["por_janela"].keys()), sorted(llm._JANELAS))

# --- 2. apply_ai aceita resposta SEM roteiros e preserva os já gravados ------------------
tmp = Path(tempfile.mkdtemp())
alvo = tmp / "dashboard.json"

roteiros_antigos = [{"titulo": "Roteiro autoral que já estava no ar", "tema": "Isaías 6"}]
alvo.write_text(json.dumps({
    "ai": {
        "_source": "claude:code-max",
        "_roteiros_author": "claude",
        "roteiros": roteiros_antigos,
        "por_janela": {},
    }
}, ensure_ascii=False), encoding="utf-8")

collect._AI_TARGETS["organico"] = alvo

resposta = [{
    "id": "organico",
    "ai": {
        "por_janela": {j: {"diagnostico": {"funcionando": [], "travando": [], "maior_gap": "x"},
                           "recomendacoes": []} for j in collect.analyze.WINDOWS},
        "retencao_video": {"por_que_pulam": [], "padrao_vencedor": "x", "como_prender": []},
    },
}]
respostas_path = tmp / "answers.json"
respostas_path.write_text(json.dumps(resposta, ensure_ascii=False), encoding="utf-8")

rc = collect.apply_ai(str(respostas_path))
check("apply-ai aceita resposta sem roteiros", rc, 0)

gravado = json.loads(alvo.read_text(encoding="utf-8"))["ai"]
check("roteiros autorais preservados", gravado.get("roteiros"), roteiros_antigos)
check("marca de autoria mantida", gravado.get("_roteiros_author"), "claude")
check("por_janela gravado", sorted(gravado["por_janela"].keys()), sorted(collect.analyze.WINDOWS))

# --- 3. o que continua sendo rejeitado ---------------------------------------------------
# A retirada dos roteiros não pode ter afrouxado o resto: sem 'retencao_video' ainda reprova.
sem_retencao = [{"id": "organico", "ai": {"por_janela": resposta[0]["ai"]["por_janela"]}}]
p2 = tmp / "answers2.json"
p2.write_text(json.dumps(sem_retencao, ensure_ascii=False), encoding="utf-8")
check("resposta sem retencao_video ainda é rejeitada", collect.apply_ai(str(p2)), 1)

# E janela faltando continua reprovando (o buraco por onde 14d/60d saíram do ar).
faltando_janela = [{
    "id": "organico",
    "ai": {
        "por_janela": {"7d": {"diagnostico": {"funcionando": [], "travando": [], "maior_gap": "x"},
                              "recomendacoes": []}},
        "retencao_video": {"por_que_pulam": [], "padrao_vencedor": "x", "como_prender": []},
    },
}]
p3 = tmp / "answers3.json"
p3.write_text(json.dumps(faltando_janela, ensure_ascii=False), encoding="utf-8")
check("resposta com janela faltando ainda é rejeitada", collect.apply_ai(str(p3)), 1)

print()
if falhas:
    print(f"{falhas} FALHA(S)")
    sys.exit(1)
print("todos os checks passaram")
PY
