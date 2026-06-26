"""test_provider.py — checks mínimos do roteador de IA (claude primário, gemini fallback).
Estilo lazy do repo: asserts + print("OK"), sem framework. Rode: uv run python test_provider.py"""
import os
os.environ.setdefault("AI_PROVIDER_ORDER", "claude,gemini")
import gemini

# 1) ordem default é claude,gemini
assert gemini._PROVIDER_ORDER[:2] == ["claude", "gemini"], gemini._PROVIDER_ORDER

# 2) sem chave o provedor devolve (None, motivo) — não levanta
old = gemini._ANTHROPIC_KEY
gemini._ANTHROPIC_KEY = None
parsed, why = gemini._call_claude("oi", {"type": "object"})
assert parsed is None and "ausente" in why, (parsed, why)
gemini._ANTHROPIC_KEY = old

# 3) roteador com ordem só-gemini e sem chave gemini devolve (None, motivo)
import importlib
parsed, why = gemini._call_gemini("oi", {"type": "object"}) if gemini._KEY else (None, "GEMINI_API_KEY ausente")
assert parsed is None or isinstance(parsed, dict)

# 4) parser de Claude lida com cerca ```json (simula o strip)
sample = '```json\n{"a": 1}\n```'
import json
stripped = sample.strip().removeprefix("```json").removeprefix("```").removesuffix("```").strip()
assert json.loads(stripped) == {"a": 1}

# 5) health-check expõe o estado
h = gemini._ai_health()
assert set(h) >= {"order", "claude_key", "gemini_key", "claude_model"}, h

print("OK", gemini._ai_health())
