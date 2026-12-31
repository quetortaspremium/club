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
- [x] T6 Publish to GitHub Pages (https://quetortaspremium.github.io/club/)
- [x] T7 Card animations, progress bar and live stamp updates (route: inline; `js/effects.js`, no libraries)
- [x] T8 Guest home: join button first, menu/WiFi/review/suggestions open without registering (route: inline; offer text from `get_club_info`, migration 002 applied)
- [x] T9 Individual staff PINs, stamp attribution, owner section and daily limit of 2 (route: inline; `js/admin.js`, migration 003 applied)
- [x] T10 Slim join button; registration with name, phone and birthday only; owner customer list with WhatsApp links (route: inline; `js/customers.js`, migration 004 applied)
- [x] T11 After publishing T10: dropped `register_customer` (migration 005) and deleted the emails and ID numbers of the 2 earlier customers, confirmed by the owner
- [x] T12 Owner layout: counter on the left, Clientes/Cajeros/Movimientos tabs on the right, one screen on a computer (route: inline; `css/caja.css`)

## Verification (2026-12-29)
- Registration: month-without-day and missing consent blocked client-side; valid registration shows 0/8 card.
- Cashier: wrong PIN rejected; code lookup, add stamp, 20 s double-scan guard, redeem at 8/8 → 0/8.
- REST with publishable key: `customers` select returns `[]`, direct `stamp_events` insert denied by RLS, `_check_pin` permission denied.
- Owner confirmed the published site works; Google review link still pending.
- T7 checked at 375x812 with mocked `get_card` responses: live stamp, 8/8 celebration, network failure during polling, polling stops on close, second tab sync, reset after redeem. Not run: reduced-motion mode, real phone.
- T8 checked at 375x812 with mocked writes: guest options, anonymous suggestion (null token), form open/back, consent check, card after registering.
- T9 database rules checked in a rolled-back transaction (attribution, owner-only access, 20 s guard, daily limit, next day, redeem, PIN reset, deactivation, lockout); page checked at 375x812 with mocked responses. Not run: simultaneous scans, real phone.
- T10 database rules checked in a rolled-back transaction (recovery by phone + birthday, 5-attempt lock, invalid data, consent, owner-only list, opt-out); pages checked at 375x812 with mocked responses. Not run: opening WhatsApp on a real phone.
- T12 checked with mocked data at 1366x650 (no page scroll, redeem button visible) and 375x812; cashier view stays in one centered column. Not run: camera open in the computer layout.
- Test data deleted afterwards.

## Next step
T10 is published. Owner reviews T12 and pushes `feat/admin-layout` to `main`, then creates one PIN per cashier and renews the owner PIN. Before printing the QR: decide on an own domain, because
GitHub Pages is not meant for running an online business and a domain keeps the printed QR valid
if the hosting changes. Supabase Free has no backups and pauses after a week of inactivity.

## Route notes
Inline: small static site written by the parent, which already holds the brand, menu and router context.

## Pending inputs from owner
- Google review link, stamp goal and reward (defaults: 8 stamps = 1 free coffee), final cashier PIN.
