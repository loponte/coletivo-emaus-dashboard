/* app-admin.js — administração de usuários. Carrega após app-shared.js (usa $, applyTheme, currentTheme, bindShellControls). */

/* Decisão do operador (2026-08-13): a Administração inteira é do DONO do painel.
   Quem não é o dono nem chega a carregar este arquivo — inc/guard.php devolve 403 antes
   de admin.php renderizar, e api/users.php recusa por conta própria. Por isso aqui não
   há nenhum tratamento de "admin sem permissão": esse estado não existe nesta tela. */
let OWNER = '', ME = '';

async function api(method, body) {
  const opt = { method, headers: { 'Content-Type': 'application/json' } };
  if (body) opt.body = JSON.stringify({ ...body, csrf: window.__CSRF });
  const url = method === 'GET' ? 'api/users.php?action=list' : 'api/users.php';
  const r = await fetch(url, opt);
  let data = {}; try { data = await r.json(); } catch (_) {}
  if (r.status === 401) { location.href = 'login.php'; return { ok: false, data }; }
  return { ok: r.ok, status: r.status, data };
}

/* Plano 255: `role` pode ser CSV ("vendedor,midia") e o banco pode ter papéis antigos —
   traduz igual ao roles_de() do servidor (analitico/loja→gestor, social/membro→midia). */
/* Plano 257: os rótulos vêm do SERVIDOR (api/users.php devolve `role_label` = ROLE_LABEL),
   preenchidos no primeiro loadUsers(). O literal aqui é só o estado inicial — escrito à mão,
   ele não conhecia o papel `anuncios` e o crachá dele sairia como texto cru. */
const ROLE_LBL = {};
const ROLE_VELHO = { analitico: 'gestor', loja: 'gestor', social: 'midia', membro: 'midia' };
function papeisDe(role) {
  return [...new Set(String(role || '').split(',').map((s) => { const r = s.trim(); return ROLE_VELHO[r] || r; }).filter((r) => ROLE_LBL[r]))];
}
function badge(role) {
  const rs = papeisDe(role);
  if (!rs.length) return `<span class="badge">${role}</span>`;
  return rs.map((r) => `<span class="badge b-${r}">${ROLE_LBL[r]}</span>`).join(' ');
}
function fmtDate(s) { return s ? new Date(s.replace(' ', 'T') + 'Z').toLocaleDateString('pt-BR', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—'; }

async function loadUsers() {
  const { ok, data } = await api('GET');
  if (!ok) return;
  OWNER = data.owner; ME = data.me;
  Object.assign(ROLE_LBL, data.role_label || {});   // Plano 257 — ver a nota em ROLE_LBL
  const tb = $('user-rows'); tb.innerHTML = '';
  data.users.forEach((u) => {
    const isOwner = u.email.toLowerCase() === OWNER;
    const tr = document.createElement('tr');
    tr.className = 'border-b border-line/60 hover:bg-ink-700/30';
    tr.innerHTML = `
      <td class="px-4 py-3">
        <div class="font-medium text-white flex items-center gap-2">${u.name || '<span class="text-slate-500">sem nome</span>'}
          ${isOwner ? '<span class="text-[10px] px-1.5 py-0.5 rounded bg-brand-amber/20 text-brand-amber">dono</span>' : ''}</div>
        <div class="text-xs text-slate-400">${u.email}</div>
      </td>
      <td class="px-4 py-3">${badge(u.role)}</td>
      <td class="px-4 py-3">${Number(u.active) ? '<span class="text-brand-green text-xs font-medium">● ativo</span>' : '<span class="text-slate-500 text-xs">○ inativo</span>'}</td>
      <td class="px-4 py-3 text-slate-400 text-xs hidden sm:table-cell">${fmtDate(u.last_login)}</td>
      <td class="px-4 py-3 text-right whitespace-nowrap">
        <button class="edit glass rounded-lg p-1.5 text-slate-300 hover:text-white" title="Editar"><i data-lucide="pencil" class="w-4 h-4"></i></button>
        <button class="del glass rounded-lg p-1.5 text-slate-300 hover:text-brand-red ${isOwner ? 'opacity-30 pointer-events-none' : ''}" title="${isOwner ? 'O dono não pode ser removido' : 'Excluir'}"><i data-lucide="trash-2" class="w-4 h-4"></i></button>
      </td>`;
    tr.querySelector('.edit').addEventListener('click', () => openModal(u, isOwner));
    tr.querySelector('.del').addEventListener('click', () => delUser(u));
    tb.appendChild(tr);
  });
  lucide.createIcons();
}

function openModal(u, isOwner) {
  $('modal-title').textContent = u ? 'Editar usuário' : 'Adicionar usuário';
  $('u-id').value = u?.id || '';
  $('u-email').value = u?.email || '';
  $('u-name').value = u?.name || '';
  const marcados = papeisDe(u?.role || '');   // Plano 255: checkboxes no lugar do select
  document.querySelectorAll('.u-papel').forEach((c) => { c.checked = marcados.includes(c.value); c.disabled = !!isOwner; });
  $('u-active').checked = u ? !!Number(u.active) : true;
  // o dono é travado em admin/ativo
  $('u-active').disabled = !!isOwner;
  $('modal-msg').classList.add('hidden');
  $('modal').classList.remove('hidden');
  lucide.createIcons();
}
function closeModal() { $('modal').classList.add('hidden'); }

async function saveUser() {
  const papeis = [...document.querySelectorAll('.u-papel:checked')].map((c) => c.value);
  if (!papeis.length) { const m = $('modal-msg'); m.textContent = 'Marque ao menos um papel.'; m.classList.remove('hidden'); return; }
  const body = {
    action: 'save',
    id: $('u-id').value || undefined,
    email: $('u-email').value.trim(),
    name: $('u-name').value.trim(),
    role: papeis.join(','),   // Plano 255: multi-papel em CSV
    active: $('u-active').checked ? 1 : 0,
  };
  const { ok, data } = await api('POST', body);
  if (ok) { closeModal(); loadUsers(); }
  else { const m = $('modal-msg'); m.textContent = data.message || 'Erro ao salvar.'; m.classList.remove('hidden'); }
}

async function delUser(u) {
  if (!confirm(`Excluir ${u.email}? A pessoa perde o acesso ao painel.`)) return;
  const { ok, data } = await api('POST', { action: 'delete', id: u.id });
  if (ok) loadUsers(); else alert(data.message || 'Não foi possível excluir.');
}

function boot() {
  buildTopNav('admin');
  $('btn-add').addEventListener('click', () => openModal(null, false));
  $('u-save').addEventListener('click', saveUser);
  $('u-cancel').addEventListener('click', closeModal);
  $('modal-bg').addEventListener('click', closeModal);
  bindShellControls();
  applyTheme(currentTheme(), false);
  loadUsers();
  lucide.createIcons();
}
document.addEventListener('DOMContentLoaded', boot);
