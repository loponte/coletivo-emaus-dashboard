---
name: painel-atualiza
description: Gera as 3 seções de IA do Painel Emaús (Orgânico, Loja, Anúncios) usando o Claude Code local (plano Max) em vez da API paga, e publica o resultado. Use quando o operador disser "atualizar painel", "gerar recomendações do painel", "rodar a IA do painel", ou pedir para gerar diagnóstico/recomendações/roteiros do dashboard.
---

# /painel-atualiza

Atualiza a IA do Painel Emaús (dashboard.json, loja.json, ads.json) gerando as seções de
diagnóstico, recomendações e roteiros aqui mesmo, no Claude Code (plano Max — sem custo por
token), em vez de pagar a API Claude a cada run. O Actions (`daily.yml`) já roda 1×/dia em
modo `--no-ai` só para os números; esta skill é o passo que gera a IA e sobe.

**Não usar a API Claude aqui.** Os comandos `--emit-ai`/`--apply-ai` do `collect.py` foram
feitos exatamente para isso: `--emit-ai` coleta os números frescos e despeja os prompts sem
chamar nenhuma API; `--apply-ai` só faz merge de JSON, também sem API. A geração de texto é
você mesmo (Claude Code), lendo os prompts e escrevendo as respostas — é isso que faz o custo
ser zero.

## Passos

1. **Refrescar números + despejar os prompts** (zero chamada à API):
   ```
   cd collector && uv run collect.py --emit-ai data/ai_prompts.json
   ```
   Isso escreve `collector/data/ai_prompts.json` com 3 entradas, uma por seção:
   `{"id": "organico"|"loja"|"ads", "instrucoes": "<prompt completo>", "voz": "<guia de voz ou vazio>", "schema": {<json schema>}}`.

2. **Gerar as 3 respostas você mesmo.** Leia `collector/data/ai_prompts.json`. Para CADA
   entrada:
   - Leia `instrucoes` (o prompt com os dados reais da janela) e `voz` (guia de tom — para
     "loja" vem vazio, é só análise de números).
   - Para reforçar a voz do Tom nos roteiros (organico/ads), releia também
     `collector/narracoes_recentes.md` antes de escrever.
   - Responda com um objeto JSON que obedeça EXATAMENTE o `schema` daquela entrada (mesmas
     chaves, mesmos tipos — é o mesmo schema que ia para a API).
   - Escreva português do Brasil, objetivo, ancorado SOMENTE nos números do prompt — nunca
     invente número. Onde faltar dado, diga que falta.

   Junte as 3 respostas em `collector/data/ai_answers.json` no formato:
   ```json
   [
     {"id": "organico", "ai": { ...objeto que casa com o schema... }},
     {"id": "loja",     "ai": { ... }},
     {"id": "ads",      "ai": { ... }}
   ]
   ```

3. **Aplicar as respostas** (não recoleta nada, só faz o merge nos 3 JSON publicados):
   ```
   cd collector && uv run collect.py --apply-ai data/ai_answers.json
   ```
   Isso grava `.ai._source = "claude:code-max"` em `web/data/dashboard.json`,
   `web/data/loja.json` e `web/data/ads.json`, preservando os roteiros autorais do Claude
   (mesma regra do fluxo antigo) e abortando sem gravar se alguma resposta estiver sem chave
   obrigatória do schema.

4. **Mostrar um resumo ao operador e perguntar antes de subir.** Resuma o diagnóstico/maior
   gap de cada seção em poucas linhas. Só depois de aprovado:
   ```
   git add web/data/dashboard.json web/data/loja.json web/data/ads.json
   git commit -m "chore: IA do painel via Claude Code ($(date +%F))"
   git push
   ```
   O push dispara o `deploy.yml` (push em `web/**` → HostGator), que é de graça e não muda
   neste fluxo.

## Notas

- Se `--emit-ai` não encontrar credencial de Instagram/Loja/Anúncios, ele ainda roda (o
  coletor é tolerante a credencial faltando) — só a seção correspondente vem com dados mais
  pobres; siga em frente com o que tiver.
- Esta skill pode usar MCPs/skills disponíveis (ex. para consultar contexto extra), mas a
  ESCRITA das 3 respostas de IA é sempre feita por você (Claude Code), nunca via chamada de
  API.
