/* tailwind-config.js — config do Tailwind Play CDN, compartilhada pelas 3 páginas.
   Carregar logo APÓS o <script src="cdn.tailwindcss.com">. */
tailwind.config = {
  darkMode: 'class',
  theme: {
    extend: {
      fontFamily: {
        sans: ['Inter', 'system-ui', 'sans-serif'],
        display: ['Space Grotesk', 'Inter', 'sans-serif'],
      },
      colors: {
        // Plano 118: escala repintada de azul-acinzentado para roxo-escuro,
        // para casar com --aur-base (#080511) em vez de brigar com ele.
        ink: { 900: '#070412', 800: '#0c0819', 700: '#120c24', 600: '#191131', 500: '#221741' },
        line: 'rgba(255,255,255,0.06)',
        brand: { blue: '#3b82f6', violet: '#8b5cf6', amber: '#f59e0b', pink: '#ec4899', green: '#10b981', red: '#ef4444', cyan: '#22d3ee' },
      },
    },
  },
};
