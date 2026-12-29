// Owner-only section of the cashier page: staff PINs and recent activity.
import { rpc, friendlyError } from './api.js';

const $ = (id) => document.getElementById(id);
const DATE_FORMAT = new Intl.DateTimeFormat('es-CO', {
  timeZone: 'America/Bogota', day: '2-digit', month: 'short', hour: 'numeric', minute: '2-digit',
});

let getPin = () => null;
let onOwnPinChanged = () => {};
let onAuthError = () => false;

function setMsg(text, kind = 'error') {
  $('admin-msg').className = `msg ${kind}`;
  $('admin-msg').textContent = text;
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function smallButton(text, onClick) {
  const button = el('button', 'btn secondary small', text);
  button.type = 'button';
  button.addEventListener('click', () => run(button, onClick));
  return button;
}

async function run(button, action) {
  button.disabled = true;
  setMsg('');
  try {
    await action();
  } catch (err) {
    if (!onAuthError(err)) setMsg(friendlyError(err));
  } finally {
    button.disabled = false;
  }
}

function showNewPin({ name, new_pin: newPin }) {
  $('new-pin').classList.remove('hidden');
  $('new-pin-name').textContent = `PIN de ${name}`;
  $('new-pin-value').textContent = newPin;
  $('new-pin').scrollIntoView({ block: 'center' });
}

export function hideNewPin() {
  $('new-pin').classList.add('hidden');
  $('new-pin-value').textContent = '';
}

async function resetPin(member) {
  if (!confirm(`¿Crear un PIN nuevo para ${member.name}? El anterior deja de funcionar.`)) return;
  const result = await rpc('owner_reset_pin', { p_pin: getPin(), p_staff_id: member.id });
  if (member.is_owner) onOwnPinChanged(result.new_pin);
  showNewPin(result);
}

async function toggleActive(member) {
  if (member.active && !confirm(`¿Desactivar a ${member.name}? Su PIN deja de funcionar.`)) return;
  await rpc('owner_set_staff_active', { p_pin: getPin(), p_staff_id: member.id, p_active: !member.active });
  hideNewPin();
  await loadAdmin();
}

function staffRow(member) {
  const row = el('li', `staff-row${member.active ? '' : ' inactive'}`);
  const info = el('div');
  info.append(
    el('strong', '', member.name),
    el('small', 'muted', member.active ? `Sellos hoy: ${member.stamps_today}` : 'Desactivado'),
  );
  const buttons = el('div', 'staff-buttons');
  if (member.active) buttons.append(smallButton('Nuevo PIN', () => resetPin(member)));
  if (!member.is_owner) {
    buttons.append(smallButton(member.active ? 'Desactivar' : 'Activar', () => toggleActive(member)));
  }
  row.append(info, buttons);
  return row;
}

function eventRow(event) {
  const row = el('li', 'event-row');
  const what = event.kind === 'stamp' ? 'Sello' : 'Premio canjeado';
  row.append(
    el('strong', '', `${what} · ${event.customer} (${event.card_code})`),
    el('small', 'muted', `${event.staff} · ${DATE_FORMAT.format(new Date(event.created_at))}`),
  );
  return row;
}

export async function loadAdmin() {
  try {
    const { staff, events } = await rpc('owner_overview', { p_pin: getPin() });
    $('staff-list').replaceChildren(...staff.map(staffRow));
    $('event-list').replaceChildren(...(events.length
      ? events.map(eventRow)
      : [el('li', 'muted', 'Todavía no hay movimientos.')]));
  } catch (err) {
    if (!onAuthError(err)) setMsg(friendlyError(err));
  }
}

export function setupAdmin(options) {
  ({ getPin, onOwnPinChanged, onAuthError } = options);
  $('staff-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const name = $('staff-name').value.trim();
    if (name.length < 2) { setMsg('Escribe el nombre del cajero.'); return; }
    run($('staff-add'), async () => {
      const result = await rpc('owner_add_staff', { p_pin: getPin(), p_name: name });
      $('staff-name').value = '';
      showNewPin(result);
      await loadAdmin();
    });
  });
  $('new-pin-close').addEventListener('click', hideNewPin);
  $('admin-refresh').addEventListener('click', () => run($('admin-refresh'), loadAdmin));
}
