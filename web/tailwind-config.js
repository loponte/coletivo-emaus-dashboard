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
        ink: { 900: '#060912', 800: '#0a0f1c', 700: '#0f1626', 600: '#141d31', 500: '#1b2640' },
        line: 'rgba(255,255,255,0.07)',
        brand: { blue: '#3b82f6', violet: '#8b5cf6', amber: '#f59e0b', pink: '#ec4899', green: '#10b981', red: '#ef4444', cyan: '#22d3ee' },
      },
    },
  },
};
