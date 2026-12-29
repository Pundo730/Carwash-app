# Putting the carwash app online

This takes about an hour the first time. You only need a computer, your GitHub account and your phone.
Everything is opened in your business's name, so you own the app and its data.

You'll set up four things:

1. **Supabase** stores the data, photos and logins.
2. **GitHub** keeps the code and sends updates to Supabase.
3. **Netlify** puts the app on the internet so phones can open it.
4. **Africa's Talking** sends the text messages.

M-Pesa linking (step 7) can wait until everything else works.

---

## 1. Create the Supabase project

1. Go to supabase.com and sign up (with your GitHub account is easiest).
2. Click **New project**. Name it `carwash`, choose a strong **database password** and write it down,
   and pick the region closest to Kenya that's offered.
3. When the project is ready, open **Project Settings → General** and copy the **Reference ID**
   (a short code like `abcdxyzqwerty`).
4. Open **Project Settings → API** and copy the **Project URL** and the **anon public** key. You'll need them in step 3.
5. Go to your Supabase account menu → **Access Tokens** → **Generate new token**. Copy it.

## 2. Let GitHub set up the database

1. In your GitHub repository for this app, open **Settings → Secrets and variables → Actions → New repository secret**, and add:
   - `SUPABASE_ACCESS_TOKEN`: the token from step 1.5
   - `SUPABASE_DB_PASSWORD`: the database password from step 1.2

   Your project's Reference ID is already written into `.github/workflows/deploy-backend.yml`.
   If you ever move to a new Supabase project, add a repository **variable** (not a secret)
   called `SUPABASE_PROJECT_REF` with the new ID.
2. Open the **Actions** tab, pick **Deploy backend**, and click **Run workflow**.
3. Wait for the green tick. This creates the database, its security rules and the server functions.
   If it shows a red cross, open it and send the error to Claude.

## 3. Put the app online with Netlify

1. Go to netlify.com and sign up with GitHub.
2. Click **Add new site → Import an existing project → GitHub**, and pick this repository.
   The build settings fill in by themselves.
3. Before deploying, open **Environment variables** and add:
   - `VITE_SUPABASE_URL`: the Project URL from step 1.4
   - `VITE_SUPABASE_ANON_KEY`: the anon public key from step 1.4
4. Click **Deploy**. Netlify gives you an address like `something.netlify.app`.
   You can rename it under **Site configuration → Change site name**, or link your own web address later.

## 4. Create your owner login

1. In Supabase, open **Authentication → Users → Add user → Create new user**.
2. For **Email**, type your phone number in this form, starting with 254 and without the first 0:
   `2547XXXXXXXX@staff.carwash.app`. For example, 0712 345 678 becomes `254712345678@staff.carwash.app`.
3. For **Password**, type a 6-digit PIN you'll remember. Tick **Auto confirm user**. Click **Create user**.
4. Open **SQL Editor → New query**, paste this, change the name and phone number, and click **Run**:

   ```sql
   insert into public.staff (id, full_name, phone, role)
   select id, 'Your Full Name', '0712345678', 'owner'
   from auth.users where email = '254712345678@staff.carwash.app';
   ```

5. On your phone, open the Netlify address, and sign in with your phone number and PIN.
6. In Chrome, tap the menu and **Add to Home screen**, so it opens like an app.

## 5. Set up the business in the app

As the owner, in the app:

1. **More → Settings:** your business name, commission rate, your phone for alerts, opening hours.
2. **More → Prices:** add your services and a price for each car type.
3. **Stock:** add your stock items, record what's at the branch now as a delivery, and set how much each service uses.
4. **More → Staff:** add each staff member with their phone number, role and a starting PIN.
   Tell each person their PIN in person.

## 6. Turn on text messages (Africa's Talking)

1. Sign up at africastalking.com and create a team and an app. Top up the account.
2. In the app's **Settings → API Key**, generate a key and copy it. Note the app's **username**.
3. In Supabase, open **Edge Functions → Secrets** and add:
   - `AT_USERNAME`: your Africa's Talking app username (use `sandbox` to test without sending real texts)
   - `AT_API_KEY`: the key from step 6.2
   - `OUTBOX_WEBHOOK_SECRET`: make up a long random password, for example 30 letters and numbers
   - `AT_SENDER_ID`: leave this out until Africa's Talking has approved a sender name for you
4. In Supabase, open **Database → Webhooks → Create a new hook**:
   - Table: `outbox`, Events: **Insert**
   - Type: **Supabase Edge Functions**, Function: `send-sms`, Method: POST
   - Add an HTTP header named `x-webhook-secret` with the same value as `OUTBOX_WEBHOOK_SECRET`
5. Log a test car with your own phone number. You should get a text within a minute.
   Messages that didn't send show in Supabase under **Table Editor → outbox** with the reason.

### Evening summary

In Supabase, open **Database → Extensions**, switch on **pg_cron**, then run this in the **SQL Editor**:

```sql
select cron.schedule('carwash-evening-summary', '0 16 * * *', $$select public.queue_daily_summary()$$);
```

That sends your summary at 7 PM Nairobi time every day (16:00 in the UTC time the server uses).

## 7. Link M-Pesa (when you're ready)

This lets payments to your Paybill or Till appear in the app, so the cashier picks the payment instead of typing a code.

1. Sign up at developer.safaricom.co.ke, create an app with the **M-Pesa Sandbox** products, and copy its
   **Consumer Key** and **Consumer Secret**.
2. In Supabase **Edge Functions → Secrets**, add:
   - `MPESA_CONSUMER_KEY` and `MPESA_CONSUMER_SECRET`
   - `MPESA_SHORTCODE`: your Paybill or Till number (the sandbox test shortcode while testing)
   - `MPESA_ENV`: `sandbox` while testing, `production` once Safaricom approves you
   - `MPESA_CALLBACK_TOKEN`: make up another long random password
3. Ask Claude to help you register the payment address and test it with sandbox payments.
4. To go live, send Safaricom the go-live request from the Daraja portal with your business documents.
   When approved, put the live keys in the secrets, set `MPESA_ENV` to `production`, register again,
   and in the app switch on **Settings → M-Pesa is linked**.

## 8. Turn on the contract reader

1. Sign up at platform.claude.com, add credit, and create an **API key**. Each contract read is charged to this
   account. Set a monthly spend limit there. The model used needs Anthropic's standard 30-day data retention.
2. In Supabase **Edge Functions → Secrets**, add `ANTHROPIC_API_KEY` with that key.
3. In the app, open **More → Contracts** and add a contract. Check the dates it finds against the paper.
4. Check the daily reminder is switched on. In the Supabase **SQL Editor**, run:

   ```sql
   select jobname, schedule, active from cron.job where jobname = 'carwash-contract-notices';
   ```

   You should see one row. If you get an error or no rows, open **Database → Extensions**, switch on **pg_cron**, then run:

   ```sql
   select cron.schedule('carwash-contract-notices', '0 5 * * *', $$select public.queue_contract_notices()$$);
   ```

Reminders go out at 8 AM Nairobi time. Texts need step 6 and your phone number in **More → Settings**;
without them the reminders still show under **Alerts**.

On a paid Supabase plan, you can add the secret `CONTRACT_TIMEOUT_SECONDS` set to `380`, which gives long contracts more time.

---

## Everyday care

- **Backups:** check which backups your Supabase plan includes under **Database → Backups**,
  and ask Claude for a simple export you can keep yourself.
- **A phone is lost:** in **More → Staff**, change that person's PIN or switch off their login.
- **Changes to the app:** ask Claude. Changes go into GitHub, and Netlify and Supabase update by themselves.
