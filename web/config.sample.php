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

  // Login com Google — só o CLIENT ID (público). O client_secret NÃO é usado neste fluxo.
  // Origem JS autorizada no Google Cloud deve ser https://painelemaus.site
  'GOOGLE_CLIENT_ID' => '978074046802-ghim26c0p6u8bkh7vv7lvgovdiuqg91i.apps.googleusercontent.com',

  // Envio do código por e-mail (provedor escolhido: Resend)
  // IMPORTANTE: verifique o domínio painelemaus.site em resend.com/domains (registros SPF/DKIM no DNS)
  // antes de usar 'resend' — senão o envio retorna 403 "domain is not verified".
  'MAIL' => [
    'PROVIDER'       => 'resend',               // 'resend' | 'brevo' | 'log' (log só p/ teste local)
    'FROM_EMAIL'     => 'painel@painelemaus.site',
    'FROM_NAME'      => 'Painel Coletivo Emaús',
    'RESEND_API_KEY' => 're_xxxxxxxxxxxxxxxxxxxx',  // cole a chave send-only do Resend
    'BREVO_API_KEY'  => '',                      // (alternativa) se um dia trocar para Brevo
  ],
];
