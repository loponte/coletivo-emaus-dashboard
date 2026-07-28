# Go-live da autenticação do painel

Login por **código no e-mail (Resend)** + **Entrar com Google**, com **papéis** (admin / analítico / loja / membro) e página de **administração**. Substitui o Basic Auth.

Tudo já está **construído e testado localmente** (PHP 8.5). Faltam 2 passos que dependem do servidor.

## Pré-requisitos (já feitos ✅)
- Resend: domínio `painelemaus.site` **verificado** (envio real testado, 200).
- Google OAuth Client ID criado (origem `https://painelemaus.site`).
- cPanel com PHP **≥ 7.4** (recomendado 8.x) — confira em *Selecionar versão do PHP*.

## Passo 1 — Subir os segredos (FORA do public_html)  ← só você faz
No **cPanel → Gerenciador de Arquivos**, em `/home3/anto0449/` (a pasta que CONTÉM `public_html`):
1. Crie o arquivo **`painel-config.php`** com o conteúdo de `dashboard/.painel-config.prod.php` (te passo o conteúdo no chat — tem a chave do Resend e o `OTP_PEPPER`).
2. Crie a pasta **`painel-data/`** (o app cria sozinho se tiver permissão, mas pode criar à mão). O banco SQLite e as fichas vivem aqui.

> Importante: `painel-config.php` e `painel-data/` ficam **ao lado** de `public_html`, **nunca dentro**. Assim não são públicos nem sobrescritos por deploy.

## Passo 2 — Publicar o código
`./deploy/deploy-manual.sh` (SFTP) sobe `web/` — inclui `.php`, `inc/`, `api/` e o `.htaccess`
que tira o Basic Auth. **Não conte com o GitHub Actions**: todo run morre em
`startup_failure` por billing da conta (o `daily.yml` foi removido em 27/07 por isso).

Dado é caminho separado: `./deploy/deploy-data.sh` sobe `web/data/*.json`, servidos pelo
`api/data.php` com checagem de papel. Pedido/produto/estoque não passam por aqui — chegam
por webhook da Loja Integrada direto no sqlite do host (ver README, tabela "quem mantém o
painel atualizado").

## Passo 3 — Validar no ar
1. Acesse `https://painelemaus.site` → deve cair em **login.php**.
2. Entre com **loponteoficial@gmail.com** → chega o **código por e-mail** (Resend) → dashboard.
3. Teste **Entrar com Google** (funciona no domínio real).
4. Em **Administração**, cadastre os usuários reais (admin / analítico / loja / membro).

## Papéis
| Papel | Orgânico | Anúncios | Loja | Ficha | Admin |
|-------|:-:|:-:|:-:|:-:|:-:|
| admin | ✓ | ✓ | ✓ | ✓ | ✓ |
| analítico | ✓ | ✓ | ✓ | ✓ | ✗ |
| loja | ✗ | ✗ | ✓ | ✗ | ✗ |
| membro | ✗ | ✗ | ✗ | ✗ | (sem páginas ainda) |

## Limpeza opcional no servidor (depois do go-live)
- Apagar os antigos `index.html`, `anuncios.html`, `loja.html`, `ficha.html` e `.htpasswd` do `public_html` (o `.htaccess` já redireciona `.html → .php` e nega `.htpasswd`, então é só faxina).

## Reverter (se algo der errado)
- Restaurar o `.htaccess` antigo (com Basic Auth) e os `.html` por FTP. O `painel-config.php` e o banco podem ficar — não atrapalham o site estático.

## Segurança (resumo)
Allowlist de e-mails · OTP hasheado (sha256+pepper), uso único, expiry 10min, rate-limit · Google verificado pelas chaves públicas + OTP como 2º fator · sessão HttpOnly/Secure/SameSite + timeouts + papel revalidado no banco · CSRF nas mutações · dono intocável · segredos e banco fora do docroot · HTTPS/HSTS.
