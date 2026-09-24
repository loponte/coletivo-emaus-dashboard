# Plano 298 — Correções do incidente de 24/09 (edição de produto)

Incidente: 1º uso real do "Salvar tudo" (Plano 297) mudou o preço dos 5 tamanhos da FREEDOM; o balcão recusou.
Edição DESLIGADA (`EDICAO_PRODUTO='off'`); reconciliado 178/178/178 nos 5. Diagnóstico confirmado pelo Loponte:
ele digitou no campo da aba "Todos os tamanhos" (vazio, "—") achando que era o PP. Memória:
`incidente-edicao-produto-freedom-2026-09-24`. Aprovado pelo Loponte; edição só religa com OK dele.

## (a) Abrir em "Por tamanho", tudo pré-preenchido (Programador — lógica; FrontEnd — visual)
- Aba padrão ao abrir = **"Por tamanho"**. Cada campo cheio/promocional já vem com o preço ATUAL (nada de "—").
- Aba "Todos os tamanhos": pré-preenchida com o preço atual quando TODOS os tamanhos têm o mesmo; se diferem,
  mostra "preços diferentes entre tamanhos" e o campo vazio com rótulo explícito (sem "—").
- Diff continua: campo igual ao atual não entra no lote.

## (b) Confirmação que grita quando atinge vários tamanhos (Programador + FrontEnd)
- Se o lote muda preço de MAIS DE 1 tamanho: bloco vermelho no topo "Isto muda o preço de N tamanhos (G, P, M…)"
  e o botão de confirmar diz "Mudar N tamanhos"; com 1 tamanho, fica como está.

## (c) Balcão: formato certo + TUDO OU NADA (Planejador investiga; Programador implementa)
- O Bling real recusa `PATCH /produtos/{idVariacao}` `{preco}` ("problemas em sua validação"). O Planejador
  descobre o formato aceito no produto de teste INATIVO HEW8DPUST-xg (resultado registrado aqui).
- Ordem nova do preço: validar/gravar o balcão PRIMEIRO? Não — a regra é **tudo ou nada**: (1) pré-checagem
  (GETs: vínculo existe, variação lê); (2) grava o balcão; (3) se o balcão falhar, NÃO toca site nem loja;
  (4) grava loja (vínculo) e site; (5) se (4) falhar depois do balcão ter gravado, DESFAZ o balcão para o valor
  anterior (lido na pré-checagem) e reporta. Nunca estado pela metade sem aviso explícito.
- Falsos: o Bling falso passa a REJEITAR o formato que o real rejeita (o PATCH só-preço) e aceitar o que o
  Planejador provar. Teste de "balcão falha → site/loja intocados" + mutação.
- Registrar todo teste novo em `.github/workflows/testes.yml` (memória `teste-novo-fora-do-ci`).

## Liberação
Merge com edição OFF. Planejador faz 1 edição real pela tela? Não — o Loponte, em 'admin', num produto de teste
(HEW8DPUST reativado? decisão dele) antes da FREEDOM. `on` só com OK do Loponte.
