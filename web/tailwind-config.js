/* tailwind-config.js — config do Tailwind Play CDN, compartilhada por todas as páginas.
   Carregar logo APÓS o <script src="cdn.tailwindcss.com">. */
tailwind.config = {
  theme: {
    extend: {
      fontFamily: {
        sans: ['Inter', 'system-ui', 'sans-serif'],
        display: ['Space Grotesk', 'Inter', 'sans-serif'],
      },
      colors: {
        /* Tema claro único (plano 154). Os NOMES da escala continuam os mesmos —
           são ~900 usos de bg-ink-* / text-slate-* / border-line espalhados pelo
           painel, e trocar VALOR é uma linha enquanto trocar NOME é um diff de
           900 com 900 chances de errar. Leia a escala como PROFUNDIDADE, não
           como luminosidade: 900 = canvas (mais ao fundo) … 500 = tinta mais forte. */
        ink: { 900: '#f4f6fc', 800: '#ffffff', 700: '#ffffff', 600: '#eef0fa', 500: '#e7e9f5' },
        line: 'rgba(20,18,43,0.09)',
        /* `blue` nomeia o PAPEL primário (chip ativo, nav selecionada, botão),
           não o matiz: a referência do operador pede roxo. Renomear para
           `primary` fica para depois — ver plans/154. Os demais tons foram
           escurecidos para passar 4,5:1 sobre branco; os antigos eram calibrados
           contra #080511 e davam ~2:1 em texto (brand-green #10b981 = 2,1:1). */
        brand: { blue: '#5b4be0', violet: '#6d28d9', amber: '#b45309', pink: '#be185d', green: '#047857', red: '#b91c1c', cyan: '#0e7490' },
      },
    },
  },
};
