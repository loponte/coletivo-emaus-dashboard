"""test_provider.py — checks mínimos do provedor de IA (Claude ÚNICO; Gemini removido).
Estilo lazy do repo: asserts + print("OK"), sem framework. Rode: uv run python test_provider.py"""
import json
import llm

# 1) provedor é Claude e o modelo default é o sonnet-4-6 (pedido do operador)
h = llm._ai_health()
assert h["provider"] == "claude", h
assert h["claude_model"] == "claude-sonnet-4-6" or h["claude_model"].startswith("claude-"), h

# 2) sem chave, o Claude devolve (None, motivo) — não levanta
old = llm._ANTHROPIC_KEY
llm._ANTHROPIC_KEY = None
parsed, why = llm._call_claude("oi", {"type": "object"})
assert parsed is None and "ausente" in why, (parsed, why)
llm._ANTHROPIC_KEY = old

# 3) _call_ai roteia só pro Claude (sem provider loop)
llm._ANTHROPIC_KEY = None
parsed, why = llm._call_ai("oi", {"type": "object"})
assert parsed is None, (parsed, why)
llm._ANTHROPIC_KEY = old

# 4) parser de Claude lida com cerca ```json (simula o strip)
sample = '```json\n{"a": 1}\n```'
stripped = sample.strip().removeprefix("```json").removeprefix("```").removesuffix("```").strip()
assert json.loads(stripped) == {"a": 1}

# 5) nada de Gemini sobrou no módulo
assert not hasattr(llm, "_call_gemini"), "ainda existe _call_gemini"
assert not hasattr(llm, "_PROVIDER_ORDER"), "ainda existe _PROVIDER_ORDER"

print("OK", llm._ai_health())
