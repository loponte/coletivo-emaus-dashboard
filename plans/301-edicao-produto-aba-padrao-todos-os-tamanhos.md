# Plano 301 — Edição de produto: aba padrão de preço volta a "Todos os tamanhos"

**Pedido (Loponte, via Orquestrador, 25/09):** o modal "Editar produto" deve abrir o preço na aba
**"Todos os tamanhos"**, e não em "Por tamanho". Ele sabe do incidente de 24/09 e confirmou mesmo
assim: a maioria dos produtos tem o mesmo preço em todos os tamanhos, e o aviso vermelho "isto muda N
tamanhos" já cobre o risco.

## Contexto (por que era "Por tamanho")
No incidente de 24/09 a aba padrão era "Todos", e o campo vinha VAZIO com um "—". O Loponte achou que era o
campo do PP e mudou os 5 tamanhos da FREEDOM. O Plano 298 fez três coisas: (1) padrão "Por tamanho", (2) a
aba "Todos" pré-preenchida quando os tamanhos concordam e com aviso quando divergem, (3) a confirmação
vermelha "Mudar N tamanhos". Os itens (2) e (3) continuam e são o que torna seguro voltar o padrão.

## Regra nova (única mudança de comportamento)
Ao abrir o modal (`abrirEdicaoProduto`, `web/app-produto-editar.js`):
- **todos os tamanhos com o MESMO cheio e o MESMO promocional** → abre em **"Todos os tamanhos"**, com
  o campo já preenchido com esse preço (é o que `peAbaTodosHtml` já faz);
- **preços diferentes entre tamanhos** → abre em **"Por tamanho"**. Nesse caso a aba "Todos" não tem
  valor pra mostrar (nasce vazia com o aviso "preços diferentes entre tamanhos"), e abrir nela seria
  recriar o cenário do incidente.

Use a MESMA comparação de `peAbaTodosHtml` (cheio e promocional com `toFixed(2)`, só variações com SKU).
Extraia uma função pequena (ex.: `peAbaPadrao(vars)` → `'todos' | 'tamanho'`) e use-a nos dois lugares:
na declaração não importa, mas em `abrirEdicaoProduto` (linha do `PE_ABA_PRECO = 'tamanho'`) sim.
Atualize os comentários do Plano 298 nas linhas 24-30 e 90 para dizer o novo padrão e o porquê.

Nada muda em: pré-preenchimento, `data-pe-atual` (sem digitar, nada é enviado), aviso vermelho
`peAvisoVariosTamanhos`, backend. Produto com 1 variação só: tanto faz (as duas abas dão no mesmo);
siga a regra (preços "iguais" → "todos").

## Testes
- `deploy/test-produto-editar-dom.mjs`: o caso 10 hoje exige "Por tamanho" como padrão — reescrever para:
  (a) produto com preços iguais → abre em "Todos", campo cheio pré-preenchido, sem digitar = "Nada foi
  alterado"; (b) preços diferentes → abre em "Por tamanho"; (c) em "Todos", digitar um valor e salvar
  mostra a confirmação vermelha "Mudar N tamanhos".
- A mutação do Plano 298 (linha ~458, "aba padrão volta a ser 'todos'") perde o sentido. Troque por
  mutantes literais da regra nova: (1) sempre `'tamanho'`, que reprova (a); (2) sempre `'todos'`, que
  reprova (b).
- `deploy/test-produto-editar-layout.mjs` linha ~88: ajuste o comentário/asserção da aba padrão se ela
  depender disso.
- Os dois arquivos já estão registrados no `testes.yml`. Confirme que continuam lá.

## Verificação
Bancada ou prints 390/1280 com um produto de preços iguais (FREEDOM, 178 × 5) e um de preços diferentes
(COLISEU VANILLA, 98/128). Não precisa escrita real: o backend não muda.

## Entrega
Branch `plano-301-aba-padrao-todos`, PR draft "Plano 301: aba padrão de preço volta a 'Todos os
tamanhos' (quando os preços são iguais)". Me avise quando abrir.
