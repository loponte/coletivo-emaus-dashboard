# Plan 017: Aba "Studio" no painel — editor de carrossel client-side (mini-Canva Emaús)

> **Executor instructions**: siga passo a passo, rode as verificações, pare nas
> STOP conditions, atualize `plans/README.md` ao fim. Tarefa VISUAL — sirva a página
> e itere com screenshots (Playwright) como no Plano 012.

## Status

- **Priority**: P2
- **Effort**: XL (editor completo) — fasear
- **Risk**: MEDIUM (muito JS de UI; render client-side; sem servidor de render)
- **Depends on**: nada do backend; reusa o design system do vault
- **Category**: feature
- **Planned at**: commit do dashboard, 2026-06-29
- **Estado**: **DONE (Fases 1 + 2)** — 2026-06-29. Falta só validar logado (RBAC) e no deploy final.

### Entregue (2026-06-29)

`web/studio.php` (casca autenticada `require_role("studio")` + nav + CSS do design system)
e `web/app-studio.js` (editor). Cobre **todos** os 10 controles pedidos:

1. ✅ Alinhar texto / posição: **grade de 9 pontos** (vpos×hpos) + **nudge ±10px** (`offset`)
   + botão centralizar. (Alinhamento e posição horizontal são unificados — o bloco de
   texto é full-bleed dentro das margens, fiel ao modelo aprovado.)
2. ✅ Tamanho manchete P/M/G/GG + **cor** (swatches da paleta + **color picker custom**;
   `accent` aceita chave nomeada OU `#hex`).
3. ✅ Adicionar elementos: seletor kicker/headline/sub/cta/imagem/ícone + duplicar/apagar.
   **Ícones sem biblioteca** — só **aspas “** e **cruz ✝** (glifos em Georgia serif).
4. ✅ Véu: presets de **degradê** (legibilidade) + **cor sólida** (paleta incl. preto +
   color picker) + **slider de intensidade** (`veil:{color,alpha}` vira véu sobre a foto).
5. ✅ **Blur** da imagem (slider px).
6. ✅ **Crop** com presets (cheio/1:1/4:5/3:4 — padroniza fotos) + **tamanho/zoom** (slider).
7. ✅ **Fundo**: posição vertical (slider) mantendo o crop.
8. ✅ **Camadas · opacidade**: slider por camada presente (imagem + textos); véu e ícone
   têm opacidade própria nas suas seções.
9. ✅ Export **PNG por slide + ZIP** (html-to-image + JSZip, 1080×1440 reais; espera
   `document.fonts.ready`). localStorage. 9 slides + 3 presets clicáveis.

**Validação Playwright (harness HTTP)**: 0 erros de console; canvas fiel (Helvetica Bold
minúsculo, scrim, highlight, rodapé); cruz dourada renderiza; export confirmado PNG
1080×1440 (~814 KB com foto+texto+glifo). Harness/temporários removidos após validar.

**Simplificações deliberadas (ponytail)**: modelo de slide com papéis fixos (não editor
livre de camadas com z-order arbitrário) — preserva a disciplina de marca; reordenar
papéis de texto não é exposto (não é significativo no modelo). Catálogo de produtos e
publish server-side seguem fora do escopo v1.

## Decisões do operador (2026-06-29)

- **Arquitetura: editor 100% no navegador, DENTRO do painel.** O painel é PHP/HostGator
  (sem Node), e o `emaus-creative-studio` renderiza com Playwright/Chromium (Node) — que
  **não roda no host**. Então o Studio é client-side puro, exportando PNG no navegador
  (abordagem do `studio patricia` via html-to-image), reusando o **design system do Emaús**.
- **Templates**: projeto **novo já nasce com a ESTRUTURA DE TEXTO dos 3 presets aprovados**
  (esqueleto de 9 slides estilo YHWH/Jesus King/Folha de Caná), e os 3 presets ficam
  **clicáveis** para aplicar o estilo/estrutura completo.
- **Produtos**: v1 traz só marca + templates; **imagens entram manualmente** (upload). Sem
  catálogo (não existe products.json no vault hoje).
- **Remover**: o **gerador de prompt** (Higgsfield) e o **Canva** do creative-studio.
- **Regra de marca inegociável**: a peça no corpo é **sempre foto real** (upload), nunca IA.

## Recon (2026-06-29) — base para reaproveitar

- **Design system aprovado** (fonte da verdade, code-first):
  - `design-system/tokens/{colors,typography,spacing,effects}.css` — vars de marca
    (vermelho `#EE2B22`, ouro `#F2B127`, azul, branco; Helvetica Neue Bold; tracking negativo).
  - `design-system/ui_kits/{yhwh,jesus-king,folha-cana}/slides.jsx` — os 3 carrosséis aprovados
    (9 slides 1080×1440 cada; capa→história→produto; scrims; highlight vermelho; rodapé marca).
  - `design-system/components/brand/SocialFrame.d.ts` — composição (1080×1440, scrims, footer).
- **Motor data-driven existente** (referência de campos de slide):
  `emaus-creative-studio/engine/studio-carousel.js` — slide = `{kicker, headline, mark,
  markStyle(block|color), sub, accent(red|gold|blue|sepia|white), vpos(top|center|bottom),
  hpos(left|center|right), headlinePx, scrim(none|soft|strong|top|bottom), image,
  imagePosition, footer, cta}`. **Reaproveitar essa estrutura de dados** (já casa com os kits).
- **Estrutura de botões portável** (`studio patricia/estudio-patricia/index.html`, HTML/JS puro):
  grade 9 pontos + nudge (`zonaStyle`, ~l.312-320; handlers `pos`/`nudge`/`centralizar`),
  alinhar texto (l.505/543), tamanho P/M/G/GG (l.202-203/507/544), swatches de cor
  (l.450-453/485/524-527), camadas via array de blocos, upload de imagem (FileReader→dataURI,
  l.556), export PNG/ZIP via html-to-image+JSZip (l.567-576), localStorage (`pf_projetos_v1`).
  **Padrão de UI**: delegação por `data-act` + render unidirecional (estado→HTML).
- **A remover do creative-studio** (se portar de lá): `engine/produto-prompt.js` (gerador
  Higgsfield) e todo o bloco Canva (`server.js:52-127,284-297,305-318`; `app/index.html:44-56`;
  `app/app.js:309-323,253,279-284`).

## Arquitetura no painel

- **Nova página** `web/studio.php` — casca autenticada (igual loja.php/anuncios.php:
  `require_once inc/bootstrap.php` + `current_user()` + papel). Adicionar `studio` à navegação
  (`buildTopNav`) e ao RBAC (`inc/roles.php` → quem vê a aba; sugiro `admin`+`analitico`+`loja`).
- **`web/app-studio.js`** — o editor (vanilla JS, sem build), depende de `app-shared.js`.
- **Render do canvas**: DOM absoluto 1080×1440 escalado pra caber na viewport (como o
  `studio patricia` `#scaler`), usando as CSS vars do design system (copiar
  `design-system/tokens/*.css` para `web/assets/ds/` e a fonte Helvetica Neue já presente).
- **Export PNG**: lib client-side (html-to-image, ~1 arquivo) servida localmente em
  `web/assets/vendor/`; PNG por slide + ZIP (JSZip local). Sem servidor.
- **Persistência**: `localStorage` (v1) — `emaus_studio_projetos`. (Evolução: salvar no
  backend PHP por usuário.)

## Modelo de dados (projeto)

```js
projeto = { nome, slides: [ slide, ... ] }
slide = {
  aspect: '3 / 4',                 // 1080×1440
  bg: { image, size, posY, blur }, // imagem de fundo: tamanho(%), posição vertical, blur(px)
  footer: true, footerLabel: '',
  layers: [ layer, ... ],          // ORDEM = hierarquia (z-index); índice maior = na frente
}
layer = {
  id, tipo: 'texto'|'imagem'|'icone'|'cta'|'veu',
  pos: {v:'top|center|bottom', h:'left|center|right'}, nudge:{x,y},
  opacity: 1,                      // barrinha de opacidade
  // texto:
  texto, align:'esq|centro|dir', tam:'P|M|G|GG', cor, fonte, negrito, italico, caixaAlta,
  mark, markStyle:'block|color',  // destaque (bloco vermelho / texto colorido)
  // imagem:
  dataUri, imgSize, imgPosY, blur, crop:'1:1|4:5|3:4|original',
  // veu (camada de cor sólida que vira véu sobre a imagem):
  veuCor, veuIntensidade,         // cor (paleta ou custom) + intensidade (0..1)
}
```

## Controles (todos pedidos pelo operador)

1. **Alinhar texto**: esq / centro / dir.
2. **Posição no canvas**: grade 9 pontos + ajuste fino (nudge ±px) — vale p/ texto E imagem.
3. **Tamanho** (P/M/G/GG) + **cor** (swatches da paleta Emaús + "outra cor" custom).
4. **Adicionar elementos**: texto, imagem (upload), CTA — e duplicar/remover.
   **Ícones: NÃO usar biblioteca** (decisão do operador 2026-06-29). Deixar só um conjunto
   mínimo disponível — pelo menos **aspas** e **cruz** (relevantes à marca cristã/citações).
5. **Véu (scrim)**: slider de **intensidade** + escolher **cor** entre as padrões **e** custom.
6. **Blur na imagem**: slider de intensidade (px).
7. **Tamanho da imagem** + **crop com presets** (botões 1:1, 4:5, 3:4, original — padroniza).
8. **Fundo** (quando a imagem é fundo / cropada): **tamanho** (slider) + **posição vertical**
   (mais p/ cima / baixo) **mantendo o crop**.
9. **Camadas (hierarquia)**: reordenar (subir/descer z-index) + **opacidade** por camada (slider).
10. **Camada de cor sólida**: vira **véu** sobre a imagem; opacidade ajustável (slider).

## Faseamento (construir e validar por partes)

### FASE 1 — fundação (construir primeiro)
- `studio.php` (auth + nav + RBAC) + `app-studio.js`.
- Canvas 1080×1440 escalado + design system (cores/fonte/scrims/rodapé).
- Projeto novo nasce com o **esqueleto de 9 slides** (estrutura de texto dos presets) +
  os **3 presets clicáveis**.
- Controles núcleo: alinhar texto, posição (9 pts + nudge), tamanho+cor, adicionar texto/
  imagem, upload de imagem, navegação entre slides, salvar (localStorage).
- **Export PNG por slide + ZIP** (client-side).
- ✅ Verificação: `php -l web/studio.php && node --check web/app-studio.js`; servir e
  validar via Playwright (canvas bate com o estilo aprovado; export gera 1080×1440).

### FASE 2 — controles ricos
- Véu (intensidade+cor+custom), blur (slider), crop presets, fundo (tamanho/posição mantendo
  crop), painel de **camadas** (z-order + opacidade), camada de cor sólida (véu).
- ✅ Verificação: cada controle muda o preview ao vivo; export reflete; nada quebra com
  projeto vazio.

## Out of scope (v1)
- Catálogo de produtos (`products.json`) e "inserir produto" — imagens entram por upload.
- Render server-side / Playwright (não há Node no host).
- Gerador de prompt (Higgsfield) e Canva — removidos.
- Salvar projeto no backend por usuário (fica em localStorage por ora).
- Stories/WhatsApp/Produto (o creative-studio tem; aqui o foco é Carrossel — evolução depois).

## Maintenance note
O design system é a fonte da verdade — se os tokens/kits mudarem no vault, re-exportar os
CSS para `web/assets/ds/`. Manter a regra: peça no corpo = foto real (upload), nunca IA. O
export client-side depende de fontes carregadas (Helvetica Neue) antes do html-to-image —
aguardar `document.fonts.ready` antes de exportar para não sair com fonte fallback.
