// Owner-only customer list: progress, days without visiting and WhatsApp follow-up.
import { rpc } from './api.js';
import { el, smallButton } from './dom.js';

const $ = (id) => document.getElementById(id);
const AWAY_DAYS = 15;
const NEAR_STAMPS = 2;

const FILTERS = {
  all: { label: 'Todos', match: () => true },
  away: { label: `Más de ${AWAY_DAYS} días`, match: (c) => c.days_away > AWAY_DAYS },
  near: { label: 'Les falta poco', match: (c, goal) => c.balance < goal && goal - c.balance <= NEAR_STAMPS },
  ready: { label: 'Premio listo', match: (c, goal) => c.balance >= goal },
};

let data = { goal: 0, reward: '', customers: [] };
let filter = 'all';
let actions = { run: () => {}, stopPromotions: async () => {} };

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

export function messageFor(customer, { goal, reward }) {
  const name = customer.full_name.split(' ')[0];
  const missing = goal - customer.balance;
  const greeting = `Hola ${name}, te escribimos de Que Tortas Premium!`;
  const stop = 'Si no quieres recibir más mensajes, respóndenos NO.';
  let body = `Llevas ${customer.balance} de ${goal} sellos para ganar ${reward}. ¡Te esperamos!`;
  if (missing <= 0) body = `¡Completaste tus sellos! Tu premio te espera: ${reward}. Muestra tu código en caja para reclamarlo.`;
  else if (missing <= NEAR_STAMPS) body = `¡Ya casi! Te ${missing === 1 ? 'falta 1 sello' : `faltan ${missing} sellos`} para ganar ${reward}. ¡Te esperamos!`;
  else if (customer.days_away > AWAY_DAYS) body = `Hace días no te vemos por acá. Llevas ${customer.balance} de ${goal} sellos para ganar ${reward}. ¡Te esperamos!`;
  return `${greeting} ${body}\n\n${stop}`;
}

function visitText({ has_visits: hasVisits, days_away: days }) {
  if (!hasVisits) return days === 0 ? 'Se registró hoy, sin sellos aún' : `Sin sellos, registrado hace ${plural(days, 'día', 'días')}`;
  return days === 0 ? 'Vino hoy' : `No viene hace ${plural(days, 'día', 'días')}`;
}

async function stopPromotions(customer) {
  if (!confirm(`¿Dejar de enviarle promociones a ${customer.full_name}?`)) return;
  await actions.stopPromotions(customer.id);
}

function customerRow(customer) {
  const row = el('li', 'staff-row');
  const info = el('div');
  const redeemed = customer.redeems ? ` · ${plural(customer.redeems, 'premio canjeado', 'premios canjeados')}` : '';
  info.append(
    el('strong', '', customer.full_name),
    el('small', 'muted', `${customer.balance} / ${data.goal} sellos${redeemed}`),
    el('small', 'muted', visitText(customer)),
  );
  const buttons = el('div', 'staff-buttons');
  if (customer.phone) {
    const link = el('a', 'btn small whatsapp', 'WhatsApp');
    link.href = `https://wa.me/57${customer.phone}?text=${encodeURIComponent(messageFor(customer, data))}`;
    link.target = '_blank';
    link.rel = 'noopener';
    buttons.append(link, smallButton('No enviar', (button) => actions.run(button, () => stopPromotions(customer))));
  } else {
    buttons.append(el('small', 'muted', 'No autorizó WhatsApp'));
  }
  row.append(info, buttons);
  return row;
}

function render() {
  const { goal, customers } = data;
  $('customer-count').textContent = plural(customers.length, 'cliente registrado', 'clientes registrados');
  $('customer-filters').replaceChildren(...Object.entries(FILTERS).map(([key, { label, match }]) => {
    const count = customers.filter((c) => match(c, goal)).length;
    const chip = el('button', `chip${key === filter ? ' active' : ''}`, `${label} (${count})`);
    chip.type = 'button';
    chip.setAttribute('aria-pressed', key === filter);
    chip.addEventListener('click', () => { filter = key; render(); });
    return chip;
  }));
  const visible = customers.filter((c) => FILTERS[filter].match(c, goal));
  $('customer-list').replaceChildren(...(visible.length
    ? visible.map(customerRow)
    : [el('li', 'muted', 'No hay clientes en esta lista.')]));
}

export async function loadCustomers(pin) {
  data = await rpc('owner_customers', { p_pin: pin });
  render();
}

export function clearCustomers() {
  data = { goal: 0, reward: '', customers: [] };
  filter = 'all';
  $('customer-list').replaceChildren();
  $('customer-filters').replaceChildren();
  $('customer-count').textContent = '';
}

export function setupCustomers(options) { actions = options; }
