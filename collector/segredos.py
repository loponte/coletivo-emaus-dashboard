"""Máscara de credencial em texto que vai para log (Plano 136).

Existe porque as APIs da Meta (Ads e Instagram) exigem o token na QUERY STRING,
e a exceção do `requests` carrega a URL inteira. Sem isto, toda queda de rede
escreve o token em claro no log de automação — foi o que aconteceu: 6 ocorrências
do ADS_ACCESS_TOKEN em last_run.log, arquivo 0644 (auditoria de 2026-07-22).
"""
import re

# nome=valor onde valor vai até o separador de query/espaço. Cobre a query string
# (access_token=..., chave_api=...) e também "Bearer xxx" em texto solto.
_SEGREDO = re.compile(
    r"((?:access_token|chave_api|chave_aplicacao|api_key|token|key|secret|password)=)[^&\s\"']+",
    re.IGNORECASE,
)
_BEARER = re.compile(r"(Bearer\s+)\S+", re.IGNORECASE)


def mascarar(texto) -> str:
    """Devolve o texto com todo valor de credencial trocado por ***.

    Use SEMPRE que for imprimir/logar exceção de rede ou URL montada.
    """
    s = str(texto)
    s = _SEGREDO.sub(r"\1***", s)
    s = _BEARER.sub(r"\1***", s)
    return s
