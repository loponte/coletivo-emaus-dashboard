"""edit_session.py — ajusta SÓ as chaves de sessão do painel-config.php.

Idempotente e cirúrgico: troca SESSION_IDLE/SESSION_ABSOLUTE para 24h e insere
SESSION_PATH (diretório de sessão próprio, fora do /tmp compartilhado do HostGator).
Não toca em nenhum outro campo (segredos ficam intactos).

Uso: python3 edit_session.py <caminho-do-config.php>
"""
import re
import sys

f = sys.argv[1]
s = open(f, encoding="utf-8").read()

s = re.sub(r"'SESSION_IDLE'\s*=>[^,]*,",     "'SESSION_IDLE'     => 24 * 3600,", s)
s = re.sub(r"'SESSION_ABSOLUTE'\s*=>[^,]*,", "'SESSION_ABSOLUTE' => 24 * 3600,", s)

if "SESSION_PATH" not in s:
    s = re.sub(
        r"('SESSION_ABSOLUTE'\s*=>[^,]*,)",
        r"\1\n  'SESSION_PATH'     => '/home3/anto0449/painel-data/sessions',",
        s,
        count=1,
    )

open(f, "w", encoding="utf-8").write(s)
print("edit ok")
