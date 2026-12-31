// Owner-only customer list: progress, days without visiting and WhatsApp follow-up.
import { rpc } from './api.js';
import { cell, el, emptyRow, smallButton } from './dom.js';

const $ = (id) => document.getElementById(id);
const AWAY_DAYS = 15;
const NEAR_STAMPS = 2;

const FILTERS = {
  all: { label: 'Clientes registrados', match: () => true },
  away: { label: `Más de ${AWAY_DAYS} días sin venir`, match: (c) => c.days_away > AWAY_DAYS },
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

function messageCell(customer) {
  if (!customer.phone) return cell('', el('small', '', 'No autorizó WhatsApp'));
  const link = el('a', 'btn small whatsapp', 'WhatsApp');
  link.href = `https://wa.me/57${customer.phone}?text=${encodeURIComponent(messageFor(customer, data))}`;
  link.target = '_blank';
  link.rel = 'noopener';
  const buttons = el('div', 'row-buttons');
  buttons.append(link, smallButton('No enviar', (button) => actions.run(button, () => stopPromotions(customer))));
  return cell('', buttons);
}

function customerRow(customer) {
  const row = el('tr');
  row.append(
    cell('', customer.full_name, el('small', '', customer.card_code)),
    cell('Sellos', `${customer.balance} / ${data.goal}`),
    cell('Premios canjeados', customer.redeems),
    cell('', visitText(customer)),
    messageCell(customer),
  );
  return row;
}

// Accents and case are ignored, so "pena" finds "Peña".
const normalize = (text) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

function renderStats() {
  $('customer-filters').replaceChildren(...Object.entries(FILTERS).map(([key, { label, match }]) => {
    const stat = el('button', 'stat');
    stat.type = 'button';
    stat.setAttribute('aria-pressed', key === filter);
    stat.append(el('strong', '', data.customers.filter((c) => match(c, data.goal)).length), label);
    stat.addEventListener('click', () => {
      filter = key;
      render();
      $('customer-filters').children[Object.keys(FILTERS).indexOf(key)].focus();
    });
    return stat;
  }));
}

function renderRows() {
  const search = normalize($('customer-search').value.trim());
  const visible = data.customers.filter((c) => FILTERS[filter].match(c, data.goal)
    && normalize(`${c.full_name} ${c.card_code}`).includes(search));
  $('customer-list').replaceChildren(...(visible.length
    ? visible.map(customerRow)
    : [emptyRow(5, search ? 'Ningún cliente coincide con la búsqueda.' : 'No hay clientes en esta lista.')]));
}

function render() {
  renderStats();
  renderRows();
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
  $('customer-search').value = '';
}

export function setupCustomers(options) {
  actions = options;
  $('customer-search').addEventListener('input', renderRows);
}
