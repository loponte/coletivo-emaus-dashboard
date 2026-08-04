# Plan 164: apagar as duas seções de IA de anúncio que ninguém mais lê

> **Executor instructions**: siga o plano passo a passo. Rode toda verificação e
> confirme o resultado esperado antes de seguir. Se cair em alguma "STOP
> condition", pare e reporte — não improvise. Ao terminar, atualize a linha deste
> plano em `plans/README.md`.
>
> **Drift check (rode primeiro)**:
> `git diff --stat 7c342cc..HEAD -- collector/llm.py collector/collect.py`
> Divergência com os trechos de "Current state" = STOP.

## Status

- **Priority**: P2
- **Effort**: S
- **Risk**: BAIXO — remove código morto. Nada na tela muda.
- **Depends on**: nenhum
- **Category**: tech debt
- **Planned at**: commit `7c342cc`, 2026-08-03

## Why this matters

O painel tem 3 seções de IA (Orgânico, Loja, Anúncios). A de Anúncios pede à IA
**quatro** blocos: `diagnostico`, `recomendacoes`, `sugestao_anuncio` e
`roteiro_anuncio`.

Os dois últimos **não têm um único consumidor** desde o Plano 158 (03/08/2026),
que escondeu Roteiros do Orgânico e removeu o "Criar anúncio" dos Anúncios.
Verificado por grep no repositório inteiro:

```
$ grep -rn 'sugestao_anuncio\|roteiro_anuncio' collector web deploy
collector/collect.py:718:    "ads": {"diagnostico", "recomendacoes", "sugestao_anuncio", "roteiro_anuncio"},
collector/llm.py:762:        "sugestao_anuncio": {
collector/llm.py:772:        "roteiro_anuncio": {
collector/llm.py:792:    "required": ["diagnostico", "recomendacoes", "sugestao_anuncio", "roteiro_anuncio"],
collector/llm.py:843:          "(3) UMA sugestao_anuncio cruzando melhor conteúdo orgânico × campanha de melhor "
collector/llm.py:844:          "performance × produto campeão da loja; e (4) 1 a 2 itens em 'roteiro_anuncio' — "
collector/llm.py:949:        "sugestao_anuncio": {
collector/llm.py:955:        "roteiro_anuncio": roteiro,
web/data/ads.sample.json:61:    "sugestao_anuncio": {
web/data/ads.sample.json:67:    "roteiro_anuncio": [
```

**Nenhum `.js` e nenhum `.php`.** O front não lê. Só o coletor produz.

Por que isso custa dinheiro e tempo de verdade — e não é só "código feio":

1. **Os dois blocos são obrigatórios.** `collect.py:718` os lista em
   `_AI_REQUIRED_KEYS` e `llm.py:792` os põe em `"required"`. O `--apply-ai`
   **aborta sem gravar nada** se faltarem. Ou seja: hoje, para publicar o
   diagnóstico de Anúncios, o operador (Claude Code, na skill `painel-atualiza`)
   é **obrigado** a escrever à mão um roteiro de vídeo completo — conceito,
   gancho de 3s, estrutura em beats, prova social, oferta, CTA — que vai direto
   para o lixo. É a parte mais cara de escrever da seção inteira.
2. **O prompt gasta contexto pedindo isso** (`llm.py:843-844` e as ~8 linhas
   seguintes de instrução detalhada de roteiro).
3. **É pegadinha armada.** Quem for mexer nos Anúncios daqui a 3 meses vai ler
   `roteiro_anuncio` no schema, procurar onde aparece na tela, não achar, e
   perder tempo decidindo se é bug ou se é de propósito.

> Nota de escopo: **Roteiros do Orgânico é outra coisa e NÃO entra aqui.** O
> Plano 158 só **escondeu** a aba de Roteiros do Orgânico, mantendo a geração de
> propósito (a decisão foi "esconder, não remover" — o operador pode querer de
> volta). `"organico": {"por_janela", "roteiros", "retencao_video"}` em
> `collect.py:716` **fica como está**. A diferença: os roteiros do Orgânico têm
> tela, hoje oculta; os campos de anúncio nunca tiveram consumidor nenhum.

## Current state

**`collector/collect.py:715-719`**

```python
_AI_REQUIRED_KEYS: dict[str, set[str]] = {
    "organico": {"por_janela", "roteiros", "retencao_video"},
    "loja": {"por_janela"},
    "ads": {"diagnostico", "recomendacoes", "sugestao_anuncio", "roteiro_anuncio"},
}
```

**`collector/llm.py:762-793`** (fim do schema de Anúncios)

```python
        "sugestao_anuncio": {
            "type": "object",
            "properties": {
                "publico_alvo": {"type": "string"},
                "angulo_criativo": {"type": "string"},
                "produto_a_empurrar": {"type": "string"},
                "baseado_em": {"type": "string"},
            },
            "required": ["publico_alvo", "angulo_criativo", "produto_a_empurrar", "baseado_em"],
        },
        "roteiro_anuncio": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "conceito": {"type": "string"},
                    "baseado_em": {"type": "string"},
                    "objetivo": {"type": "string"},
                    "publico_alvo": {"type": "string"},
                    "gancho_3s": {"type": "string"},
                    "estrutura": {"type": "array", "items": {"type": "string"}},
                    "prova_social": {"type": "string"},
                    "oferta": {"type": "string"},
                    "cta": {"type": "string"},
                    "produto": {"type": "string"},
                },
                "required": ["conceito", "gancho_3s", "estrutura", "cta"],
            },
        },
    },
    "required": ["diagnostico", "recomendacoes", "sugestao_anuncio", "roteiro_anuncio"],
}
```

**`collector/llm.py:833-852`** (o prompt — trecho; leia o arquivo para pegar o
fim exato do parágrafo, ele continua depois da linha 850)

```python
    prompt = (
        _ADS_SYSTEM
        + "\n\nDADOS (JSON):\n" + _ads_payload(ads_body, organico_context)
        + "\n\nProduza: (1) diagnóstico (o que funciona, o que trava/desperdiça verba — olhe "
          "fadiga por frequência, ROAS baixo e criativos saturados, e o maior gap); "
          "(2) de 10 a 15 recomendações ORDENADAS por impacto (as de impacto 'alto' primeiro "
          "e em maior número: escalar o criativo de melhor ROAS, pausar/renovar o fatigado, "
          "testar novos ângulos, ajustar público/orçamento) — quando der para estimar a "
          "verba realocada/economizada A PARTIR DOS NÚMEROS dados, preencha 'economia_projetada' "
          "(ex.: 'realoca ~R$X/período do criativo saturado'); senão omita o campo, nunca invente; "
          "(3) UMA sugestao_anuncio cruzando melhor conteúdo orgânico × campanha de melhor "
          "performance × produto campeão da loja; e (4) 1 a 2 itens em 'roteiro_anuncio' — "
          ...
```

**`collector/llm.py:~900-957`** (o fallback de Anúncios). Ele monta uma lista
`roteiro` numa cadeia `if/elif best:` e devolve, no `return`:

```python
        "recomendacoes": recs,
        "sugestao_anuncio": {
            "publico_alvo": "Lookalike dos compradores + remarketing recente (defina ao conectar a conta).",
            "angulo_criativo": "Reel testemunho na voz de mensagem (maior CTR orgânico).",
            "produto_a_empurrar": "Produto campeão de receita da loja (repor antes de anunciar).",
            "baseado_em": "Melhor campanha por ROAS × ângulo de maior CTR.",
        },
        "roteiro_anuncio": roteiro,
    }
```

## Files in scope

- `collector/llm.py` — schema, prompt e fallback de Anúncios
- `collector/collect.py` — só a linha 718 (`_AI_REQUIRED_KEYS["ads"]`)
- `web/data/ads.sample.json` — o exemplo versionado (arquivo de amostra, não é
  dado de produção; `web/data/ads.json` é gitignored e será regravado no
  próximo `--apply-ai`)

## Files explicitly OUT of scope

- **Qualquer arquivo em `web/` que não seja o `ads.sample.json`.** Não há nada a
  mudar no front — é justamente esse o achado.
- **`collect.py:716` (`"organico"`)** — os roteiros do Orgânico ficam. Ver a nota
  de escopo acima. Mexer nisso é regressão do Plano 158.
- **`web/data/ads.json`, `dashboard.json`, `loja.json`** — gitignored desde o
  PR #10. Não commitar, não editar à mão.
- **`_ADS_SYSTEM`** (`llm.py:795+`) — é o system prompt de diagnóstico de
  tráfego, não fala de roteiro. Não tocar.

## Steps

### 1. Confirmar que o front realmente não lê (10 s, e evita apagar algo vivo)

```bash
cd <repo>
grep -rn 'sugestao_anuncio\|roteiro_anuncio' web/ --include=*.js --include=*.php
```

**Esperado**: nenhuma linha. **STOP condition**: se aparecer QUALQUER `.js` ou
`.php`, o achado está errado — pare e reporte qual arquivo apareceu.

### 2. Tirar os dois campos do schema (`collector/llm.py`)

Remover do dicionário do schema de Anúncios as chaves `"sugestao_anuncio"`
(bloco inteiro, ~linhas 762-771) e `"roteiro_anuncio"` (bloco inteiro, ~linhas
772-790), e reduzir a linha `"required"` para:

```python
    "required": ["diagnostico", "recomendacoes"],
```

Verificação:

```bash
cd collector && uv run python -c "
import llm, json
s = llm.build_ads({}, None)[1]
props = set(s['properties'])
assert props == {'diagnostico','recomendacoes'}, props
assert s['required'] == ['diagnostico','recomendacoes'], s['required']
print('schema ok:', sorted(props))
"
```

**Esperado**: `schema ok: ['diagnostico', 'recomendacoes']`

### 3. Tirar os pedidos (3) e (4) do prompt (`collector/llm.py`, ~linha 843)

No `build_ads()`, o texto pede quatro coisas numeradas. Apagar os itens **(3)** e
**(4)** — do `"(3) UMA sugestao_anuncio..."` até o fim do parágrafo que descreve
o roteiro — deixando o prompt terminando no item (2).

Abra o arquivo e leia o parágrafo inteiro antes de cortar: ele passa da linha
850 do trecho citado acima e termina com a instrução de "gancho IMBATÍVEL nos 3s
… CURTO (15–30s)". Corte até lá, inclusive.

Cuidado com a concatenação implícita de strings do Python: as linhas são
`"..." "..."` adjacentes dentro de um `(...)`. Depois de cortar, o parágrafo (2)
tem que continuar terminando com uma string válida e o parêntese fechando certo.

Verificação:

```bash
cd collector && uv run python -c "
import llm
p = llm.build_ads({}, None)[0]
assert 'sugestao_anuncio' not in p, 'prompt ainda pede sugestao_anuncio'
assert 'roteiro_anuncio'  not in p, 'prompt ainda pede roteiro_anuncio'
assert 'recomendações'    in p,     'o prompt perdeu o item (2)!'
assert 'diagnóstico'      in p,     'o prompt perdeu o item (1)!'
print('prompt ok,', len(p), 'chars')
"
```

**Esperado**: `prompt ok, <N> chars` sem AssertionError.

### 4. Tirar os dois campos do fallback (`collector/llm.py`, ~linhas 900-957)

Remover do `return` as chaves `"sugestao_anuncio"` e `"roteiro_anuncio"`, e
apagar **também** o código morto que só existia para montar a lista `roteiro`:
a inicialização `roteiro = [...]`/`roteiro = []` e a cadeia `if ... elif best:`
que dá `roteiro.append({...})`.

**Cuidado**: essa cadeia pode compartilhar variáveis (`best`, `funcionando`,
`travando`, `gap`, `recs`) com o resto do fallback, que continua vivo. Só apague
o que existe *exclusivamente* para o roteiro. Se `best` for usado em outro lugar,
`best` fica.

Verificação:

```bash
cd collector && uv run python -c "
import llm, inspect
# roda o fallback com payload vazio (é justamente o caso 'sem dados')
f = [o for n,o in inspect.getmembers(llm, inspect.isfunction) if 'fallback' in n and 'ads' in n]
assert f, 'não achei a função de fallback de ads — procure por _fallback_ads/_ads_fallback'
r = f[0]({}, 'teste')
assert set(r) >= {'diagnostico','recomendacoes'}, r.keys()
assert 'sugestao_anuncio' not in r and 'roteiro_anuncio' not in r, r.keys()
print('fallback ok:', sorted(r))
"
```

Se a assinatura da função de fallback não for `(body, reason)`, ajuste a chamada
— leia a definição no arquivo. **Esperado**: as duas chaves ausentes,
`diagnostico` e `recomendacoes` presentes.

### 5. Tirar as duas chaves de `_AI_REQUIRED_KEYS` (`collector/collect.py:718`)

```python
    "ads": {"diagnostico", "recomendacoes"},
```

Verificação:

```bash
cd collector && uv run python -c "
import collect
assert collect._AI_REQUIRED_KEYS['ads'] == {'diagnostico','recomendacoes'}
assert 'roteiros' in collect._AI_REQUIRED_KEYS['organico'], 'NÃO mexer no organico!'
print('required ok')
"
```

**Esperado**: `required ok`. **STOP condition**: se o assert do `organico` falhar,
você mexeu no lugar errado — reverta.

### 6. Limpar o `ads.sample.json`

Remover os blocos `"sugestao_anuncio"` e `"roteiro_anuncio"` de
`web/data/ads.sample.json` (dentro de `.ai`). É só o exemplo versionado.

```bash
cd <repo> && python3 -c "
import json; d = json.load(open('web/data/ads.sample.json'))
ai = d.get('ai', {})
assert 'sugestao_anuncio' not in ai and 'roteiro_anuncio' not in ai, sorted(ai)
assert 'diagnostico' in ai and 'recomendacoes' in ai, sorted(ai)
print('sample ok:', sorted(ai))
"
```

### 7. Teste de ponta a ponta do caminho que importa (`--apply-ai`)

Este é o passo que prova que a skill `painel-atualiza` continua funcionando —
e que o operador não precisa mais escrever roteiro à toa.

```bash
cd collector
cat > /tmp/ai_test_164.json <<'EOF'
[{"id": "ads", "ai": {
  "diagnostico": {"funcionando": ["teste"], "travando": ["teste"], "maior_gap": "teste"},
  "recomendacoes": [{"acao": "teste", "justificativa": "teste", "impacto": "alto"}]
}}]
EOF
uv run collect.py --apply-ai /tmp/ai_test_164.json; echo "exit=$?"
```

**Esperado**: `exit=0`. **Antes desta mudança essa mesma resposta era rejeitada**
com `sem as chaves obrigatórias ['roteiro_anuncio', 'sugestao_anuncio']` — é
exatamente a melhoria.

Depois, confirme que a IA gravada tem só os 2 blocos:

```bash
python3 -c "
import json; ai = json.load(open('../web/data/ads.json'))['ai']
print(sorted(k for k in ai if not k.startswith('_')))
"
```

**Esperado**: `['diagnostico', 'recomendacoes']`

⚠️ **Isso ESCREVE em `web/data/ads.json`** (gitignored, não vai pro git) com um
texto de teste. **Não rode `deploy/deploy-data.sh` depois deste passo** — você
publicaria "teste" no painel. Na próxima rodada real da skill `painel-atualiza`
o conteúdo é substituído. Limpe: `rm /tmp/ai_test_164.json`.

### 8. Sanidade final

```bash
cd collector && uv run python -c "import llm, collect; print('importa ok')"
grep -rn 'sugestao_anuncio\|roteiro_anuncio' collector/ web/ deploy/ || echo "ZERO ocorrências — ok"
```

**Esperado**: `importa ok` e depois `ZERO ocorrências — ok`.

## Done criteria (checáveis por máquina)

1. `grep -rn 'sugestao_anuncio\|roteiro_anuncio' collector/ web/ deploy/` → sem saída
2. `uv run python -c "import collect; assert collect._AI_REQUIRED_KEYS['ads'] == {'diagnostico','recomendacoes'}"` → sem erro
3. `uv run python -c "import collect; assert 'roteiros' in collect._AI_REQUIRED_KEYS['organico']"` → sem erro (Orgânico intacto)
4. O `--apply-ai` do passo 7 sai com `exit=0`
5. `uv run python -c "import llm, collect"` → sem ImportError

## Test plan

Sem suíte formal no repo (o projeto usa checks `assert` avulsos — ver
`collector/test_ga4_arvore.py` como exemplar do estilo). Os asserts inline dos
passos 2-8 **são** o teste; não crie arquivo de teste novo para isto.

Um caso vale ser guardado, porque é o que quebra silenciosamente: adicione ao
fim de `collector/test_ga4_arvore.py`... **não**. Esse arquivo é sobre árvore de
categorias. Se quiser ancorar, crie `collector/test_ai_required.py` com um único
teste:

```python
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
```

Rode: `cd collector && uv run test_ai_required.py` → `ok`.

## Maintenance notes

- **Se o operador pedir "quero o roteiro de anúncio de volta"**: o caminho não é
  desfazer este commit — é fazer a **tela** primeiro e só então o campo. Foi a
  ordem invertida (campo sem tela) que criou esta dívida.
- **`_AI_REQUIRED_KEYS` é um contrato com a skill `painel-atualiza`**, que vive
  FORA do repo (`~/.claude/skills/painel-atualiza/SKILL.md`). Mudar o schema sem
  mexer na skill deixa a documentação mentindo. O Plano 165 trata disso — se ele
  ainda não foi executado, avise no relatório.
- **Ao acrescentar campo novo ao schema de IA**: só ponha em `"required"` se
  existir consumidor no front. Campo obrigatório sem tela é trabalho manual
  recorrente do operador, toda semana, para sempre.
