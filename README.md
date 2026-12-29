# Club Que Tortas Premium!

Loyalty page for Que Tortas Premium! (Aguachica). Reached from the table QR / NFC sticker.

- `index.html` — customer: registration with data consent, stamp card, menu, guest WiFi, Google review, suggestion box.
- `caja.html` — cashier (PIN): scan the customer's QR or type the 6-letter code, add a stamp, redeem the reward.
- `privacidad.html` — data processing policy (Ley 1581 de 2012).
- `supabase/migrations/001_loyalty.sql` — database. Tables are RLS-locked; the browser only calls RPC functions.

## Configure

Edit `js/config.js`: `googleReviewUrl` and `wifi.password`.

Change stamps goal / reward (Supabase → SQL editor):

```sql
update public.app_settings set stamps_goal = 8, reward_text = '1 café gratis';
```

Staff PINs: enter `caja.html` with the owner PIN and use **Administración** to add cashiers,
issue a new PIN (including the owner's) or deactivate someone. PINs are shown once and stored hashed.

If the owner PIN is lost, set a new one from the SQL editor:

```sql
update public.staff_members set pin_hash = extensions.crypt('NEW_PIN', extensions.gen_salt('bf')) where is_owner;
```

Change the maximum stamps per customer per day (Colombia time):

```sql
update public.app_settings set daily_stamp_limit = 2;
```

Customers and suggestions are in the Supabase Table Editor (`customers`, `suggestions`).

## Run locally

```
python -m http.server 5510 --bind 127.0.0.1
```

## Publish

Static site: push to a GitHub repository and enable GitHub Pages (branch `main`, root).
