/* tailwind-config.js — config do Tailwind Play CDN, compartilhada por todas as páginas.
   Carregar logo APÓS o <script src="cdn.tailwindcss.com">. */

/* Plano 271: aplica a classe html.dark ANTES do primeiro paint (este arquivo carrega
   no <head>, antes de theme.css) — sem isso haveria flash branco quando o operador
   prefere o escuro. localStorage pode estar bloqueado (modo privado); por isso o try/catch. */
(function () { try { if (localStorage.getItem('tema') === 'dark') document.documentElement.classList.add('dark'); } catch (e) {} })();

tailwind.config = {
  theme: {
    extend: {
      fontFamily: {
        sans: ['Inter', 'system-ui', 'sans-serif'],
        display: ['Space Grotesk', 'Inter', 'sans-serif'],
      },
      colors: {
        /* Tema claro (plano 154) + escuro opt-in (plano 271). Os NOMES da escala
           continuam os mesmos — são ~900 usos de bg-ink-* / text-slate-* / border-line
           espalhados pelo painel, e trocar VALOR é uma linha enquanto trocar NOME é um
           diff de 900 com 900 chances de errar. Leia a escala como PROFUNDIDADE, não
           como luminosidade: 900 = canvas (mais ao fundo) … 500 = tinta mais forte.
           Os valores viram variáveis CSS (definidas em theme.css, claras em :root e
           escuras em html.dark) para que os ~900 usos troquem de cor sozinhos —
           `<alpha-value>` é suportado pelo Tailwind 3.4 do Play CDN. */
        ink: {
          900: 'rgb(var(--ink-900) / <alpha-value>)', 800: 'rgb(var(--ink-800) / <alpha-value>)',
          700: 'rgb(var(--ink-700) / <alpha-value>)', 600: 'rgb(var(--ink-600) / <alpha-value>)',
          500: 'rgb(var(--ink-500) / <alpha-value>)',
        },
        line: 'rgb(var(--line) / 0.09)',
        /* `blue` nomeia o PAPEL primário (chip ativo, nav selecionada, botão),
           não o matiz: a referência do operador pede roxo. Renomear para
           `primary` fica para depois — ver plans/154. Os demais tons foram
           escurecidos para passar 4,5:1 sobre branco; os antigos eram calibrados
           contra #080511 e davam ~2:1 em texto (brand-green #10b981 = 2,1:1). */
        brand: {
          blue: 'rgb(var(--brand-blue) / <alpha-value>)', violet: 'rgb(var(--brand-violet) / <alpha-value>)',
          amber: 'rgb(var(--brand-amber) / <alpha-value>)', pink: 'rgb(var(--brand-pink) / <alpha-value>)',
          green: 'rgb(var(--brand-green) / <alpha-value>)', red: 'rgb(var(--brand-red) / <alpha-value>)',
          cyan: 'rgb(var(--brand-cyan) / <alpha-value>)',
        },
      },
    },
  },
};
