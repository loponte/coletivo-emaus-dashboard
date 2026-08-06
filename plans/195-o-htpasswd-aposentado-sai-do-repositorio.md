# Plano 195: O .htpasswd aposentado sai do repositório

> **Instruções para o executor**: siga o plano passo a passo. Rode TODOS os
> comandos de verificação e confirme o resultado esperado antes de avançar. Se
> acontecer qualquer coisa da seção "Condições de PARADA", pare e reporte — não
> improvise. Ao terminar, atualize a linha deste plano em `plans/README.md`.
>
> **Checagem de deriva (rode primeiro)**:
> `git diff --stat 28dc3f3..HEAD -- web/.htpasswd web/.htaccess .gitignore`
> Divergência com os trechos de "Estado atual" = condição de PARADA.

## Status

- **Prioridade**: P1
- **Esforço**: S (a remoção) — a rotação depende de terceiros
- **Risco**: LOW — nenhum código lê o arquivo
- **Depende de**: nenhum
- **Categoria**: security
- **Planejado em**: commit `28dc3f3`, 2026-08-06

## Por que isso importa

`web/.htpasswd` está **versionado no git** e contém três pares
usuário:hash de senha (bcrypt). Confirmado com `git ls-files web/.htpasswd`.

O Basic Auth que o usava foi **substituído pela sessão PHP** — o próprio
`web/.htaccess:2-3` declara isso:

```apache
# Painel Coletivo Emaús — autenticação por SESSÃO PHP (login.php).
# Substitui o antigo Basic Auth. Cada página .php é protegida por inc/guard.php.
```

Nenhum código lê o arquivo. Grep em `web/`, `deploy/` e `.github/` só encontra a
regra do `.htaccess` que o **bloqueia** — não algo que o use.

Ou seja: hashes de senha de três pessoas ficam no histórico do repositório e no
docroot de uma hospedagem compartilhada, sem função nenhuma. Bcrypt resiste bem a
força bruta, mas a senha continua queimada — e senha de painel costuma ser
reusada em e-mail e no admin da Loja Integrada.

A única proteção hoje é uma regra de `.htaccess`:

```apache
<FilesMatch "^\.(htaccess|htpasswd|ftpquota)$">
  Require all denied
</FilesMatch>
```

Ela vale enquanto o Apache honrar `.htaccess` naquele diretório. É proteção de
configuração para um arquivo que simplesmente **não deveria existir**.

⚠️ **Este plano NÃO reproduz nem cita nenhum hash ou senha.** Se você precisar
olhar o arquivo, olhe — mas **não copie o conteúdo** para commit, PR, log ou
mensagem de relatório.

## Estado atual

- `web/.htpasswd` — 212 bytes, 3 linhas, rastreado pelo git (commit que o
  introduziu: procure com `git log --oneline -- web/.htpasswd`).
- `web/.htaccess:51-53` — a regra `FilesMatch` que o bloqueia por HTTP.
- `.gitignore` — **não** tem padrão para `.htpasswd`.
- Nenhum consumidor. Verifique você mesmo no passo 1.

## Comandos que você vai precisar

| Para quê | Comando | Esperado |
|---|---|---|
| Confirmar que está versionado | `git ls-files web/.htpasswd` | imprime o caminho |
| Procurar consumidor | `grep -rn "htpasswd\|AuthUserFile\|AuthType Basic" web/ deploy/ collector/ .github/` | só a linha do `FilesMatch` |
| Guarda de PII | `bash deploy/checar-pii-no-git.sh` | exit 0 |

## Escopo

**Em escopo**:
- `web/.htpasswd` — remover do índice do git e do disco
- `.gitignore` — acrescentar o padrão
- `web/.htaccess` — **manter** o `FilesMatch` (defesa em profundidade)

**Fora de escopo**:
- Reescrever o histórico do git (`filter-repo`, `BFG`). É operação destrutiva,
  coordenada, e **não substitui a rotação** — quem clonou o repo antes já tem o
  arquivo. Se o operador quiser, é decisão dele, em plano próprio.
- Trocar as senhas das três pessoas. É ação humana; o passo 5 escreve o pedido.
- A camada de sessão/OTP. Está correta e não é tocada aqui.
- Remover o arquivo do **servidor** — passo 4, mas é ação manual por SFTP (ver
  abaixo).

## Git

- Branch: `advisor/195-remover-htpasswd`
- Mensagem: `Plano 195: remove o .htpasswd do Basic Auth aposentado`
  (⚠️ **não** cite usuários nem hashes na mensagem de commit)
- **Não** faça push nem abra PR sem instrução do operador.

## Passos

### Passo 1: provar que ninguém usa

```bash
grep -rn "htpasswd\|AuthUserFile\|AuthType Basic\|Require valid-user" web/ deploy/ collector/ .github/ 2>/dev/null
```

**Esperado**: a única ocorrência é o `FilesMatch` de `web/.htaccess:51`. Se
aparecer um `AuthUserFile` ou `AuthType Basic` ativo em qualquer `.htaccess`,
**PARE** — o Basic Auth ainda protege alguma coisa, e removê-lo abriria a porta.

### Passo 2: remover do git e do disco

```bash
git rm web/.htpasswd
```

**Verifique**: `git ls-files web/.htpasswd` → **vazio**
**Verifique**: `ls web/.htpasswd` → `No such file or directory`

### Passo 3: impedir que volte

No `.gitignore`, na seção de segredos do topo (junto de `.env`), acrescente:

```
# Basic Auth aposentado (plano 195): a autenticação é por sessão PHP desde o
# .htaccess:2-3. O arquivo tinha hash de senha de 3 pessoas e estava VERSIONADO.
# Se algum dia o Basic Auth voltar, o arquivo mora no servidor — nunca no git.
.htpasswd
**/.htpasswd
```

**Verifique**: `git check-ignore -q web/.htpasswd && echo "ignorado"` → `ignorado`

### Passo 4: remover do servidor (ação manual, não automatizável)

⚠️ **O deploy NUNCA apaga arquivo no servidor.** `deploy/deploy-manual.sh` usa
`lftp mirror -R` **sem** `--delete`: um arquivo removido do repositório continua
**vivo em produção**. Confirme lendo o script antes de assumir o contrário.

Portanto, remover do git **não** remove de `painelemaus.site`. A remoção é manual,
por SFTP, e é do operador. Escreva no relatório final:

> **Ação necessária no servidor**: apagar `public_html/.htpasswd` por SFTP. O
> deploy não apaga arquivos (`mirror -R` sem `--delete`), então ele continua lá
> mesmo depois deste commit.

**Não** acrescente `--delete` ao script de deploy para resolver isso. Está
documentado como decisão: `--delete` num mirror mal configurado apaga produção.

### Passo 5: o pedido de rotação

No relatório final, escreva:

> **Ação necessária das pessoas**: os três logins do Basic Auth aposentado
> tiveram o hash da senha versionado no git. Bcrypt é resistente, mas a senha
> deve ser considerada queimada. Peça a troca **onde quer que ela tenha sido
> reusada** — e-mail, admin da Loja Integrada, qualquer painel. Remover o arquivo
> não desfaz o tempo em que ele esteve exposto.

Este texto segue o mesmo padrão do `plans/README.md` para a
`ANTHROPIC_API_KEY` no lote 173-182: *"o plano impede que volte, mas não desfaz o
tempo em que esteve lá — a rotação continua sendo a decisão prudente."*

### Passo 6: verificar que nada quebrou

```bash
php -S localhost:8100 -t web
# abra http://localhost:8100/login.php
```

O login por OTP tem de continuar funcionando normalmente — ele nunca dependeu do
Basic Auth.

**Verifique**: a página de login carrega e o formulário aparece.

> ⚠️ **Se você estiver num worktree limpo, este passo NÃO é executável**: o
> `painel-config.php` é gitignored e vive acima do docroot, então `php -S` sobe mas
> a página devolve 500 "Config do painel ausente". Nesse caso marque o passo como
> **SKIPPED** com o motivo.
>
> **Não copie o `painel-config.php` real para dentro do worktree** para contornar.
> Ele contém segredos (caminhos de banco, `OTP_PEPPER`, token de webhook), e trazer
> um arquivo desses para dentro de uma árvore de git é risco desnecessário — mesmo
> com o `.gitignore` cobrindo, mesmo apagando depois. Um executor fez isso em
> 2026-08-06; não vazou (o commit ficou limpo, verificado), mas o certo era pular.
> A remoção do `.htpasswd` não afeta o login: nada no código lê aquele arquivo, e o
> passo 1 já prova isso.

## Plano de teste

Sem teste novo: não há lógica a testar, e a guarda contra o retorno do arquivo é
o `.gitignore` mais o plano 196 (que ensina `checar-pii-no-git.sh` a vigiar
credencial — inclusive este padrão). Os dois planos se completam: este remove,
aquele impede a volta pelo `git add -f`.

Se o plano 196 já tiver sido executado, rode `bash deploy/checar-pii-no-git.sh` e
confirme exit 0.

## Critérios de pronto

- [ ] `git ls-files web/.htpasswd` → vazio
- [ ] `ls web/.htpasswd` → não existe
- [ ] `git check-ignore -q web/.htpasswd && echo ok` → `ok`
- [ ] `grep -rn "AuthType Basic\|AuthUserFile" web/` → nenhum resultado
- [ ] `web/.htaccess` **ainda tem** o `FilesMatch` que bloqueia `.htpasswd`
- [ ] Nenhum hash, senha ou nome de usuário aparece no diff, na mensagem de
      commit ou no relatório
- [ ] O texto do passo 4 (SFTP) e do passo 5 (rotação) está no relatório final
- [ ] `php -S` sobe e `login.php` carrega
- [ ] Linha do 195 atualizada em `plans/README.md`

## Condições de PARADA

- Aparecer `AuthType Basic` ou `AuthUserFile` ativo em qualquer `.htaccess` do
  repositório ou do servidor.
- Você sentir vontade de acrescentar `--delete` a `deploy/deploy-manual.sh` para
  o arquivo sumir do servidor sozinho. É proibido — está documentado como causa
  de apagamento em produção.
- Você considerar reescrever o histórico. Fora de escopo; é decisão do operador.

## Notas de manutenção

- **O que revisar no PR**: que o diff **não** mostra o conteúdo do arquivo. Um
  `git rm` mostra a remoção; confira que a revisão do PR não expõe os hashes em
  tela para quem não deveria vê-los.
- **O `FilesMatch` fica**: mesmo sem o arquivo, a regra protege contra alguém
  recriá-lo no servidor por engano. Custo zero.
- **Ligação com o 196**: aquele plano faz o CI recusar credencial versionada. Sem
  ele, nada impede que um `.htpasswd` novo entre por `git add -f` — gesto que
  este repositório usa com frequência (`plans/` depende dele).
