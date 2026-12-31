import { CONFIG } from './config.js';

const MESSAGES = {
  consent_required: 'Debes aceptar el tratamiento de datos para continuar.',
  phone_registered: 'Ese celular ya tiene tarjeta, pero el cumpleaños no coincide. Revísalo o pide ayuda en caja.',
  recovery_locked: 'Demasiados intentos con ese celular. Espera una hora o pide ayuda en caja.',
  phone_taken: 'Ese celular ya está en otra tarjeta. Revísalo o pide ayuda en caja.',
  phone_invalid: 'Escribe tu celular: 10 números que empiezan por 3.',
  birthday_invalid: 'Revisa la fecha de cumpleaños.',
  card_not_found: 'No encontramos esa tarjeta.',
  pin_invalid: 'PIN incorrecto.',
  pin_locked: 'Demasiados intentos. Espera 5 minutos.',
  too_soon: 'Ya se sumó un sello hace un momento. Espera unos segundos.',
  daily_limit: 'Este cliente ya llegó al máximo de sellos de hoy.',
  owner_only: 'Solo el administrador puede hacer eso.',
  staff_not_found: 'No encontramos ese cajero.',
  not_enough_stamps: 'Todavía no completa los sellos para el premio.',
};

export function friendlyError(err) {
  const raw = String(err?.message || err || '');
  const key = Object.keys(MESSAGES).find((k) => raw.includes(k));
  if (key) return MESSAGES[key];
  if (raw.includes('check constraint') || raw.includes('violates')) {
    return 'Revisa los datos: hay un campo con un formato no válido.';
  }
  return 'No pudimos conectarnos. Revisa tu internet e intenta de nuevo.';
}

export async function rpc(name, args = {}) {
  const res = await fetch(`${CONFIG.supabaseUrl}/rest/v1/rpc/${name}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: CONFIG.supabaseKey },
    body: JSON.stringify(args),
  });
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) throw new Error(data?.message || `http_${res.status}`);
  if (data && data.error) throw new Error(data.error);
  return data;
}
