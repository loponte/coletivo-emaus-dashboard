<?php
/* home.php — a raiz do site (`/`). É o DirectoryIndex, ANTES do index.php.
   Só existe porque `index.php` é a página do Orgânico, e a home do painel passou a ser
   Clientes & Vendas (pedido do operador, 03/09/2026). Renomear o Orgânico para
   organico.php e deixar index.php redirecionando daria o mesmo, mas espalharia a mudança
   por menu, testes, README e workflow — este arquivo faz o mesmo em quatro linhas.
   Quem decide o destino é default_page_for(), a mesma do logo e do login. */
require __DIR__ . '/inc/guard.php';
$me = require_login();
header('Location: ' . default_page_for($me['role']));
