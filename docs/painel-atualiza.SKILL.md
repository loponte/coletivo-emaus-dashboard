<!-- ESPELHO. O arquivo que roda é ~/.claude/skills/painel-atualiza/SKILL.md.
     Esta cópia existe só para a skill ter histórico no git — ela já mudou
     em silêncio antes (29/07/2026: mandava publicar por `git add`, prática
     recusada desde o PR #10, e não havia diff para ninguém revisar).
     Ao editar a skill, traga a nova versão PRESERVANDO este cabeçalho (17 linhas):
       head -17 docs/painel-atualiza.SKILL.md > /tmp/h && \
         cat /tmp/h ~/.claude/skills/painel-atualiza/SKILL.md > docs/painel-atualiza.SKILL.md
     (o `cp` direto que ficava aqui até 13/08/2026 apagava este próprio bloco, e a
     receita de restauração abaixo passava a cortar linhas de conteúdo real)
     Confira depois: `diff <(tail -n +18 este_arquivo) a_instalada` tem que ser vazio.
     ⚠️ Mexeu no tamanho deste bloco? Acerte os números 17/18 aqui e na linha do tail.
     ⚠️ A cópia só vale NESTA direção. Copiar repo → instalada arrasta este
     comentário para o topo, empurra o frontmatter YAML para baixo da linha 1 e a
     skill perde nome e descrição (aconteceu em 05/08/2026). Para restaurar a
     instalada a partir daqui, pule este bloco:
       tail -n +18 docs/painel-atualiza.SKILL.md > ~/.claude/skills/painel-atualiza/SKILL.md -->

---
name: painel-atualiza
description: Gera as 3 seções de IA do Painel Emaús (Orgânico, Loja, Anúncios) usando o Claude Code local (plano Max) em vez da API paga, e publica o resultado. Use quando o operador disser "atualizar painel", "gerar recomendações do painel", "rodar a IA do painel", ou pedir para gerar o diagnóstico/as recomendações/a análise de retenção do dashboard. NÃO é a skill de escrever roteiro de Reel — essa é a emaus-criar-roteiro.
---

# /painel-atualiza

Atualiza a IA do Painel Emaús (dashboard.json, loja.json, ads.json) gerando as seções de
diagnóstico, recomendações e análise de retenção aqui mesmo, no Claude Code (plano Max — sem
custo por token), em vez de pagar a API Claude a cada run.

**Esta skill gera o TEXTO de IA do painel** — diagnóstico, recomendações e retenção de vídeo.
**Roteiro de Reel não faz mais parte disto** (saiu em 13/08/2026); para roteiro, a skill é a
`emaus-criar-roteiro`.
Os NÚMEROS já vêm do `coleta-diaria.yml`, que roda sozinho às 06:13 (BRT) e publica.

**O que esta skill NÃO precisa atualizar:** pedido, produto, preço e estoque chegam por
webhook da Loja Integrada direto no sqlite do host e já estão ao vivo no painel. As telas
que leem esse banco em tempo real — **Metas** (página própria desde o Plano 159),
**Relatórios gerais** (Plano 161), **Clientes & Vendas**, **Cupons** e **Produtos** —
também não dependem desta skill. Ver o README do repo, seção "Deploy", tabela
"quem atualiza o quê".

### 🔴 A coleta é segura para o webhook — e o comando que NÃO é

**`uv run collect.py` NÃO toca o banco de produção.** Ele escreve num sqlite
**local**, na máquina do operador (`collector/clientes_db.py`, `DB_PATH`). O banco que alimenta o
painel vive na HostGator e só recebe escrita dos webhooks da Loja Integrada.
Pode rodar a coleta quantas vezes quiser: pedido, produto e estoque em produção
não são afetados.

**⚠️ NUNCA rode `./deploy/deploy-clientes-db.sh` como parte desta skill.** Ele é o
único caminho local → produção, e depois de uma coleta ele **atropela** o que o
webhook gravou. Por quê: a coleta carimba `updated_at = datetime('now')` em toda
linha que toca (`clientes_db.py`), e a guarda do merge é
`WHERE excluded.updated_at > pedidos.updated_at` (`deploy/merge-clientes.sql`).
Logo após coletar, TODO pedido local é "mais novo" e a guarda passa sempre —
sobrescrevendo `situacao`, `cancelado`, `valor_total`, `valor_subtotal` e
`valor_desconto` em produção com a foto (mais velha) da API. É silencioso e mexe
em receita.

Esta skill publica **só** com `./deploy/deploy-data.sh` (JSON). Nunca banco.

**Versão global.** Esta cópia pode viver em `~/.claude/skills/` e rodar de qualquer terminal
(Mac: Terminal/zsh; Windows: Git Bash). Todos os comandos abaixo usam `$DASH`, a raiz do
repositório do Dashboard — defina-a uma vez no início da sessão:
```
DASH="$(git rev-parse --show-toplevel)"   # rodando de dentro do repo do Dashboard
# fora do repo, aponte à mão: DASH="<caminho da raiz do repo Dashboard>"
```

**Não usar a API Claude aqui.** Os comandos `--emit-ai`/`--apply-ai` do `collect.py` foram
feitos exatamente para isso: `--emit-ai` coleta os números frescos e despeja os prompts sem
chamar nenhuma API; `--apply-ai` só faz merge de JSON, também sem API. A geração de texto é
você mesmo (Claude Code), lendo os prompts e escrevendo as respostas — é isso que faz o custo
ser zero.

## Passo 0 — conferir que está na máquina local do operador (senão, PARE)

Esta skill só funciona na máquina local do operador (Mac ou Windows com Git Bash), onde
estão as três coisas de que ela depende:

- as credenciais da coleta (`collector/.env`: Instagram, Loja, Anúncios, GA4);
- os JSON do painel em `web/data/` (gitignored — não vêm num `git clone`);
- a chave de publicação em `~/.emaus-deploy/` (usada pelo `deploy-data.sh`).

Antes do passo 1, confira:
```
test -d "$DASH/web/data" \
  && test -f "$DASH/collector/.env" \
  && test -f ~/.emaus-deploy/secrets.env && echo OK-LOCAL
```
Se não imprimir `OK-LOCAL` — por exemplo, no Claude Code na nuvem (claude.ai/code), num
clone novo, ou em outra máquina — **não rode `--emit-ai` e não tente contornar**:
- sem credencial, a coleta falha no Instagram, não sai prompt de `organico`, e Loja/
  Anúncios gravam `awaiting_credentials` (prompt nenhum para gerar);
- sem `web/data/`, não há de onde tirar os números, e escrever diagnóstico sem eles é
  inventar número;
- sem `~/.emaus-deploy/`, não há como publicar.

Avise o operador que a IA do painel precisa ser gerada na máquina local do operador (terminal local do Claude
Code, com `/painel-atualiza`) e encerre. Não copie credencial para a nuvem para "fazer
funcionar". Em especial, não baixe `loja.json` do servidor para outro lugar: ele carrega
dado pessoal de cliente.

## Passos

1. **Refrescar números + despejar os prompts** (zero chamada à API):
   ```
   cd "$DASH/collector" && uv run collect.py --emit-ai data/ai_prompts.json
   ```
   Isso escreve `collector/data/ai_prompts.json` com 3 entradas, uma por seção:
   `{"id": "organico"|"loja"|"ads", "instrucoes": "<prompt completo>", "voz": "<guia de voz ou vazio>", "schema": {<json schema>}}`.

   O `--emit-ai` **sempre coleta** — é assim por desenho (`collect.py` linha 13: "coleta
   + despeja os 3 prompts"). Não existe modo de reuso: os prompts são montados a partir
   dos dados vivos, e `ai_prompts.json` não é artefato publicado. Quem NÃO coleta é o
   `--apply-ai`, no passo 3.

   Isso NÃO duplica o trabalho do CI: o `coleta-diaria.yml` das 06:13 publica os
   NÚMEROS; esta skill gera o TEXTO, e precisa dos dados na mão para montar o prompt.
   Sobre a coleta em si ser inofensiva para produção, ver "🔴 A coleta é segura para o
   webhook" acima.

   ⚠️ Mas evite rodar no mesmo dia em que o CI já rodou sem necessidade: os dois
   escrevem `data/history/*.jsonl`, que é série acumulada e **não regenerável**.

2. **Gerar as 3 respostas você mesmo.** Leia
   `$DASH/collector/data/ai_prompts.json`. Para CADA
   entrada:
   - Leia `instrucoes` (o prompt com os dados reais da janela) e `voz` (guia de tom — para
     "loja" vem vazio, é só análise de números).
   - 🛑 **NÃO escreva roteiros.** O Orgânico pede duas chaves: `por_janela` e
     `retencao_video`. A aba de roteiros foi escondida da tela em 03/08/2026 (Plano
     158) e a geração saiu do fluxo em 13/08/2026 a pedido do operador ("não temos
     mais roteiros") — era o texto mais caro de escrever e ninguém o lia. Se o
     `schema` da entrada `organico` vier pedindo `roteiros`, é código antigo: pare e
     avise, não escreva por conta própria.
   - Os roteiros JÁ gravados continuam no `dashboard.json` e **não são apagados**: o
     `--apply-ai` preserva o bloco anterior pela marca `_roteiros_author`. Não tente
     "reescrever para não perder" — preservar é automático.
   - O campo `voz` ainda vem preenchido para `organico` e `ads`: use-o como referência
     de TOM ao redigir recomendações que sugiram conteúdo. Ler
     `$DASH/collector/narracoes_recentes.md` virou
     opcional — era pré-requisito só para os roteiros.
   - Responda com um objeto JSON que obedeça EXATAMENTE o `schema` daquela entrada (mesmas
     chaves, mesmos tipos — é o mesmo schema que ia para a API).
   - **`por_janela` (organico e loja) tem que trazer as CINCO janelas: `7d`, `14d`, `30d`,
     `60d`, `90d`.** O `--apply-ai` confere isso contra `analyze.WINDOWS` e **aborta sem
     gravar nada** se faltar uma — foi por esse buraco que 14d/60d saíram do ar sem ninguém
     notar. Gerar 3 janelas = jogar as 3 respostas fora no passo 3.
   - Escreva português do Brasil, objetivo, ancorado SOMENTE nos números do prompt — nunca
     invente número. Onde faltar dado, diga que falta.

   Junte as 3 respostas em
   `$DASH/collector/data/ai_answers.json` no formato:
   ```json
   [
     {"id": "organico", "ai": { ...objeto que casa com o schema... }},
     {"id": "loja",     "ai": { ... }},
     {"id": "ads",      "ai": { ... }}
   ]
   ```

3. **Aplicar as respostas** (não recoleta nada, só faz o merge nos 3 JSON publicados):
   ```
   cd "$DASH/collector" && uv run collect.py --apply-ai data/ai_answers.json
   ```
   Isso grava `.ai._source = "claude:code-max"` em `web/data/dashboard.json`,
   `web/data/loja.json` e `web/data/ads.json`, preservando os roteiros autorais que já
   estavam gravados (mesma regra do fluxo antigo, agora que não se gera mais nenhum) e
   abortando sem gravar se alguma resposta estiver sem chave obrigatória do schema.

4. **Mostrar um resumo ao operador e perguntar antes de subir.** Resuma o diagnóstico/maior
   gap de cada seção em poucas linhas. Só depois de aprovado:
   ```
   cd "$DASH" && ./deploy/deploy-data.sh
   ```
   Isso espelha `web/data/` → `public_html/data/` na HostGator por SFTP. **É o único jeito de
   publicar dado.**

   ⚠️ **Não tente `git add web/data/*.json`.** Desde o PR #10 (28/07/2026) os retratos
   `dashboard.json`, `loja.json`, `ads.json`, `ga4.json` e `cupons.json` estão no `.gitignore`
   e destrackeados — o `git add` recusa, o commit sai vazio e a skill "termina bem" sem ter
   publicado nada. Silencioso e fácil de não perceber. O `deploy.yml` também não publica
   `data/`: ele espelha `web/` para `public_html/` só quando o push toca `web/**`, e mesmo
   assim não é o caminho de dado — é por isso que a publicação de dado tem que ser
   `./deploy/deploy-data.sh`, aqui ou no `coleta-diaria.yml`.

## Notas

- **Anúncios pede só `diagnostico` e `recomendacoes`.** Os campos
  `sugestao_anuncio` e `roteiro_anuncio` foram removidos do schema em 03/08/2026
  (Plano 164): eram obrigatórios e não tinham NENHUMA tela que os lesse — davam
  trabalho manual toda semana para nada.
- **Orgânico pede só `por_janela` e `retencao_video`.** Os `roteiros` saíram em
  13/08/2026 pelo mesmo motivo do item acima, levado ao fim: a aba já estava escondida
  desde o Plano 158 e a geração continuava obrigatória. Mudaram juntos
  `llm._SCHEMA_V2`, o item (B) do prompt em `llm.build_organico()`,
  `collect._AI_REQUIRED_KEYS` e o `_fallback_v2()` (que fabricava roteiro de máquina
  quando a IA falhava). Os dois primeiros TÊM que casar: se o schema exigir o que o
  prompt não pede, todo `--apply-ai` aborta sem gravar. Coberto por
  `deploy/test-sem-roteiros.sh`.
- Se faltar a credencial de UMA fonte (ex.: token do Instagram expirado) na máquina local, o
  `--emit-ai` ainda roda (o coletor é tolerante) e a seção dela simplesmente não vem em
  `ai_prompts.json`; gere as que vieram. O `--apply-ai` aceita um subconjunto das três
  e não mexe nas outras. Faltar TUDO (nenhum prompt) é o caso do Passo 0: pare.
- Esta skill pode usar MCPs/skills disponíveis (ex. para consultar contexto extra), mas a
  ESCRITA das 3 respostas de IA é sempre feita por você (Claude Code), nunca via chamada de
  API. Hoje o código também impede: a API paga está atrás de `IA_VIA_API=1` no `llm.py` e vem
  **desligada por default** (decisão do operador, 27/07/2026).
- **O `--emit-ai` não apaga mais a IA que está no ar.** Ele força `no_ai=True`, e isso já
  esvaziou Loja e Anúncios em produção. Consertado no PR #8: `_ai_a_gravar()` no `collect.py`,
  chamada pelos três gravadores, preserva a seção anterior quando a nova não é melhor. Se
  aparecer um 4º gravador de seção de IA, ele tem que chamar `_ai_a_gravar` — não
  reimplementar a regra inline.
- Se o operador estiver com o terminal já dentro do repo, os caminhos absolutos continuam
  válidos — não há problema em rodar de qualquer lugar.
