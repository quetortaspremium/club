import { CONFIG } from './config.js';
import { rpc, friendlyError } from './api.js';

const TOKEN_KEY = 'qtp_club_token';
const MONTHS = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio',
  'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
const CUP_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="#fcf5ed" stroke-width="2"><path d="M4 9h13v5a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5z"/><path d="M17 10h1.5a2.5 2.5 0 0 1 0 5H17M8 3c0 1.5 1 1.5 1 3M12 3c0 1.5 1 1.5 1 3"/></svg>';

const $ = (id) => document.getElementById(id);
let card = null;

function show(view) {
  for (const v of ['loading', 'register', 'home']) {
    $(`view-${v}`).classList.toggle('hidden', v !== view);
  }
}

function openModal(id) { $(id).classList.add('open'); }
function closeModals() { document.querySelectorAll('.modal.open').forEach((m) => m.classList.remove('open')); }

// ---------- card ----------

function renderCard(data) {
  card = data;
  const filled = Math.min(data.balance, data.goal);
  $('home-greeting').textContent = `Hola, ${data.first_name}`;
  $('home-progress').textContent = `${filled} / ${data.goal} sellos para ${data.reward}`;

  $('stamps').innerHTML = Array.from({ length: data.goal }, (_, i) =>
    `<div class="stamp${i < filled ? ' filled' : ''}" aria-hidden="true">${CUP_ICON}</div>`).join('');
  $('stamps').setAttribute('aria-label', `${filled} de ${data.goal} sellos`);

  const ready = data.balance >= data.goal;
  $('reward-ready').classList.toggle('hidden', !ready);
  $('reward-ready').textContent = ready ? `¡Tu premio está listo! Pide ${data.reward} en caja.` : '';
}

async function loadCard() {
  const token = localStorage.getItem(TOKEN_KEY);
  if (!token) { show('register'); return; }
  try {
    renderCard(await rpc('get_card', { p_token: token }));
    show('home');
  } catch (err) {
    if (String(err.message).includes('card_not_found')) {
      localStorage.removeItem(TOKEN_KEY);
      show('register');
    } else if (card) {
      show('home'); // keep the last known card if the network fails on refresh
    } else {
      $('view-loading').innerHTML = `<p class="msg error">${friendlyError(err)}</p>`;
    }
  }
}

// ---------- registration ----------

function fillBirthdaySelects() {
  MONTHS.forEach((m, i) => $('f-month').add(new Option(m, i + 1)));
  for (let d = 1; d <= 31; d++) $('f-day').add(new Option(d, d));
}

function validate(form) {
  const name = form.name.value.trim();
  const email = form.email.value.trim();
  const doc = form.doc.value.replace(/\D/g, '');
  if (name.length < 3) return 'Escribe tu nombre completo.';
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return 'Escribe un correo válido.';
  if (doc.length < 5 || doc.length > 12) return 'Escribe tu número de documento (solo números).';
  if (form.month.value !== '0' && form.day.value === '0') return 'Elige también el día de tu cumpleaños.';
  if (!$('f-consent').checked) return 'Debes autorizar el tratamiento de datos para unirte al club.';
  return null;
}

async function onRegister(e) {
  e.preventDefault();
  const form = e.target;
  const problem = validate(form);
  $('register-msg').textContent = problem || '';
  if (problem) return;

  $('register-btn').disabled = true;
  $('register-btn').textContent = 'Creando tu tarjeta…';
  try {
    const result = await rpc('register_customer', {
      p_full_name: form.name.value.trim(),
      p_email: form.email.value.trim(),
      p_doc_number: form.doc.value.replace(/\D/g, ''),
      p_birth_month: Number(form.month.value),
      p_birth_day: Number(form.day.value),
      p_marketing_opt_in: $('f-marketing').checked,
      p_data_consent: $('f-consent').checked,
      p_consent_version: CONFIG.consentVersion,
    });
    localStorage.setItem(TOKEN_KEY, result.token);
    await loadCard();
  } catch (err) {
    $('register-msg').textContent = friendlyError(err);
  } finally {
    $('register-btn').disabled = false;
    $('register-btn').textContent = 'Obtener mi tarjeta';
  }
}

// ---------- actions ----------

function showCode() {
  if (!card) return;
  const qr = window.qrcode(0, 'M');
  qr.addData(`QTP:${card.card_code}`);
  qr.make();
  $('qr-box').innerHTML = qr.createSvgTag({ cellSize: 6, margin: 2, scalable: true });
  $('code-text').textContent = card.card_code;
  openModal('modal-code');
}

function setupLinks() {
  $('menu-link').href = CONFIG.menuUrl;
  const review = $('review-link');
  if (CONFIG.googleReviewUrl) {
    review.href = CONFIG.googleReviewUrl;
  } else {
    review.href = 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent('Que Tortas Premium Aguachica');
  }

  $('wifi-ssid').value = CONFIG.wifi.ssid;
  $('wifi-pass').value = CONFIG.wifi.password || 'Pídela en caja';
  $('wifi-copy').disabled = !CONFIG.wifi.password;
}

async function copyWifi() {
  try {
    await navigator.clipboard.writeText(CONFIG.wifi.password);
  } catch {
    $('wifi-pass').select();
    document.execCommand('copy');
  }
  $('wifi-msg').textContent = 'Clave copiada.';
}

async function onSuggest(e) {
  e.preventDefault();
  const text = $('suggest-text').value.trim();
  const msg = $('suggest-msg');
  msg.className = 'msg';
  if (text.length < 3) { msg.classList.add('error'); msg.textContent = 'Escribe un poco más.'; return; }
  $('suggest-send').disabled = true;
  try {
    await rpc('submit_suggestion', { p_token: localStorage.getItem(TOKEN_KEY), p_message: text });
    $('suggest-text').value = '';
    msg.classList.add('ok');
    msg.textContent = '¡Gracias! Recibimos tu sugerencia.';
  } catch (err) {
    msg.classList.add('error');
    msg.textContent = friendlyError(err);
  } finally {
    $('suggest-send').disabled = false;
  }
}

// ---------- init ----------

fillBirthdaySelects();
setupLinks();
$('register-form').addEventListener('submit', onRegister);
$('show-code-btn').addEventListener('click', showCode);
$('wifi-btn').addEventListener('click', () => { $('wifi-msg').textContent = ''; openModal('modal-wifi'); });
$('wifi-copy').addEventListener('click', copyWifi);
$('suggest-btn').addEventListener('click', () => { $('suggest-msg').textContent = ''; openModal('modal-suggest'); });
$('suggest-form').addEventListener('submit', onSuggest);
document.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', closeModals));
document.querySelectorAll('.modal').forEach((m) => m.addEventListener('click', (e) => { if (e.target === m) closeModals(); }));

// Refresh the stamps when the customer comes back to the tab (e.g. right after paying).
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && localStorage.getItem(TOKEN_KEY)) loadCard();
});

loadCard();
