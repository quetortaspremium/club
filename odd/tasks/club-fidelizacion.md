# Club de fidelización — Que Tortas Premium

## Objective
Customer-facing loyalty page reached from the table QR / NFC sticker: registration with
data-processing consent, stamp card, menu link, guest WiFi, Google review link and
suggestion box, plus a PIN-protected cashier panel to add stamps and redeem rewards.

## Scope (Phase 1)
- Static site (GitHub Pages compatible): `index.html` (customer), `caja.html` (cashier), `privacidad.html` (data policy).
- Supabase project `club-quetortaspremium` (ref `wsharuqifvfzuyirrslm`): tables locked by RLS, all access through SECURITY DEFINER RPCs.
- Out of scope: Apple/Google Wallet passes and proximity notifications (Phase 3).

## Constraints
- Separate repository from the menu site (https://quetortaspremium.github.io); the menu is only linked.
- Colombian Ley 1581/2012: explicit, unticked consent checkbox; marketing opt-in separate.
- Google review policy: no incentives and no review gating.
- Customers must never be able to add stamps themselves.

## Tasks
- [x] T1 Database schema + RPCs (route: inline, single SQL file) — applied to Supabase; PIN failures commit (no raise) so lockout works.
- [x] T2 Customer page (registration, card, links, suggestions)
- [x] T3 Cashier page (PIN, QR scan / code entry, stamp, redeem)
- [x] T4 Privacy policy page
- [x] T5 End-to-end browser check on localhost

## Verification (2026-12-29)
- Registration: month-without-day and missing consent blocked client-side; valid registration shows 0/8 card.
- Cashier: wrong PIN rejected; code lookup, add stamp, 20 s double-scan guard, redeem at 8/8 → 0/8.
- REST with publishable key: `customers` select returns `[]`, direct `stamp_events` insert denied by RLS, `_check_pin` permission denied.
- Not verified: camera QR scanning on a real phone (needs HTTPS deploy), Google review link (pending URL).
- Test data deleted afterwards.

## Next step
Owner creates GitHub repo in the local's account, then enable Pages; fill review URL and WiFi password.

## Route notes
Inline: small static site written by the parent, which already holds the brand, menu and router context.

## Pending inputs from owner
- Google review link, guest WiFi password, stamp goal and reward (defaults: 8 stamps = 1 free coffee), final cashier PIN.
