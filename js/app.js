import { CONFIG } from './config.js';
import { rpc, friendlyError } from './api.js';
import { confetti, prefersReducedMotion } from './effects.js';

const TOKEN_KEY = 'qtp_club_token';
const SEEN_KEY = 'qtp_club_seen_balance';
const LIVE_INTERVAL_MS = 4000;
const LIVE_MAX_MS = 3 * 60 * 1000;
const STAMP_STAGGER_MS = 140;
const STAMP_LAND_MS = 500;
const MONTHS = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio',
  'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
const CUP_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="#fcf5ed" stroke-width="2"><path d="M4 9h13v5a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5z"/><path d="M17 10h1.5a2.5 2.5 0 0 1 0 5H17M8 3c0 1.5 1 1.5 1 3M12 3c0 1.5 1 1.5 1 3"/></svg>';

const $ = (id) => document.getElementById(id);
let card = null;
let liveTimer = null;
let lastRequest = 0;

function show(view) {
  for (const v of ['loading', 'guest', 'register', 'home']) {
    $(`view-${v}`).classList.toggle('hidden', v !== view);
  }
  $('quick-actions').classList.toggle('hidden', view === 'register');
}

function openModal(id) { $(id).classList.add('open'); }
function closeModals() {
  stopLiveUpdates();
  document.querySelectorAll('.modal.open').forEach((m) => m.classList.remove('open'));
}

// ---------- card ----------

// Last balance this device displayed, so stamps earned while the page was closed still animate.
function seenBalance() {
  const saved = localStorage.getItem(SEEN_KEY);
  return saved === null ? null : Number(saved);
}

function renderCard(data) {
  const previous = seenBalance() ?? data.balance;
  const unchanged = card && card.balance === data.balance && card.goal === data.goal && card.reward === data.reward;
  card = data;
  if (unchanged) return; // do not restart animations on a refresh with no news
  localStorage.setItem(SEEN_KEY, data.balance);

  const filled = Math.min(data.balance, data.goal);
  const firstNew = Math.min(previous, filled);
  $('home-greeting').textContent = `Hola, ${data.first_name}`;
  $('home-progress').textContent = `${filled} / ${data.goal} sellos para ${data.reward}`;

  $('stamps').innerHTML = Array.from({ length: data.goal }, (_, i) =>
    `<div class="stamp${i < filled ? ' filled' : ''}${i >= firstNew && i < filled ? ' just-added' : ''}"`
    + ` style="--delay:${Math.max(0, i - firstNew) * STAMP_STAGGER_MS}ms" aria-hidden="true">${CUP_ICON}</div>`).join('');
  $('stamps').setAttribute('aria-label', `${filled} de ${data.goal} sellos`);

  requestAnimationFrame(() => {
    $('progress-fill').style.transform = `scaleX(${filled / data.goal})`;
  });

  const ready = data.balance >= data.goal;
  $('stamp-card').classList.toggle('ready', ready);
  $('reward-ready').classList.toggle('hidden', !ready);
  $('reward-ready').textContent = ready ? `¡Tu premio está listo! Pide ${data.reward} en caja.` : '';

  if (ready && previous < data.goal) {
    const landed = (filled - firstNew) * STAMP_STAGGER_MS + STAMP_LAND_MS;
    setTimeout(() => confetti($('stamps')), landed);
  }
}

async function loadCard() {
  const token = localStorage.getItem(TOKEN_KEY);
  if (!token) { showGuest(); return; }
  const request = ++lastRequest;
  try {
    const data = await rpc('get_card', { p_token: token });
    if (request !== lastRequest) return; // a newer refresh is already on its way
    show('home');
    renderCard(data);
  } catch (err) {
    if (String(err.message).includes('card_not_found')) {
      localStorage.removeItem(TOKEN_KEY);
      localStorage.removeItem(SEEN_KEY);
      card = null;
      closeModals();
      showGuest();
    } else if (card) {
      show('home'); // keep the last known card if the network fails on refresh
    } else {
      $('view-loading').innerHTML = `<p class="msg error">${friendlyError(err)}</p>`;
    }
  }
}

// While the code is on screen, watch for the stamp the cashier is about to add.
function startLiveUpdates() {
  stopLiveUpdates();
  const startedAt = Date.now();
  const balanceAtOpen = card.balance;

  const tick = async () => {
    const timer = liveTimer;
    if (document.visibilityState === 'visible') {
      try {
        const data = await rpc('get_card', { p_token: localStorage.getItem(TOKEN_KEY) });
        if (timer !== liveTimer) return; // the modal was closed meanwhile
        if (data.balance !== balanceAtOpen) {
          closeModals();
          window.scrollTo({ top: 0, behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
          lastRequest++; // discard any older refresh still in flight
          setTimeout(() => renderCard(data), 300); // let the sheet slide away first
          return;
        }
      } catch { /* a failed check is retried on the next tick */ }
    }
    if (timer === liveTimer && Date.now() - startedAt < LIVE_MAX_MS) {
      liveTimer = setTimeout(tick, LIVE_INTERVAL_MS);
    }
  };
  liveTimer = setTimeout(tick, LIVE_INTERVAL_MS);
}

function stopLiveUpdates() {
  clearTimeout(liveTimer);
  liveTimer = null;
}

// ---------- guest ----------

let offerLoaded = false;

async function showGuest() {
  show('guest');
  if (offerLoaded) return;
  try {
    const { goal, reward } = await rpc('get_club_info');
    $('join-title').textContent = `Únete al club y gana ${reward}`;
    $('join-detail').textContent = `Junta ${goal} sellos con tus compras`;
    offerLoaded = true;
  } catch { /* the generic invitation stays in place */ }
}

function openRegister(recovering) {
  $('register-title').textContent = recovering ? 'Recupera tu tarjeta' : 'Únete al club y gana premios';
  $('register-subtitle').textContent = recovering
    ? 'Escribe el mismo correo y documento con los que te registraste.'
    : 'Junta sellos con cada compra y reclama tu premio.';
  $('register-msg').textContent = '';
  history.pushState({ register: true }, ''); // the phone's back gesture closes the form
  show('register');
  window.scrollTo(0, 0);
  $('register-title').focus({ preventScroll: true });
}

function onHistoryChange() {
  if (localStorage.getItem(TOKEN_KEY)) return;
  if (history.state?.register) show('register');
  else showGuest();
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
    history.replaceState(null, '');
    await loadCard();
    window.scrollTo(0, 0);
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
  startLiveUpdates();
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
if (history.state?.register) history.replaceState(null, ''); // a reload starts from the options
$('join-btn').addEventListener('click', () => openRegister(false));
$('recover-btn').addEventListener('click', () => openRegister(true));
$('register-back').addEventListener('click', () => history.back());
window.addEventListener('popstate', onHistoryChange);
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
  const watching = $('modal-code').classList.contains('open') && liveTimer;
  if (document.visibilityState === 'visible' && !watching && localStorage.getItem(TOKEN_KEY)) loadCard();
});

loadCard();
