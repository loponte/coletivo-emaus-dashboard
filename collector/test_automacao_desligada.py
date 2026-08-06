"""test_automacao_desligada.py — a automação do Mac não volta por acidente (Plano 183).

Roda sem framework (estilo do repo): `uv run test_automacao_desligada.py`.

A coleta mora no GitHub Actions desde 05/08/2026 (coleta-diaria.yml, 06:13 BRT). O
`automation/install.sh` continua no repo porque a explicação de TCC/FDA no cabeçalho
dele ainda é a única cópia que existe — mas rodá-lo reativa o launchd no Mac e cria um
SEGUNDO escritor em data/history/*.jsonl, série acumulada e não regenerável (o git é a
única cópia). O daily.plist ainda tem RunAtLoad: o bootstrap coletaria na hora.

Este teste EXECUTA o script. Procurar a palavra "desligado" no texto passaria mesmo com
a guarda depois do `mkdir`/`cp` — ou seja, com o estrago já feito.
"""
from __future__ import annotations
import subprocess
from pathlib import Path

# o CI pode invocar de outro diretório: ancore no arquivo, não no cwd
INSTALL_SH = Path(__file__).resolve().parent.parent / "automation" / "install.sh"


def _rodar() -> tuple[int, str]:
    r = subprocess.run(["bash", str(INSTALL_SH)], capture_output=True, text=True)
    return r.returncode, r.stdout + r.stderr  # a guarda fala no stderr


def test_install_recusa():
    code, _ = _rodar()
    assert code != 0, f"install.sh saiu 0 — a automação seria instalada (código {code})"


def test_install_explica_para_onde_a_coleta_foi():
    """Recusar calado manda o operador burlar a guarda; ele precisa saber o porquê."""
    _, saida = _rodar()
    assert "Actions" in saida, saida


def test_install_recusa_antes_de_agir():
    """A afirmação que tem valor: sem ela o teste passaria por acidente em qualquer
    máquina sem `launchctl` — o script teria copiado plists e falhado adiante."""
    _, saida = _rodar()
    assert "copiando scripts" not in saida, saida


if __name__ == "__main__":
    for nome, fn in dict(globals()).items():
        if nome.startswith("test_"):
            fn()
            print(f"  ok  {nome}")
    print("test_automacao_desligada: TODOS OS CHECKS PASSARAM")
