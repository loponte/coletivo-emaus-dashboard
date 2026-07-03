"""patch_config.py — troca CIRURGICAMENTE os valores dos segredos no painel-config.php.

Recebe o painel-config.php baixado do servidor e substitui SÓ o valor das chaves listadas,
lendo os novos valores do AMBIENTE (GitHub Actions secrets). NÃO regenera o arquivo: preserva
a estrutura e qualquer chave não listada (paths, sessão, SESSION_PATH, MAIL.FROM, etc.).

- Só mexe numa chave se ela tiver valor no ambiente E existir no arquivo (senão, deixa como está).
- NUNCA imprime valores — só os NOMES das chaves trocadas.

Uso: python3 patch_config.py <caminho-do-config.php>
"""
import os
import re
import sys

# Segredos do app PHP a manter em dia (LOJA_* também vive no config, para o proxy).
KEYS = ["RESEND_API_KEY", "OTP_PEPPER", "GOOGLE_CLIENT_ID", "LOJA_API_KEY", "LOJA_APP_KEY"]

f = sys.argv[1]
s = open(f, encoding="utf-8").read()

changed, skipped_no_env, skipped_absent = [], [], []
for k in KEYS:
    v = os.environ.get(k)
    if not v:
        skipped_no_env.append(k)
        continue
    esc = v.replace("\\", "\\\\").replace("'", "\\'")  # valor entre aspas simples do PHP
    pat = re.compile(r"('%s'\s*=>\s*)'(?:[^'\\]|\\.)*'" % re.escape(k))
    s2, n = pat.subn(lambda m: m.group(1) + "'" + esc + "'", s, count=1)
    if n:
        s = s2
        changed.append(k)
    else:
        skipped_absent.append(k)

open(f, "w", encoding="utf-8").write(s)
print("trocadas:", ", ".join(changed) or "(nenhuma)")
if skipped_no_env:
    print("sem valor no ambiente (não mexi):", ", ".join(skipped_no_env))
if skipped_absent:
    print("não existem no config (não mexi):", ", ".join(skipped_absent))
