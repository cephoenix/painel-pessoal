'use strict';

const APP_VERSION = '1.6.1';

const state = {
  view: 'home',
  reminders: [],
  notes: [],
  shopping: [],
  filter: 'pending',
  search: '',
  editingReminder: null,
  editingNote: null,
};

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

// ---------- Datas ----------
const fmtTime = new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit' });
const fmtDay = new Intl.DateTimeFormat('pt-BR', { weekday: 'short', day: 'numeric', month: 'short' });
const fmtDayYear = new Intl.DateTimeFormat('pt-BR', { day: 'numeric', month: 'short', year: 'numeric' });
const fmtLong = new Intl.DateTimeFormat('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' });

function startOfDay(d) { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; }
function dayDiff(ts) { return Math.round((startOfDay(ts) - startOfDay(Date.now())) / 86400000); }

function formatDue(ts) {
  const diff = dayDiff(ts);
  const time = fmtTime.format(ts);
  if (diff === 0) return `Hoje, ${time}`;
  if (diff === 1) return `Amanhã, ${time}`;
  if (diff === -1) return `Ontem, ${time}`;
  const d = new Date(ts);
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return `${sameYear ? fmtDay.format(d) : fmtDayYear.format(d)}, ${time}`;
}

function formatEdited(ts) {
  const diff = dayDiff(ts);
  if (diff === 0) return `Hoje, ${fmtTime.format(ts)}`;
  if (diff === -1) return `Ontem, ${fmtTime.format(ts)}`;
  const d = new Date(ts);
  return d.getFullYear() === new Date().getFullYear() ? fmtDay.format(d) : fmtDayYear.format(d);
}

function toDateInput(ts) {
  const d = new Date(ts);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
function toTimeInput(ts) {
  const d = new Date(ts);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}
function fromInputs(date, time) {
  const [y, m, d] = date.split('-').map(Number);
  const [hh, mm] = time.split(':').map(Number);
  return new Date(y, m - 1, d, hh, mm, 0, 0).getTime();
}

function nextOccurrence(ts, repeat) {
  const d = new Date(ts);
  if (repeat === 'daily') d.setDate(d.getDate() + 1);
  else if (repeat === 'weekly') d.setDate(d.getDate() + 7);
  else if (repeat === 'monthly') {
    const day = d.getDate();
    d.setDate(1);
    d.setMonth(d.getMonth() + 1);
    const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
    d.setDate(Math.min(day, last));
  }
  return d.getTime();
}

// Lembrete sem data e hora: due fica null e ele nunca avisa nem atrasa.
const hasDue = (r) => typeof r.due === 'number';

const REPEAT_LABEL = { daily: 'todo dia', weekly: 'toda semana', monthly: 'todo mês' };

// ---------- Texto ----------
const norm = (s) => (s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

function highlight(el, text, query) {
  el.textContent = '';
  if (!query) { el.textContent = text; return; }
  const lower = text.toLowerCase();
  const q = query.toLowerCase();
  let i = 0;
  let idx = lower.indexOf(q);
  if (idx === -1) { el.textContent = text; return; }
  while (idx !== -1) {
    el.append(text.slice(i, idx));
    const m = document.createElement('mark');
    m.textContent = text.slice(idx, idx + q.length);
    el.append(m);
    i = idx + q.length;
    idx = lower.indexOf(q, i);
  }
  el.append(text.slice(i));
}

function toast(msg, ms = 2600) {
  const t = $('#toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { t.hidden = true; }, ms);
}

function emptyItem(text) {
  const li = $('#tpl-empty').content.firstElementChild.cloneNode(true);
  li.textContent = text;
  return li;
}

// ---------- Dados ----------
async function load() {
  [state.reminders, state.notes, state.shopping] = await Promise.all([
    DB.all('reminders'), DB.all('notes'), DB.all('shopping'),
  ]);
}

async function saveReminder(r) {
  r.updatedAt = Date.now();
  await DB.put('reminders', r);
  const i = state.reminders.findIndex((x) => x.id === r.id);
  if (i === -1) state.reminders.push(r); else state.reminders[i] = r;
}

async function deleteReminder(id) {
  await DB.remove('reminders', id);
  state.reminders = state.reminders.filter((x) => x.id !== id);
}

async function saveNote(n) {
  n.updatedAt = Date.now();
  await DB.put('notes', n);
  const i = state.notes.findIndex((x) => x.id === n.id);
  if (i === -1) state.notes.push(n); else state.notes[i] = n;
}

async function deleteNote(id) {
  await DB.remove('notes', id);
  state.notes = state.notes.filter((x) => x.id !== id);
}

async function toggleDone(r) {
  if (!r.done && hasDue(r) && r.repeat && r.repeat !== 'none') {
    // Lembrete que repete: avança para a próxima vez em vez de concluir.
    let next = nextOccurrence(r.due, r.repeat);
    while (next <= Date.now()) next = nextOccurrence(next, r.repeat);
    r.due = next;
    r.notifiedFor = null;
    await saveReminder(r);
    toast(`Próximo: ${formatDue(next)}`);
  } else {
    r.done = !r.done;
    r.doneAt = r.done ? Date.now() : null;
    await saveReminder(r);
  }
  render();
  scheduleCheck();
}

// ---------- Compras ----------
// Cada item fica guardado. "inList" diz se está na lista agora; "recurring" marca os
// itens que você compra sempre, para voltar à lista com um toque.
async function saveShop(item) {
  item.updatedAt = Date.now();
  await DB.put('shopping', item);
  const i = state.shopping.findIndex((x) => x.id === item.id);
  if (i === -1) state.shopping.push(item); else state.shopping[i] = item;
}

async function deleteShop(id) {
  await DB.remove('shopping', id);
  state.shopping = state.shopping.filter((x) => x.id !== id);
}

const findShop = (name) => state.shopping.find((x) => norm(x.name).trim() === norm(name).trim());

async function addShopItem(name) {
  name = name.replace(/\s+/g, ' ').trim();
  if (!name) return null;
  const existing = findShop(name);
  if (existing) {
    if (existing.inList && !existing.done) { toast(`"${existing.name}" já está na lista`); return null; }
    existing.inList = true;
    existing.done = false;
    existing.addedAt = Date.now();
    await saveShop(existing);
    return existing;
  }
  const item = { id: uid(), name, inList: true, done: false, recurring: false, createdAt: Date.now(), addedAt: Date.now() };
  await saveShop(item);
  return item;
}

async function toggleShopDone(item) {
  item.done = !item.done;
  await saveShop(item);
  renderShopping();
}

// Tira da lista. Recorrentes e itens já usados continuam guardados para as sugestões.
async function removeFromList(item) {
  item.inList = false;
  item.done = false;
  await saveShop(item);
}

async function clearCart() {
  const bought = state.shopping.filter((x) => x.inList && x.done);
  for (const item of bought) await removeFromList(item);
  renderShopping();
  if (bought.length) toast(bought.length === 1 ? '1 item tirado da lista' : `${bought.length} itens tirados da lista`);
}

const X_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>';

// Uma linha da lista de compras: marcar = comprado; X = tirar da lista.
function shopItem(item) {
  const li = document.createElement('li');
  li.className = 'item shop-item' + (item.done ? ' done' : '');

  const cb = document.createElement('input');
  cb.type = 'checkbox';
  cb.className = 'check';
  cb.checked = !!item.done;
  cb.setAttribute('aria-label', item.done ? `Desmarcar "${item.name}"` : `Marcar "${item.name}" como comprado`);
  cb.addEventListener('click', (e) => { e.stopPropagation(); toggleShopDone(item); });

  const main = document.createElement('div');
  main.className = 'item-main';
  const title = document.createElement('div');
  title.className = 'item-title';
  title.textContent = item.name;
  main.append(title);
  if (item.recurring) {
    const sub = document.createElement('div');
    sub.className = 'item-sub';
    const b = document.createElement('span');
    b.className = 'badge';
    b.textContent = 'recorrente';
    sub.append(b);
    main.append(sub);
  }
  li.addEventListener('click', () => toggleShopDone(item));

  const del = document.createElement('button');
  del.type = 'button';
  del.className = 'mini-btn';
  del.innerHTML = X_SVG;
  del.setAttribute('aria-label', `Tirar "${item.name}" da lista`);
  del.title = 'Tirar da lista';
  del.addEventListener('click', async (e) => { e.stopPropagation(); await removeFromList(item); renderShopping(); });

  li.append(cb, main, del);
  return li;
}

const byName = (a, b) => a.name.localeCompare(b.name, 'pt-BR', { sensitivity: 'base' });

function renderShopping() {
  const toBuy = state.shopping.filter((x) => x.inList && !x.done).sort((a, b) => (a.addedAt || 0) - (b.addedAt || 0));
  const bought = state.shopping.filter((x) => x.inList && x.done).sort(byName);

  $('#shop-title').textContent = toBuy.length ? `Para comprar (${toBuy.length})` : 'Para comprar';
  const ul = $('#shop-list');
  ul.replaceChildren();
  if (!toBuy.length && !bought.length) {
    ul.append(emptyItem('A lista está vazia. Escreva um item acima ou toque em "Adicionar recorrentes".'));
  }
  // Tudo numa lista só: o que falta em cima, o que já foi comprado embaixo, riscado.
  toBuy.forEach((x) => ul.append(shopItem(x)));
  bought.forEach((x) => ul.append(shopItem(x)));

  const clear = $('#btn-clear-cart');
  clear.hidden = !bought.length;
  clear.textContent = bought.length === 1 ? 'Tirar o comprado da lista' : `Tirar os ${bought.length} comprados da lista`;

  const recurring = state.shopping.filter((x) => x.recurring);
  const missing = recurring.filter((x) => !(x.inList && !x.done)).length;
  $('#recurring-btn-label').textContent = !recurring.length ? 'Adicionar recorrentes'
    : missing ? `Adicionar recorrentes (${missing} fora da lista)` : 'Recorrentes (todos na lista)';

  const dl = $('#shop-suggestions');
  dl.replaceChildren();
  state.shopping.filter((x) => !x.inList).sort(byName).forEach((x) => {
    const o = document.createElement('option');
    o.value = x.name;
    dl.append(o);
  });

  if ($('#dlg-recurring').open) renderRecurring();
}

// ---------- Recorrentes ----------
function renderRecurring() {
  const ul = $('#rec-list');
  ul.replaceChildren();
  const list = state.shopping.filter((x) => x.recurring).sort(byName);
  if (!list.length) {
    ul.append(emptyItem('Nenhum ainda. Escreva acima os itens que você compra sempre.'));
  }
  list.forEach((item) => {
    const inList = item.inList && !item.done;
    const li = document.createElement('li');
    li.className = 'item shop-item rec-item' + (inList ? ' in-list' : '');
    li.tabIndex = 0;
    li.setAttribute('role', 'button');
    li.setAttribute('aria-pressed', String(inList));
    const mark = document.createElement('span');
    mark.className = 'add-mark';
    mark.textContent = inList ? '✓' : '+';
    mark.setAttribute('aria-hidden', 'true');
    const main = document.createElement('div');
    main.className = 'item-main';
    const title = document.createElement('div');
    title.className = 'item-title';
    title.textContent = item.name;
    const st = document.createElement('div');
    st.className = 'rec-state';
    st.textContent = inList ? 'Na lista' : 'Toque para pôr na lista';
    main.append(title, st);
    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'mini-btn';
    del.innerHTML = X_SVG;
    del.setAttribute('aria-label', `Tirar "${item.name}" dos recorrentes`);
    del.title = 'Tirar dos recorrentes';
    del.addEventListener('click', async (e) => {
      e.stopPropagation();
      if (!confirm(`Tirar "${item.name}" dos recorrentes? Se estiver na lista de compras, continua lá.`)) return;
      item.recurring = false;
      await saveShop(item);
      renderShopping();
      renderRecurring();
    });
    const toggle = async () => {
      if (inList) await removeFromList(item); else await addShopItem(item.name);
      renderShopping();
      renderRecurring();
    };
    li.addEventListener('click', toggle);
    li.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(); } });
    li.append(mark, main, del);
    ul.append(li);
  });
  const missing = list.filter((x) => !(x.inList && !x.done));
  $('#btn-rec-all').hidden = !missing.length;
}

async function addRecurring() {
  const input = $('#rec-input');
  const name = input.value.replace(/\s+/g, ' ').trim();
  if (!name) { input.focus(); return; }
  let item = findShop(name);
  if (item) {
    item.recurring = true;
    await saveShop(item);
  } else {
    item = { id: uid(), name, inList: false, done: false, recurring: true, createdAt: Date.now(), addedAt: 0 };
    await saveShop(item);
  }
  input.value = '';
  renderShopping();
  renderRecurring();
  input.focus();
}

function openRecurring() {
  $('#rec-input').value = '';
  renderRecurring();
  $('#dlg-recurring').showModal();
}

// ---------- Render ----------
function reminderItem(r) {
  const li = document.createElement('li');
  li.className = 'item' + (r.done ? ' done' : '');
  li.tabIndex = 0;

  const cb = document.createElement('input');
  cb.type = 'checkbox';
  cb.className = 'check';
  cb.checked = !!r.done;
  cb.setAttribute('aria-label', r.done ? 'Marcar como pendente' : 'Marcar como concluído');
  cb.addEventListener('click', (e) => { e.stopPropagation(); toggleDone(r); });

  const main = document.createElement('div');
  main.className = 'item-main';
  const title = document.createElement('div');
  title.className = 'item-title';
  title.textContent = r.title;
  const sub = document.createElement('div');
  sub.className = 'item-sub';
  const when = document.createElement('span');
  when.textContent = hasDue(r) ? formatDue(r.due) : 'Sem data';
  if (!hasDue(r)) when.className = 'nodate';
  else if (!r.done) {
    if (r.due < Date.now()) when.className = 'late';
    else if (dayDiff(r.due) === 0) when.className = 'today';
  }
  sub.append(when);
  if (hasDue(r) && r.repeat && r.repeat !== 'none') {
    const b = document.createElement('span');
    b.className = 'badge';
    b.textContent = REPEAT_LABEL[r.repeat];
    sub.append(b);
  }
  if (r.notes) {
    const n = document.createElement('span');
    n.textContent = r.notes.length > 60 ? r.notes.slice(0, 60) + '…' : r.notes;
    sub.append(n);
  }
  main.append(title, sub);
  li.append(cb, main);

  const open = () => openReminder(r);
  li.addEventListener('click', open);
  li.addEventListener('keydown', (e) => { if (e.key === 'Enter') open(); });
  return li;
}

function noteItem(n, query = '') {
  const li = document.createElement('li');
  li.className = 'item note';
  li.tabIndex = 0;
  const main = document.createElement('div');
  main.className = 'item-main';
  const title = document.createElement('div');
  title.className = 'item-title';
  highlight(title, n.title || 'Sem título', query);
  const body = document.createElement('div');
  body.className = 'note-body';
  highlight(body, n.body || '', query);
  const sub = document.createElement('div');
  sub.className = 'item-sub';
  sub.textContent = formatEdited(n.updatedAt);
  main.append(title);
  if (n.body) main.append(body);
  main.append(sub);
  li.append(main);
  const open = () => openNote(n);
  li.addEventListener('click', open);
  li.addEventListener('keydown', (e) => { if (e.key === 'Enter') open(); });
  return li;
}

// Com data primeiro (pela data); sem data depois (pelo mais recente).
const byDue = (a, b) => {
  if (hasDue(a) && hasDue(b)) return a.due - b.due;
  if (hasDue(a)) return -1;
  if (hasDue(b)) return 1;
  return (b.createdAt || 0) - (a.createdAt || 0);
};
const byUpdated = (a, b) => b.updatedAt - a.updatedAt;

function renderHome() {
  const h = new Date().getHours();
  const hello = h < 5 ? 'Boa noite' : h < 12 ? 'Bom dia' : h < 18 ? 'Boa tarde' : 'Boa noite';
  $('#greeting').textContent = `${hello}! Hoje é ${fmtLong.format(new Date())}.`;

  const pending = state.reminders.filter((r) => !r.done).sort(byDue);
  const now = Date.now();
  const dated = pending.filter(hasDue);
  $('#stat-today').textContent = dated.filter((r) => dayDiff(r.due) === 0 && r.due >= now).length;
  $('#stat-late').textContent = dated.filter((r) => r.due < now).length;
  $('#stat-notes').textContent = state.notes.length;
  $('#stat-shopping').textContent = state.shopping.filter((x) => x.inList && !x.done).length;

  const ul = $('#home-reminders');
  ul.replaceChildren();
  const next = pending.slice(0, 5);
  if (next.length) next.forEach((r) => ul.append(reminderItem(r)));
  else ul.append(emptyItem('Nenhum lembrete pendente.'));

  const nl = $('#home-notes');
  nl.replaceChildren();
  const recent = [...state.notes].sort(byUpdated).slice(0, 4);
  if (recent.length) recent.forEach((n) => nl.append(noteItem(n)));
  else nl.append(emptyItem('Nenhuma anotação ainda.'));

  updateNotifBanner();
}

function renderReminders() {
  let list = state.reminders;
  if (state.filter === 'pending') list = list.filter((r) => !r.done).sort(byDue);
  else if (state.filter === 'done') list = list.filter((r) => r.done).sort((a, b) => (b.doneAt || 0) - (a.doneAt || 0));
  else list = [...list].sort((a, b) => (a.done - b.done) || byDue(a, b));

  const ul = $('#reminder-list');
  ul.replaceChildren();
  if (!list.length) {
    const msg = state.filter === 'done' ? 'Nada concluído ainda.' : 'Nenhum lembrete. Toque em + para criar.';
    ul.append(emptyItem(msg));
    return;
  }
  list.forEach((r) => ul.append(reminderItem(r)));
}

function renderNotes() {
  const q = norm(state.search.trim());
  let list = [...state.notes].sort(byUpdated);
  if (q) list = list.filter((n) => norm(n.title).includes(q) || norm(n.body).includes(q));
  const ul = $('#note-list');
  ul.replaceChildren();
  if (!list.length) {
    ul.append(emptyItem(q ? 'Nenhuma anotação encontrada.' : 'Nenhuma anotação. Toque em + para criar.'));
    return;
  }
  list.forEach((n) => ul.append(noteItem(n, state.search.trim())));
}

function render() {
  if (state.view === 'home') renderHome();
  else if (state.view === 'reminders') renderReminders();
  else if (state.view === 'shopping') renderShopping();
  else renderNotes();
}

// ---------- Navegação ----------
const ROUTES = { home: '', reminders: 'lembretes', shopping: 'compras', notes: 'anotacoes' };

function show(view, { push = true } = {}) {
  state.view = view;
  $$('.view').forEach((v) => { v.hidden = v.id !== `view-${view}`; });
  $$('.tab').forEach((t) => t.classList.toggle('active', t.dataset.view === view));
  $('#page-title').textContent = $(`#view-${view}`).dataset.title;
  $('#fab').setAttribute('aria-label', view === 'notes' ? 'Nova anotação' : view === 'shopping' ? 'Adicionar item' : 'Novo lembrete');
  if (push) {
    const url = ROUTES[view] ? `#${ROUTES[view]}` : location.pathname + location.search;
    history.replaceState(null, '', url);
  }
  render();
  window.scrollTo(0, 0);
}

function viewFromHash() {
  const h = location.hash.replace('#', '');
  return Object.keys(ROUTES).find((k) => ROUTES[k] === h && h) || 'home';
}

// ---------- Diálogos ----------
function closeOn(dlg) {
  $$('[data-close]', dlg).forEach((b) => b.addEventListener('click', () => dlg.close()));
  dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
}

function openReminder(r = null) {
  state.editingReminder = r;
  const f = $('#form-reminder');
  f.reset();
  $('#dlg-reminder-title').textContent = r ? 'Editar lembrete' : 'Novo lembrete';
  $('#btn-del-reminder').hidden = !r;
  let due = r && hasDue(r) ? r.due : Date.now() + 60 * 60 * 1000;
  if (!r || !hasDue(r)) { const d = new Date(due); d.setMinutes(0, 0, 0); due = d.getTime(); }
  f.elements.nodate.checked = !!r && !hasDue(r);
  syncNoDate();
  f.elements.title.value = r ? r.title : '';
  f.elements.date.value = toDateInput(due);
  f.elements.time.value = toTimeInput(due);
  f.elements.repeat.value = r ? (r.repeat || 'none') : 'none';
  f.elements.notes.value = r ? (r.notes || '') : '';
  $('#dlg-reminder').showModal();
  if (!r) f.elements.title.focus();
}

function syncNoDate() {
  const f = $('#form-reminder');
  const off = f.elements.nodate.checked;
  $('#reminder-when').hidden = off;
  f.elements.date.required = !off;
  f.elements.time.required = !off;
}

function openNote(n = null) {
  state.editingNote = n;
  const f = $('#form-note');
  f.reset();
  $('#dlg-note-title').textContent = n ? 'Editar anotação' : 'Nova anotação';
  $('#btn-del-note').hidden = !n;
  f.elements.title.value = n ? n.title : '';
  f.elements.body.value = n ? n.body : '';
  $('#dlg-note').showModal();
  if (!n) f.elements.title.focus();
}

async function submitReminder(e) {
  e.preventDefault();
  const f = e.target;
  const title = f.elements.title.value.trim();
  if (!title) { f.elements.title.focus(); return; }
  const noDate = f.elements.nodate.checked;
  const due = noDate ? null : fromInputs(f.elements.date.value, f.elements.time.value);
  const base = state.editingReminder || { id: uid(), createdAt: Date.now(), done: false };
  const r = { ...base, title, due, repeat: noDate ? 'none' : f.elements.repeat.value, notes: f.elements.notes.value.trim() };
  if (!state.editingReminder || base.due !== due) r.notifiedFor = null;
  if (r.done && due !== null && due > Date.now() && base.due !== due) { r.done = false; r.doneAt = null; }
  await saveReminder(r);
  $('#dlg-reminder').close();
  render();
  scheduleCheck();
  toast(state.editingReminder ? 'Lembrete atualizado' : 'Lembrete criado');
  if (!state.editingReminder) maybeAskNotifications();
}

async function submitNote(e) {
  e.preventDefault();
  const f = e.target;
  const title = f.elements.title.value.trim();
  const body = f.elements.body.value;
  if (!title && !body.trim()) { $('#dlg-note').close(); return; }
  const base = state.editingNote || { id: uid(), createdAt: Date.now() };
  await saveNote({ ...base, title, body });
  $('#dlg-note').close();
  render();
  toast(state.editingNote ? 'Anotação atualizada' : 'Anotação salva');
}

// ---------- Notificações ----------
const notifSupported = () => 'Notification' in window && 'serviceWorker' in navigator;

function updateNotifBanner() {
  const banner = $('#notif-banner');
  const hasPending = state.reminders.some((r) => !r.done);
  banner.hidden = !(notifSupported() && Notification.permission === 'default' && hasPending);
}

function updateNotifSettings() {
  const status = $('#notif-status');
  const btn = $('#btn-notif-settings');
  if (!notifSupported()) {
    status.textContent = 'Este navegador não oferece notificações. No iPhone, instale o app na tela de início primeiro (iOS 16.4 ou mais novo).';
    btn.hidden = true;
    return;
  }
  const p = Notification.permission;
  btn.hidden = p !== 'default';
  status.textContent = p === 'granted' ? 'Ativadas.'
    : p === 'denied' ? 'Bloqueadas. Libere nas configurações do navegador para este site.'
    : 'Ainda não ativadas.';
}

async function requestNotifications() {
  if (!notifSupported()) { toast('Notificações não disponíveis neste navegador'); return; }
  const p = await Notification.requestPermission();
  if (p === 'granted') {
    toast('Notificações ativadas');
    registerPeriodicSync();
    checkDue();
  } else if (p === 'denied') toast('Notificações bloqueadas');
  updateNotifBanner();
  updateNotifSettings();
}

function maybeAskNotifications() {
  if (notifSupported() && Notification.permission === 'default') updateNotifBanner();
}

async function notify(title, options) {
  const reg = await navigator.serviceWorker.ready;
  return reg.showNotification(title, {
    icon: 'icons/icon-192.png',
    badge: 'icons/badge-96.png',
    lang: 'pt-BR',
    ...options,
  });
}

// Mostra os lembretes que já venceram e ainda não avisaram.
const NOTIFY_WINDOW = 12 * 60 * 60 * 1000;
async function checkDue() {
  const now = Date.now();
  const due = state.reminders.filter((r) => !r.done && hasDue(r) && r.due <= now && r.notifiedFor !== r.due);
  if (!due.length) return;
  const canNotify = notifSupported() && Notification.permission === 'granted';
  for (const r of due) {
    if (canNotify && now - r.due < NOTIFY_WINDOW) {
      try {
        await notify(r.title, {
          body: r.notes || formatDue(r.due),
          tag: `lembrete-${r.id}`,
          data: { id: r.id, url: './#lembretes' },
          requireInteraction: true,
        });
      } catch (err) {
        console.warn('Falha ao notificar', err);
        continue;
      }
    }
    r.notifiedFor = r.due;
    await DB.put('reminders', r);
  }
  if (document.visibilityState === 'visible') render();
}

let checkTimer;
function scheduleCheck() {
  clearTimeout(checkTimer);
  const now = Date.now();
  const upcoming = state.reminders
    .filter((r) => !r.done && hasDue(r) && r.notifiedFor !== r.due)
    .map((r) => r.due)
    .sort((a, b) => a - b)[0];
  // Acorda no próximo vencimento (no máximo a cada 30 s, para não perder relógio adiantado/suspensão).
  const wait = upcoming ? Math.max(500, Math.min(upcoming - now, 30000)) : 30000;
  checkTimer = setTimeout(async () => { await checkDue(); scheduleCheck(); }, wait);
}

async function registerPeriodicSync() {
  // Só funciona no Chrome/Edge com o app instalado. Em outros navegadores não faz nada.
  try {
    const reg = await navigator.serviceWorker.ready;
    if (!('periodicSync' in reg)) return;
    const status = await navigator.permissions.query({ name: 'periodic-background-sync' });
    if (status.state !== 'granted') return;
    await reg.periodicSync.register('verificar-lembretes', { minInterval: 15 * 60 * 1000 });
  } catch (err) {
    console.info('Sincronização periódica indisponível', err);
  }
}

// ---------- Backup ----------
async function exportData() {
  const data = {
    app: 'painel-pessoal',
    version: 2,
    exportedAt: new Date().toISOString(),
    reminders: await DB.all('reminders'),
    notes: await DB.all('notes'),
    shopping: await DB.all('shopping'),
  };
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `painel-pessoal-${toDateInput(Date.now())}.json`;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  toast('Cópia exportada');
}

async function importData(file) {
  try {
    const data = JSON.parse(await file.text());
    if (data.app !== 'painel-pessoal' || !Array.isArray(data.reminders) || !Array.isArray(data.notes)) {
      throw new Error('formato');
    }
    const shopping = Array.isArray(data.shopping) ? data.shopping : [];
    const ok = confirm(`Importar ${data.reminders.length} lembrete(s), ${data.notes.length} anotação(ões) e ${shopping.length} item(ns) de compras? Itens com o mesmo ID serão substituídos; os outros continuam.`);
    if (!ok) return;
    for (const s of shopping) if (s && s.id && typeof s.name === 'string' && s.name.trim()) await DB.put('shopping', { inList: false, done: false, recurring: false, ...s });
    for (const r of data.reminders) if (r && r.id && r.title && (typeof r.due === 'number' || r.due === null)) await DB.put('reminders', r);
    for (const n of data.notes) if (n && n.id) await DB.put('notes', { title: '', body: '', ...n });
    await load();
    render();
    scheduleCheck();
    toast('Dados importados');
  } catch {
    toast('Arquivo inválido');
  }
}

// ---------- Início ----------
function bind() {
  const themeSel = $('#theme-select');
  if (themeSel && window.Tema) {
    themeSel.value = Tema.get();
    themeSel.addEventListener('change', () => {
      Tema.set(themeSel.value);
      toast(`Tema: ${themeSel.options[themeSel.selectedIndex].text}`);
    });
  }
  $$('.tab').forEach((t) => t.addEventListener('click', () => show(t.dataset.view)));
  window.addEventListener('hashchange', () => show(viewFromHash(), { push: false }));

  $('#fab').addEventListener('click', () => {
    if (state.view === 'notes') openNote();
    else if (state.view === 'shopping') { window.scrollTo(0, 0); $('#shop-input').focus(); }
    else openReminder();
  });

  $('#form-shop').addEventListener('submit', async (e) => {
    e.preventDefault();
    const input = $('#shop-input');
    const added = await addShopItem(input.value);
    input.value = '';
    if (added) renderShopping();
    input.focus();
  });
  $('#btn-open-recurring').addEventListener('click', openRecurring);
  $('#btn-rec-add').addEventListener('click', addRecurring);
  $('#rec-input').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); addRecurring(); } });
  $('#btn-rec-all').addEventListener('click', async () => {
    const missing = state.shopping.filter((x) => x.recurring && !(x.inList && !x.done));
    for (const item of missing) await addShopItem(item.name);
    renderShopping();
    renderRecurring();
    toast(missing.length === 1 ? '1 item posto na lista' : `${missing.length} itens postos na lista`);
  });
  closeOn($('#dlg-recurring'));
  $('#btn-clear-cart').addEventListener('click', clearCart);
  $('#stat-shopping-card').addEventListener('click', () => show('shopping'));

  $$('.seg').forEach((b) => b.addEventListener('click', () => {
    state.filter = b.dataset.filter;
    $$('.seg').forEach((x) => {
      x.classList.toggle('active', x === b);
      x.setAttribute('aria-selected', String(x === b));
    });
    renderReminders();
  }));

  $('#note-search').addEventListener('input', (e) => { state.search = e.target.value; renderNotes(); });

  $('#form-reminder').addEventListener('submit', submitReminder);
  $('#form-reminder').elements.nodate.addEventListener('change', syncNoDate);
  $('#form-note').addEventListener('submit', submitNote);
  closeOn($('#dlg-reminder'));
  closeOn($('#dlg-note'));
  closeOn($('#dlg-settings'));

  $('#btn-del-reminder').addEventListener('click', async () => {
    const r = state.editingReminder;
    if (r && confirm(`Excluir o lembrete "${r.title}"?`)) {
      await deleteReminder(r.id);
      $('#dlg-reminder').close();
      render();
      scheduleCheck();
      toast('Lembrete excluído');
    }
  });
  $('#btn-del-note').addEventListener('click', async () => {
    const n = state.editingNote;
    if (n && confirm(`Excluir a anotação "${n.title || 'Sem título'}"?`)) {
      await deleteNote(n.id);
      $('#dlg-note').close();
      render();
      toast('Anotação excluída');
    }
  });

  $('#btn-settings').addEventListener('click', () => {
    updateNotifSettings();
    $('#app-version').textContent = `Versão ${APP_VERSION}`;
    $('#dlg-settings').showModal();
  });
  $('#btn-enable-notif').addEventListener('click', requestNotifications);
  $('#btn-notif-settings').addEventListener('click', requestNotifications);
  $('#btn-test-notif').addEventListener('click', async () => {
    if (!notifSupported() || Notification.permission !== 'granted') {
      toast('Ative as notificações primeiro');
      return;
    }
    await notify('Teste do Painel', { body: 'As notificações estão funcionando.', tag: 'teste' });
  });
  $('#btn-export').addEventListener('click', exportData);
  $('#file-import').addEventListener('change', (e) => {
    const f = e.target.files[0];
    if (f) importData(f);
    e.target.value = '';
  });

  document.addEventListener('visibilitychange', async () => {
    if (document.visibilityState === 'visible') {
      await load();
      await checkDue();
      render();
      scheduleCheck();
    }
  });

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.addEventListener('message', async (e) => {
      if (e.data && e.data.type === 'abrir-lembrete') {
        await load();
        show('reminders');
        const r = state.reminders.find((x) => x.id === e.data.id);
        if (r) openReminder(r);
      }
    });
  }
}

async function init() {
  bind();
  await load();
  show(viewFromHash(), { push: false });

  const params = new URLSearchParams(location.search);
  const novo = params.get('novo');
  if (novo) {
    history.replaceState(null, '', location.pathname + location.hash);
    if (novo === 'anotacao') { show('notes'); openNote(); } else { show('reminders'); openReminder(); }
  }

  if ('serviceWorker' in navigator) {
    try {
      await navigator.serviceWorker.register('sw.js');
      if (notifSupported() && Notification.permission === 'granted') registerPeriodicSync();
    } catch (err) {
      console.warn('Service worker não registrado', err);
    }
  }

  await checkDue();
  scheduleCheck();
}

init();
