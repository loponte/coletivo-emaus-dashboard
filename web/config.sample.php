<?php
/* config.sample.php — MODELO do arquivo de segredos.
   COPIE para FORA do docroot como:  /home3/anto0449/painel-config.php
   (nunca dentro de public_html, nunca no git). Preencha e salve.

   Caminhos do servidor HostGator:
     docroot   = /home3/anto0449/public_html
     segredos  = /home3/anto0449/painel-config.php   (este arquivo, fora do docroot)
     banco     = /home3/anto0449/painel-data/app.sqlite
*/

return [
  'APP_NAME'   => 'Painel Coletivo Emaús',
  'OWNER_EMAIL'=> 'loponteoficial@gmail.com',   // dono — sempre admin, não pode ser removido
  'OWNER_NAME' => 'Loponte',

  // Banco e armazenamento — SEMPRE acima do docroot:
  'DB_PATH'  => '/home3/anto0449/painel-data/app.sqlite',
  'DATA_DIR' => '/home3/anto0449/public_html/data',          // JSONs do dashboard (lidos pelo proxy)
  'PRIV_DIR' => '/home3/anto0449/painel-data',               // logs/uso interno
  'FICHA_DIR'=> '/home3/anto0449/painel-data/fichas',        // fichas salvas (fase do cutover)
  'CLIENTES_DB_PATH' => '/home3/anto0449/painel-data/clientes.sqlite',  // banco de clientes/pedidos (Plano 060/061) — escrito só pelo coletor Python; PHP só lê
  'LOJA_WEBHOOK_TOKEN' => '',  // segredo compartilhado p/ verificar o webhook de pedidos da LI (Plano 063)
                               // gerar com: openssl rand -hex 32 — mesmo valor cadastrado via
                               // collector/registrar_webhook.py (--token). NUNCA comitar o valor real.

  // Bling — vendas de loja física (Planos 232 e 244). CLIENT_ID/SECRET = os do app no portal
  // do Bling (mesmos do collector/.env); o SECRET também assina o webhook. IMPORT_TOKEN protege
  // api/bling_import.php (openssl rand -hex 32; = BLING_IMPORT_TOKEN do collector/.env).
  // VENDEDORES: id do vendedor no Bling => nome, como o painel deve mostrar.
  // TOKEN_PATH: JSON do token OAuth (mesmo formato do collector/bling_token.json), FORA do
  // docroot; o PHP refresca e regrava sozinho. Default: PRIV_DIR/bling_token.json.
  'BLING_CLIENT_ID'     => '',
  'BLING_CLIENT_SECRET' => '',
  'BLING_IMPORT_TOKEN'  => '',
  'BLING_VENDEDORES'    => [ /* '15596367496' => 'Alan Vinicius Pereira Silva', */ ],
  'BLING_TOKEN_PATH'    => '/home3/anto0449/painel-data/bling_token.json',
  // Plano 250: id da unidade em pedidos de balcão (203136992 na Emaús); vazio = não manda `loja`.
  'BLING_LOJA_ID'       => '',
  // Plano 254: espaçamento mínimo entre chamadas ao Bling, entre PROCESSOS (arquivo com flock em
  // PRIV_DIR). Teto do Bling = 3 req/s por app; 0,4 s = 2,5 req/s. Só mexa se voltar HTTP 429.
  'BLING_THROTTLE_S'    => 0.4,
  // Plano 254: token do sync automático do Financeiro. O workflow financeiro-sync.yml (GitHub
  // Actions, a cada 15 min) manda no header X-Sync-Token; só libera POST action=sync, sem sessão.
  // Gerar com: openssl rand -hex 32 — mesmo valor do secret PAINEL_SYNC_TOKEN. Vazio = cron desligado.
  'FINANCEIRO_SYNC_TOKEN' => '',
  // Plano 256: URL pública do próprio painel — a cutucada dos webhooks (financeiro_cutucar_sync)
  // dispara o sync chamando a si mesmo. Vazio = cutucada desligada (fica só o cron do Actions).
  'PAINEL_URL'            => 'https://painelemaus.site',

  // Segredo do api/bot_cliente.php — o bot de WhatsApp (a Manu) consulta, por TELEFONE, o
  // PRIMEIRO NOME do cliente e há quantos dias ele comprou. Plano 165 do repo `whatsapp-bot`.
  // Gerar com: openssl rand -hex 32. Vazio = a rota devolve 401 pra todo mundo (feature desligada).
  // ⚠️ NÃO reuse o LOJA_WEBHOOK_TOKEN: aquele está cadastrado na Loja Integrada e saiu do nosso
  // controle. Este vive só entre o painel e o .env do bot (BOT_API_PAINEL_TOKEN).
  'BOT_API_TOKEN' => '',

  // OP / QR da ficha (Plano 104).
  // Segredo p/ assinar o link do QR — gere com: openssl rand -hex 32
  'OP_TOKEN_SECRET' => '',
  // Base do link que o QR abre. RECOMENDADO: o subdomínio op.painelemaus.site
  // (o Plano 105 o cria no cPanel apontando pro mesmo docroot). Isso isola o
  // cookie de sessão do painel — que é host-only (domain='' em inc/auth.php:38) —
  // da página pública do chão de fábrica. op.php responde nos DOIS hosts, então
  // o link do domínio principal também funciona como fallback.
  'OP_BASE_URL' => 'https://op.painelemaus.site/op.php',

  // Sessão
  'SESSION_NAME'     => 'PAINELSID',
  'SESSION_IDLE'     => 24 * 3600,   // expira após 24h sem uso
  'SESSION_ABSOLUTE' => 24 * 3600,   // expira 24h após o login, sempre
  // save_path PRÓPRIO (fora do /tmp compartilhado). Em hospedagem compartilhada
  // (HostGator) o GC de sessão de outras contas apagava o arquivo cedo → logout
  // em ~10 min. Aponte para um diretório privado acima do docroot. Ex.:
  'SESSION_PATH'     => '/home3/SEU_USUARIO/painel-data/sessions',

  // OTP (código por e-mail)
  'OTP_PEPPER'       => 'TROQUE-por-uma-string-aleatoria-longa',  // openssl rand -hex 32
  'OTP_TTL'          => 600,   // validade do código (s)
  'OTP_MAX_ATTEMPTS' => 5,     // tentativas erradas antes de invalidar
  'OTP_MAX_SENDS'    => 5,     // envios por janela
  'OTP_RESEND_WINDOW'=> 3600,  // janela do rate-limit (s)

  // Loja Integrada — credenciais da API (v1). Valores saem do collector/.env.
  // NUNCA comite os valores; o config.sample documenta só os nomes.
  'LOJA_API_KEY' => '',   // = LOJA_API_KEY do collector/.env
  'LOJA_APP_KEY' => '',   // = LOJA_APP_KEY do collector/.env

  // Plano 296 — edição de produto (preço/nome/ativo/foto pela LI; estoque pelo Bling).
  // PADRÃO FECHADO: sem esta chave (ou qualquer valor fora de 'admin'/'on'), api/
  // produto_acoes.php recusa TUDO com 403 — não é só o botão que some no front.
  //   'off'   -> ninguém edita (padrão de deploy — nada muda pra ninguém).
  //   'admin' -> só o papel admin (liberação controlada, 1ª etapa em produção).
  //   'on'    -> PRODUTO_EDITORES (admin/gestor — ver inc/roles.php).
  'EDICAO_PRODUTO' => 'off',

  // Plano 296 (adendo T0, 24/09) — a ação 'preco' sempre grava a LI (site) e o vínculo
  // da loja no Bling (os dois nunca sincronizam sozinhos, medido em produção). Esta
  // chave controla um TERCEIRO alvo: o preço BASE do Bling (balcão) — decisão pendente
  // do Loponte, então PADRÃO FECHADO (false = balcão não muda pela edição do painel).
  'PRECO_ATUALIZA_BALCAO' => false,

  // Login com Google — só o CLIENT ID (público). O client_secret NÃO é usado neste fluxo.
  // Origem JS autorizada no Google Cloud deve ser https://painelemaus.site
  'GOOGLE_CLIENT_ID' => '978074046802-ghim26c0p6u8bkh7vv7lvgovdiuqg91i.apps.googleusercontent.com',

  // Envio do código por e-mail (provedor escolhido: Resend)
  // IMPORTANTE: verifique o domínio painelemaus.site em resend.com/domains (registros SPF/DKIM no DNS)
  // antes de usar 'resend' — senão o envio retorna 403 "domain is not verified".
  'MAIL' => [
    // Obrigatório. Sem este valor (ou com valor fora da lista) o envio FALHA de
    // propósito — antes caía em 'log' silenciosamente e trancava todo mundo para
    // fora sem erro (plano 175).
    'PROVIDER'       => 'resend',               // 'resend' | 'brevo' | 'log' (log só p/ teste local)
    'FROM_EMAIL'     => 'painel@painelemaus.site',
    'FROM_NAME'      => 'Painel Coletivo Emaús',
    'RESEND_API_KEY' => 're_xxxxxxxxxxxxxxxxxxxx',  // cole a chave send-only do Resend
    'BREVO_API_KEY'  => '',                      // (alternativa) se um dia trocar para Brevo
  ],
];
