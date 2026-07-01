# Planejamento — Painel, Vendas & Automação (Reunião 30/06/2026)

Pedido: 30 de junho de 2026
Status: 💡 Criando
Tags: ❗Urgente

<aside>
🗓️

**Reunião:** 30/06/2026 · 17h27 (2h27 de duração) — Lucas Loponte Feijó (dev) + Coletivo Emaús (gestão)

**Tema central:** transformar o **Painel do Emaús** ("tudo em um") na **base de tudo** — espelho da Loja Integrada, motor das metas de venda e futura fonte do bot de WhatsApp.

**Como ler:** cada tópico tem um bloco **🗣️ Da reunião** e uma lista **✅ O que fazer**. Os pontos mais complexos têm a narrativa inteira dentro de um *toggle* ▸.

</aside>

---

## 🧠 A tese da reunião (leia isto primeiro)

<aside>
🎯

O recado que o Coletivo repetiu a reunião toda: **"o cérebro tá gordinho"** — tem informação demais, robustez demais, mas falta **direção** e **prática**. A frase-chave: **"tudo tem que desaguar na venda"**. Objetivo imediato: chegar no **"ponto zero"** (gestão espelhada + sugerindo venda) *antes* de partir pro site novo ou pro bot.

</aside>

- Narrativa completa da tese
    
    > "Nós estamos construindo algo bem robusto, mas o que eu não consigo pôr em prática é como pôr essa robustez para caminhar."
    > 
    
    O Coletivo cobra execução: de que adianta ter uma porrada de coisa se não vira venda? Todas as decisões da reunião giram em torno de **priorizar o que gera faturamento** e deixar de lado o que consome energia sem retorno claro.
    
    *"se eu tô fazendo todo mundo ganhar dinheiro, eu vou ser o único que não vai ganhar nada?"* — a ideia é que Lucas, Larissa e a equipe ganhem porcentagem, o dinheiro volte pra história e vire um giro contínuo. O painel, quando robusto, pode virar produto por assinatura.
    

## 🏷️ Legenda de prioridades

| Nível | Significado | Prazo |
| --- | --- | --- |
| 🔴 **Urgente** | A base de tudo. Sem isso, nada anda. | "Amanhã" / esta semana |
| 🟠 **Alta** | Fecha o "ponto zero" e o fluxo de conteúdo. | Logo em seguida |
| 🟡 **Média** | Aprimora e organiza. Já em uso parcial. | Em paralelo |
| 🟢 **Futuro** | Depende da base pronta. | Quando a gestão estiver "redonda" |

---

# 🔴 URGENTE — a base de tudo

<aside>
🔴

No resumo final, o Coletivo cravou: **"deixa redondo esse cara — Vendas e Clientes — porque é o que a gente mais precisa saber o que tá acontecendo."**

</aside>

## 1. Unificar "Loja Integrada" + "Gestão da Loja"

<aside>
🗣️

Ficaram **duas páginas fazendo a mesma coisa**. A Gestão já ficou bem melhor, então a ideia é **unificar tudo na Gestão**. A parte de **Clientes** sai da aba antiga e vai pra Gestão — lá ele **renderiza em tempo real** (não sobrecarrega o site com 1000+ cadastros).

</aside>

- [ ]  Unificar Loja Integrada e Gestão da Loja em um só lugar
- [ ]  Mover **Clientes** para dentro da Gestão (render em tempo real)
- [ ]  Levar todas as alterações pendentes da Loja Integrada junto

## 2. Deixar "Vendas" e "Clientes" redondos

<aside>
🗣️

Esses dois são **"a base de tudo"**. É o que o bot vai puxar depois, e o que a gestão precisa enxergar todo dia.

</aside>

- [ ]  Estabilizar a aba de **Vendas** (ver detalhes na seção 🟠 nº 4)
- [ ]  Estabilizar o módulo de **Clientes** (ver detalhes na seção 🟠 nº 5)

## 3. Reduzir o custo da API para 1× por dia

<aside>
🗣️

Hoje o site atualiza **3× ao dia** e isso puxa grana. Decisão: **cair para 1× ao dia**. Lucas já limitou usando o **Sonnet** (versão intermediária) com teto.

</aside>

- [ ]  Trocar a frequência de atualização de 3×/dia para **1×/dia**
- [ ]  Manter o limite/teto de gasto no console

<aside>
💰

**Números ditos na reunião (conferir):** orçamento de ~**R$500/mês** para a API; ~**R$200** no console duraram **3 dias** rodando 3×/dia.

</aside>

---

# 🟠 ALTA — fecha o "ponto zero"

## 4. Sistema de Metas de Venda

<aside>
🗣️

O **Claude analisa o histórico dos últimos ~5 anos** (2020→2025) e **cria uma meta mensal para 2026 (jul→dez)**. Também analisa jan→jun/2026 e diz **se a gente está adiantado ou atrasado**. A meta é baseada no histórico E no **estoque atual** (nº de produtos e R$).

</aside>

- [ ]  Puxar histórico de venda de 2020/21 → 2025
- [ ]  Gerar meta mensal jul→dez/2026 baseada em histórico **+ estoque atual (unidades e R$)**
- [ ]  Comparar jan→jun/2026 vs. anos anteriores → "adiantado ou atrasado?"
- [ ]  O sistema **sugere ações de venda como tarefas** (desconto, "compre 3", promoção)
- [ ]  Bater o **faturamento do dia** apenas com **pedidos aprovados/pagos** (nunca pendente)
- [ ]  Meta **semanal** (2–3 dias é pouco pra medir)
- [ ]  **Não virar chat** (queima token). Pré-gerar dados em cards e atualizar 1×/dia
- Narrativa completa — como a meta deve funcionar
    
    Exemplo do Coletivo: o sistema fala *"Tom, para não perder o ano, você precisa faturar ~R$180.000/mês de julho a dezembro"*. **Valor foi exemplo dito na hora — precisa ser confirmado.**
    
    *"baseado no teu estoque, você tá com esses produtos parados desde tal data, eu sugiro para julho: dar desconto especial nos produtos X, fazer promoção compre-leve-3"* — e isso vira **tarefa**.
    
    **Períodos de venda dentro do mês** (pedir pro Claude validar):
    
    | Período do mês | Força de venda |
    | --- | --- |
    | Dia 1 a 10 | Mais forte |
    | Dia 11 a 20 | Segundo |
    | Dia 21 a 30 | Mais fraco |
    
    **Sazonalidade Brasil (confecção):** Out/Nov/Dez são os mais fortes (Dez é o pico); Jan/Fev os mais fracos.
    
    Custo: **não fazer disso um chat aberto** (token, token, token). O Claude **pré-gera os dados em cards** e a gente só muda os filtros — gasta o cloud **uma vez**, atualiza 1×/dia.
    

## 5. Módulo de Clientes + resgate

<aside>
🗣️

Três recortes: **Top 20 clientes**, **clientes de atacado** e **clientes inativos há muito tempo**. Tem cliente com último pedido em 2017 — "potencial de compra". O resgate é o que o bot/SDR vai fazer depois (pelo **CPF** dá pra achar tudo).

</aside>

- [ ]  Aba/visões de Clientes: **Top 20**, **Atacado**, **Inativos**
- [ ]  Corrigir bug: **filtro travado no "motoboy"** deixou de fora pedidos Sedex/atacado
- [ ]  Migrar Clientes para a Gestão (render em tempo real — tem ~1.114 cadastros)
- Narrativa completa — bug do "motoboy" e o resgate
    
    Ao abrir os clientes, só apareceu 1 no varejo. Motivo: Lucas tinha **limitado a busca por "motoboy"**, e vários pedidos foram por **Sedex/atacado**. A correção é **jogar Clientes pra Gestão**, que renderiza na hora.
    
    O Coletivo mostrou um pedido de 2017: *"nem sabe se o cara tá vivo, se o número existe, mas é um potencial cliente"*. Lucas: **"espelhei tudo justamente pra isso — o bot vai pegar esses caras. Pelo CPF nós acha tudo do cara."**
    

## 6. Fluxo de Carrossel + ocultar o Estúdio

<aside>
🗣️

**Decisão-chave:** o Estúdio ("Canva interno" feito do zero) foi **vetado pelo Coletivo** — *"não vejo futuro nesse cara, a gente já tem o Canva"*. O carrossel é **o maior vendedor**, então priorizar o fluxo. Caminho combinado: Claude gera o **plano + prompts**, aprova **de 3 em 3**, **Higgsfield gera as imagens** uma a uma, e o **texto ajusta no Canva** (template pronto).

</aside>

- [ ]  **Ocultar** o Estúdio interno (não apagar)
- [ ]  Criar **pasta compartilhada de design (Google Drive)** com design system pronto
- [ ]  Cada pessoa conecta o Claude (conta Coletivo Emaús) à pasta; usar [**CLAUDE.md**](http://CLAUDE.md) pra dar direção
- [ ]  Fluxo de prompts: Claude gera → **aprovar de 3 em 3**
- [ ]  Imagens: **Higgsfield**, **GPT Image 2 (está ilimitado)**, uma a uma
- [ ]  **Texto:** ajustar no **Canva** (template em branco salvo)
- [ ]  Lucas estudar: dá pra linkar **API do Higgsfield** sem custo extra?
- Narrativa completa — por que o Estúdio saiu e como fica o fluxo
    
    O Lucas construiu o Estúdio em HTML do zero: presets, posicionamento de texto (kicker, headline, 9 pontos) e detecção de personagem pra tirar texto da cara do modelo. A intenção: controle total + limitar o operador pra ninguém queimar crédito.
    
    O Coletivo discordou: (1) o Canva já existe — reinventar a roda é o mesmo vício que pode se repetir em tudo; (2) o Estúdio ficou mecânico e com bugs (mexia elementos juntos, exportava cortado). Detalhe que selou: **o Claude não tem "subusuário"** — melhor ocultar e usar pasta + [CLAUDE.md](http://CLAUDE.md).
    
    **Fluxo combinado (que deu certo no projeto "Roy"):**
    
    1. Claude gera um plano com todos os prompts.
    2. A pessoa **aprova de 3 em 3** — resolve o problema de "8 de uma vez tudo errado".
    3. Imagens vão pro **Higgsfield**. **GPT Image 2 está ilimitado** — seguro usar.
    4. O texto é ajustado no **Canva** (template em branco — a pessoa só importa as imagens).
    
    Dúvida em aberto: o computador do Higgsfield provavelmente **precisa pagar à parte**. Enquanto isso, gerar imagem uma a uma resolve.
    

## 7. Ações Pendentes — corrigir + botão "Ignorar"

<aside>
🗣️

**Ações Pendentes ainda não atualizam** (precisa arrumar). Falta botão **"Ignorar"**: produto que o Coletivo não vai agir vai pra **"Ações ignoradas"** (fica 30 dias — dá pra restaurar se mudar de ideia).

</aside>

- [ ]  Corrigir atualização das **Ações Pendentes**
- [ ]  Adicionar botão **Ignorar**
- [ ]  Criar área **Ações ignoradas** (30 dias, com opção de restaurar)

---

# 🟡 MÉDIA — aprimorar e organizar

## 8. Estoque & Produtos — validade, mínimo, parados

<aside>
🗣️

O sistema tem que virar um **guia de ação sobre o estoque**: registrar data de entrada/reposição; alertar **estoque mínimo** ("Metanoia bateu 10 → vermelho → repor"); apontar **produto parado** ("100 camisetas Testy → faz conteúdo especial"); produto velho no site → "manda embora".

</aside>

- [ ]  Registrar **data de entrada/reposição** de cada produto
- [ ]  Criar **"validade"** do produto (quando começa a esfriar) e medir efeito das campanhas
- [ ]  **Estoque mínimo** com alerta vermelho
- [ ]  Sugerir **ação de conteúdo** para produtos parados
- [ ]  Sinalizar produtos **há muito tempo no site** para "mandar embora"

<aside>
🧹

**Faxina de dados:** o espelho está puxando **produtos sem nome / de teste / inativos não apagados** da Loja Integrada. Limpar na integração.

</aside>

## 9. Ficha Técnica — tag Emaús, cores, tamanho infantil

<aside>
🗣️

A ficha **já está em uso** (Larissa usou e salvou — banco de dados no site). Faltam: **tag do Emaús** (logo), **campo de cor** com código, **tamanho infantil**, e comportamento do **DTF** (sem cor).

</aside>

- [ ]  Campo **tag Emaús** — escolher **um** logo por vez (walk *ou* mouse, não os dois)
- [ ]  Campo de **cor**: quadradinho pintado + **código/tag** pela tabela, até **5 cores**
- [ ]  **DTF**: some a opção de cor
- [ ]  Adicionar **tamanho infantil**
- [ ]  Nomes de cor (rosa, pink, fúcia) casando por **código** mesmo com impressora P&B

<aside>
✅

**Ganho da reunião:** a Larissa **já está criando fichas** — "primeira maçã colhida". Ficha física entregue com anotações extras para complementar a digital.

</aside>

<aside>
🟠

**Pendência:** cor **laranja** ("Maria Laranja") — confirmar com Lucas se já está na malha/tabela.

</aside>

## 10. Orgânico & Anúncios — ajustes e estudo

<aside>
🗣️

**Coletivo assume o Orgânico e os Anúncios** — vai estudar para tomar decisões. O painel já sugere o que escalar e pausar. Insight: **quanto menor o vídeo, maior a retenção → mais alcance**. Recomendação: **30–40s** em vez de 1 min.

</aside>

- [ ]  Corrigir seções que não atualizam: **"Retenção de vídeo"** e **"conteúdos que já bombaram"**
- [ ]  Manter o **diagnóstico + maior gap**
- [ ]  Coletivo estuda Orgânico e Anúncios para decisões de campanha
- [ ]  Padronizar vídeos em **30–40s**

---

# 🟢 FUTURO — depende da base pronta

<aside>
🟢

Lucas: **"o painel todo tem que ficar redondo antes"**. O que está aqui só entra quando Vendas + Clientes + Gestão estiverem estáveis.

</aside>

## 11. Bot de WhatsApp / SDR (humanizado)

<aside>
🗣️

Não pode ser **"só mais um robozinho"** — tem que pegar o **tom de voz** da marca. Lucas já estruturou um **humanizador** com a forma como vocês escrevem. O bot junta tudo (estoque, produtos, clientes, anúncios), resgata inativos e, se der certo, *"a pessoa não vai nem perceber que é um robô"*. Usa engenharia social e persuasão, gera checkout e manda pagar — e **atualiza a loja na hora**.

</aside>

- [ ]  Puxar todos os dados do painel — o painel é a memória
- [ ]  Passar toda a escrita pelo **humanizador** (tom de voz Coletivo Emaús)
- [ ]  SDR: contatar clientes inativos por WhatsApp (resgate)
- [ ]  Persuasão + gerar pagamento + atualizar loja automaticamente
- [ ]  **Pré-requisito:** Vendas + Clientes "redondos"

## 12. Migração para Shopify (2 APIs simultâneas)

<aside>
🗣️

Estrutura feita **agnóstica de API** — mudar seria "só tacar". Mas **clientes não podem ser exportados** (LGPD). Então a Loja Integrada fica — vão rodar **duas APIs ao mesmo tempo**: clientes na Loja Integrada e produtos no Shopify. O site novo só entra **depois** do ponto zero.

</aside>

- [ ]  Manter Loja Integrada pelos **clientes** (não migráveis por LGPD)
- [ ]  Migrar **produtos** para o Shopify quando a base estiver pronta
- [ ]  Validar se o formato do Shopify bate com o da Loja Integrada
- [ ]  **Não** implementar o site novo antes do "ponto zero"

## 13. Infra própria + produto por assinatura

<aside>
🗣️

Hoje estão no cloud porque não têm servidor próprio — servidor pode ser o próximo passo. Sonho maior: **vender o painel por assinatura** pra outras pessoas.

</aside>

- [ ]  Avaliar **servidor próprio** como próximo passo de infra
- [ ]  Estruturar acesso por papéis: ADM (Coletivo, Lucas), Larissa (só a loja), etc.
- [ ]  Estudar o modelo de **painel por assinatura**

---

# 📌 Decisões-chave da reunião

| Tema | Decisão |
| --- | --- |
| Estúdio interno | **Ocultar** (não apagar). Usar Canva + pasta compartilhada. |
| Duas páginas da loja | **Unificar** na Gestão; mover Clientes pra lá. |
| Custo de API | **1×/dia** (não 3×). Sonnet com teto. |
| Geração de imagem | **Higgsfield**, uma a uma, **GPT Image 2** (ilimitado). |
| Texto do carrossel | Manter como gerado e **ajustar no Canva**. |
| Fluxo de prompts | Aprovar **de 3 em 3**. |
| Motor de IA do site | **Claude** — saiu do Gemini ("não tinha norte"; Claude tem memória). |
| Prioridade nº 1 | **Vendas e Clientes** redondos. |

# ✅ Ganhos & observações

<aside>
✨

- **Ficha técnica no ar** e já usada pela Larissa (banco de dados salvando).
- **Gestão de produto/estoque** funcionando: cria produto → muda estoque na Loja Integrada; busca por nome/SKU; ajusta estoque por variação.
- **Arquitetura de custo esperta:** "cérebro forte" planeja + "executor fraquinho" executa. Sistema de memória economizou **~24 mil tokens** hoje e reduziu **~90% do custo** — *números ditos na reunião, conferir.*
</aside>

<aside>
🔎

**Sobre esta versão:** montado a partir da transcrição automática da reunião (Gemini), com muitos erros de reconhecimento de voz. Termos normalizados: *Claude* (Cloud/Cláudio), *Higgsfield* (Rigsfield/Rick Shield), *Canva* (câmbio/canvo), *API* (PI), [*CLAUDE.md*](http://CLAUDE.md) (cloud MD). Números soltos estão marcados como **"vale conferir"**.

</aside>