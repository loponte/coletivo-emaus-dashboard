const norm = s => s.replace(/\D/g, '');   // aceita "+55 11 99999-9999" colado no .env
export const numeroPermitido = tel => !!tel &&
  (process.env.BOT_ALLOWLIST || '').split(',').map(norm).filter(Boolean).includes(norm(tel));
