// Public configuration. The publishable key is safe to ship: the database only exposes
// the RPC functions defined in supabase/migrations, never the tables.
export const CONFIG = {
  supabaseUrl: 'https://wsharuqifvfzuyirrslm.supabase.co',
  supabaseKey: 'sb_publishable_dGqGfglZtrkKC_gv3m6VXw_qOs6DyTN',

  menuUrl: 'https://quetortaspremium.github.io',

  // Google Business Profile → "Pedir reseñas" → copy the link and paste it here.
  googleReviewUrl: '',

  wifi: {
    ssid: 'QUE_TORTAS_PREMIUM_INVITADOS',
    password: 'Majose_2210*', // Guest WiFi password (it is printed on the tables anyway).
  },

  consentVersion: 'v2-2026-12',
};
