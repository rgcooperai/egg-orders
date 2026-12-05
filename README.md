# Egg Orders

A small installable web app (PWA) for condo residents to order fresh eggs each week, replacing the group email.

- Residents sign up with an invitation link, then order by the dozen each week until **Saturday at noon**.
- The organizer (admin) sees the total, a pickup list by unit, taps **Eggs are here** when the delivery arrives, and ticks off pickups against the cash jar.
- Residents only ever see their own orders and details; the database enforces this.

Built with React + Vite, [Supabase](https://supabase.com) (accounts and database) and hosted free on Cloudflare Pages.

## How a week works

| When | What happens |
| --- | --- |
| Sunday | A new week opens automatically (the first time anyone opens the app). |
| Sunday to Saturday noon | Residents place or change their order. |
| Saturday noon | Ordering locks. The admin places the order with the supplier. |
| Saturday afternoon | The admin taps **Eggs are here**; residents see their eggs are ready. |

The admin can skip a week (before anyone orders) and change the price, cutoff time and per-household limit under **Settings**.

## Setting it up (one time, about 20 minutes)

### 1. Create the database

1. Sign up at [supabase.com](https://supabase.com) and create a new project (free plan). Pick the Canada (Central) region if offered.
2. In the project, open **SQL Editor**, paste the whole of `supabase/migrations/0001_init.sql`, and click **Run**.
3. Open **Authentication > URL Configuration** and set:
   - **Site URL**: the app's web address (from step 2 below), e.g. `https://eggs.example.com`
   - **Redirect URLs**: add `https://eggs.example.com/reset-password`
4. Open **Project Settings > API** and copy the **Project URL** and the **anon / publishable key**. These are safe to put in the web app; the privacy rules live in the database.

### 2. Put the app online (Cloudflare Pages)

1. Sign up at [Cloudflare](https://dash.cloudflare.com) and go to **Workers & Pages > Create > Pages > Connect to Git**, then pick this repository.
2. Build settings: framework **Vite**, build command `npm run build`, output folder `dist`.
3. Add two environment variables: `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` with the values from step 1.4.
4. Deploy. Every push to `main` redeploys automatically.

(GitHub Pages would also work, but it requires a paid GitHub plan for private repositories.)

### 3. Make the organizer the admin

1. The organizer signs up with the invitation link. To get the first link, run this in the Supabase SQL Editor:
   ```sql
   select code from public.invite_codes;
   ```
   and send her `https://YOUR-APP-ADDRESS/signup?code=THATCODE`.
2. After she signs up, make her the admin:
   ```sql
   update public.profiles set role = 'admin' where email = 'her@email.com';
   ```
3. From then on she copies the invitation link from the **Residents** page in the app.

### 4. Install on a phone

- **iPhone (Safari):** Share button > **Add to Home Screen**.
- **Android (Chrome):** menu > **Install app** (or **Add to Home screen**).

## Developing

```bash
npm install
cp .env.example .env.local     # fill in Supabase URL and key
npm run dev
```

To run everything locally instead, with Docker installed: `npx supabase start`, then use the local API URL and publishable key it prints.

### Tests

The database privacy rules have a test suite that runs on any local Postgres:

```bash
PGHOST=... PGPORT=... PGUSER=postgres npm run test:db
```

It checks, among other things, that residents cannot see each other's orders or details, cannot order after the cutoff, cannot make themselves admin, and that a wrong invitation code is refused.

## Not done yet

- Email notifications (ordering open, Friday reminder, eggs are here). The reminder settings are already in place.
