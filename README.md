# Egg Orders

A small installable web app (PWA) for condo residents to order fresh eggs each week, replacing the group email.

- Residents sign up with an invitation link, then order by the dozen each week until **Saturday at noon**.
- The organizer (admin) sees the total, a pickup list by unit, taps **Eggs are here** when the delivery arrives, and ticks off pickups against the cash jar.
- Residents only ever see their own orders and details; the database enforces this.

Built with React + Vite, [Supabase](https://supabase.com) (accounts, database and the email job), [Resend](https://resend.com) (email) and hosted free on Cloudflare Pages.

## How a week works

| When | What happens |
| --- | --- |
| Sunday | A new week opens automatically (the first time anyone opens the app). |
| Sunday to Saturday noon | Residents place or change their order. |
| Saturday noon | Ordering locks. The admin places the order with the supplier. |
| Saturday afternoon | The admin taps **Eggs are here**; residents see their eggs are ready. |

### Emails

| When (Toronto time) | Email | Goes to |
| --- | --- | --- |
| Sunday 9:00 AM | Ordering is open, with a link | Every active resident |
| Friday 6:00 PM | Reminder: orders close tomorrow at noon | Residents who haven't ordered and haven't turned reminders off (admin can switch reminders off for everyone) |
| Saturday at the cutoff | Orders closed: total and pickup list | The admin |
| When the admin taps **Eggs are here** | Your eggs are here, with the amount to leave in the jar | Residents who ordered |

Each email goes out once per week. A scheduled job checks every 15 minutes what is due, so an email can arrive up to 15 minutes after the times above (the "eggs are here" email is sent immediately).

The admin can skip a week (before anyone orders) and change the price, cutoff time and per-household limit under **Settings**.

## Setting it up (one time, about an hour)

### 1. Create the database

1. Sign up at [supabase.com](https://supabase.com) and create a new project (free plan). Pick the Canada (Central) region if offered.
2. In the project, open **SQL Editor** and run each file in `supabase/migrations/` in order: paste the whole of `0001_init.sql`, click **Run**, then do the same with `0002_notifications.sql`.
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

### 3. Set up email (Resend)

Emails need a domain name you own (for example `eggs-yourbuilding.ca`, about $15 to $20 a year from any registrar, or one you already have). Sign-up confirmation and password-reset emails also go through this, because Supabase's built-in email only reaches its own team members.

1. Sign up at [resend.com](https://resend.com) (free plan: 3,000 emails a month, 100 a day).
2. **Domains > Add domain**, enter your domain and add the DNS records it shows at your registrar. Wait until it says **Verified**.
3. **API Keys > Create API key** (sending access). Copy it.
4. In Supabase, open **Authentication > Emails > SMTP Settings**, turn on custom SMTP and enter: host `smtp.resend.com`, port `465`, username `resend`, password = the API key, sender email e.g. `eggs@yourdomain.ca`, sender name `Egg Orders`.

### 4. Turn on the weekly emails

1. Install the [Supabase CLI](https://supabase.com/docs/guides/local-development/cli/getting-started) or use `npx supabase`, then from this folder:
   ```bash
   npx supabase login
   npx supabase link --project-ref YOUR-PROJECT-REF
   npx supabase functions deploy notify --no-verify-jwt
   ```
2. In Supabase, open **Edge Functions > Secrets** and add:
   - `RESEND_API_KEY`: the key from step 3
   - `EMAIL_FROM`: `Egg Orders <eggs@yourdomain.ca>`
   - `APP_URL`: the app's address, e.g. `https://eggs.yourdomain.ca`
   - `CRON_SECRET`: any long random string (a password generator is fine)
3. Open `supabase/setup/schedule.sql`, replace `<PROJECT_URL>` and `<CRON_SECRET>`, and run it in the **SQL Editor**.

Until `RESEND_API_KEY` is set, the function only logs the emails it would send (visible under **Edge Functions > notify > Logs**), which is handy for a trial run.

### 5. Make the organizer the admin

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

### 6. Install on a phone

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

It checks, among other things, that residents cannot see each other's orders or details, cannot order after the cutoff, cannot make themselves admin, that a wrong invitation code is refused, and that each email is due at the right time, goes to the right people, and is sent only once.

To try the email function locally: `npx supabase start`, then `npx supabase functions serve notify --env-file .env.functions --no-verify-jwt` with `CRON_SECRET` and `APP_URL` in that file, and call it with `curl -X POST http://127.0.0.1:54321/functions/v1/notify -H "x-cron-secret: ..."`.
