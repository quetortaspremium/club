// Owner-only section of the cashier page: staff PINs and recent activity.
import { rpc, friendlyError } from './api.js';
import { clearCustomers, loadCustomers, setupCustomers } from './customers.js';
import { el, smallButton } from './dom.js';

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

function hideNewPin() {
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
  if (member.active) buttons.append(smallButton('Nuevo PIN', (button) => run(button, () => resetPin(member))));
  if (!member.is_owner) {
    buttons.append(smallButton(member.active ? 'Desactivar' : 'Activar', (button) => run(button, () => toggleActive(member))));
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
    await loadCustomers(getPin());
    const { staff, events } = await rpc('owner_overview', { p_pin: getPin() });
    $('staff-list').replaceChildren(...staff.map(staffRow));
    $('event-list').replaceChildren(...(events.length
      ? events.map(eventRow)
      : [el('li', 'muted', 'Todavía no hay movimientos.')]));
  } catch (err) {
    if (!onAuthError(err)) setMsg(friendlyError(err));
  }
}

export function clearAdmin() {
  hideNewPin();
  clearCustomers();
  setMsg('');
  $('staff-list').replaceChildren();
  $('event-list').replaceChildren();
}

export function setupAdmin(options) {
  ({ getPin, onOwnPinChanged, onAuthError } = options);
  setupCustomers({
    run,
    stopPromotions: async (id) => {
      await rpc('owner_stop_promotions', { p_pin: getPin(), p_customer_id: id });
      await loadCustomers(getPin());
    },
  });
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
