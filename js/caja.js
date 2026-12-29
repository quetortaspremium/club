import { rpc, friendlyError } from './api.js';

// The PIN lives only in this tab's session and is re-checked by the database on every action.
const PIN_KEY = 'qtp_staff_pin';
const $ = (id) => document.getElementById(id);

let currentCode = null;
let scanner = null;

const pin = () => sessionStorage.getItem(PIN_KEY);

function setMsg(id, text, kind = 'error') {
  $(id).className = `msg ${kind}`;
  $(id).textContent = text;
}

function showScanView(on) {
  $('view-pin').classList.toggle('hidden', on);
  $('view-scan').classList.toggle('hidden', !on);
}

function renderCustomer(data) {
  currentCode = data.card_code;
  const ready = data.balance >= data.goal;
  $('customer-card').classList.remove('hidden');
  $('c-name').textContent = data.first_name;
  $('c-code').textContent = data.card_code;
  $('c-balance').textContent = `${Math.min(data.balance, data.goal)} / ${data.goal} sellos`;
  $('c-ready').classList.toggle('hidden', !ready);
  $('c-ready').textContent = ready ? `Premio disponible: ${data.reward}` : '';
  $('redeem-btn').disabled = !ready;
}

function handleAuthError(err) {
  if (/pin_invalid|pin_locked/.test(err.message)) {
    sessionStorage.removeItem(PIN_KEY);
    showScanView(false);
    setMsg('pin-msg', friendlyError(err));
    return true;
  }
  return false;
}

async function onPin(e) {
  e.preventDefault();
  $('pin-btn').disabled = true;
  try {
    await rpc('staff_verify_pin', { p_pin: $('pin').value });
    sessionStorage.setItem(PIN_KEY, $('pin').value);
    $('pin').value = '';
    setMsg('pin-msg', '');
    showScanView(true);
  } catch (err) {
    setMsg('pin-msg', friendlyError(err));
  } finally {
    $('pin-btn').disabled = false;
  }
}

async function lookup(code) {
  setMsg('scan-msg', '');
  setMsg('action-msg', '');
  try {
    renderCustomer(await rpc('staff_lookup', { p_pin: pin(), p_code: code }));
  } catch (err) {
    if (!handleAuthError(err)) {
      $('customer-card').classList.add('hidden');
      setMsg('scan-msg', friendlyError(err));
    }
  }
}

async function act(fn, okText) {
  if (!currentCode) return;
  const buttons = [$('stamp-btn'), $('redeem-btn')];
  buttons.forEach((b) => { b.disabled = true; });
  try {
    const data = await rpc(fn, { p_pin: pin(), p_code: currentCode });
    renderCustomer(data);
    setMsg('action-msg', okText(data), 'ok');
  } catch (err) {
    if (!handleAuthError(err)) setMsg('action-msg', friendlyError(err));
  } finally {
    $('stamp-btn').disabled = false;
    if (currentCode) $('redeem-btn').disabled = $('c-ready').classList.contains('hidden');
  }
}

async function stopScanner() {
  if (scanner) {
    try { await scanner.stop(); } catch { /* already stopped */ }
    scanner.clear();
    scanner = null;
  }
  $('scan-btn').textContent = 'Escanear QR';
}

async function toggleScanner() {
  if (scanner) { await stopScanner(); return; }
  if (!window.Html5Qrcode) { setMsg('scan-msg', 'No se pudo cargar el lector de QR. Escribe el código.'); return; }
  scanner = new window.Html5Qrcode('reader');
  $('scan-btn').textContent = 'Detener cámara';
  try {
    await scanner.start(
      { facingMode: 'environment' },
      { fps: 10, qrbox: 220 },
      async (text) => {
        await stopScanner();
        lookup(text);
      },
    );
  } catch {
    await stopScanner();
    setMsg('scan-msg', 'No se pudo abrir la cámara. Revisa el permiso o escribe el código.');
  }
}

$('pin-form').addEventListener('submit', onPin);
$('scan-btn').addEventListener('click', toggleScanner);
$('code-form').addEventListener('submit', (e) => { e.preventDefault(); lookup($('code').value.trim()); });
$('stamp-btn').addEventListener('click', () => act('staff_add_stamp', (d) => `Sello sumado a ${d.first_name}.`));
$('redeem-btn').addEventListener('click', () => {
  if (confirm('¿Confirmas que entregaste el premio?')) {
    act('staff_redeem', (d) => `Premio canjeado. Entrégale: ${d.reward}.`);
  }
});
$('logout-btn').addEventListener('click', async () => {
  await stopScanner();
  sessionStorage.removeItem(PIN_KEY);
  currentCode = null;
  $('customer-card').classList.add('hidden');
  showScanView(false);
});

showScanView(Boolean(pin()));
