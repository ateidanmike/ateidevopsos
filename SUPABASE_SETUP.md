# Setting up Supabase for Atei Devops OS

This connects the self-hosted OS (GitHub Pages or your own domain) to a Supabase database. You get:
- real logins for each team member
- live sync across devices and people
- file storage for b-roll and video edits
- access rules enforced by the database, so each person can only read and change their own clients' work

About 20 minutes. You need a GitHub account and an email address.

> The claude.ai version of the OS can't talk to outside databases, so it keeps its own storage. Supabase powers the version you host yourself. AI writing on the self-hosted version runs through your own Anthropic API key (Step 9).

---

## Step 1: Create the Supabase project

1. Go to **supabase.com**, click **Start your project** and sign up (GitHub login is easiest).
2. Click **New project**.
   - **Name:** `atei-devops-os`
   - **Database password:** click **Generate a password** and save it somewhere safe. You won't need it day to day.
   - **Region:** the closest one offered, usually *Central EU (Frankfurt)* or *West EU (Ireland)*. Both are fine from Nairobi.
   - **Plan:** Free is enough to start.
3. Click **Create new project** and wait 1–2 minutes while it sets up.

## Step 2: Create the tables and access rules

1. In the left menu, open **SQL Editor** and click **New query**.
2. Open `supabase/schema.sql` from this repo, copy **everything**, and paste it in.
3. Click **Run**. You should see *Success. No rows returned*.

This creates:
- `records`: every client, task, post, script, invoice and so on
- `members`: links each login to a person on your Team page
- the rules for who can see and change what
- live updates
- a `media` storage bucket for uploads

## Step 3: Set up logins

1. Left menu → **Authentication** → **Sign In / Providers** → make sure **Email** is turned on.
2. Pick how new accounts are confirmed:
   - **Simplest:** turn **Confirm email** off. People can sign in straight after creating an account, and nobody gets access until you link them anyway (Step 7).
   - **Stricter:** leave it on. Each person clicks a link in their email before they can sign in.
3. **Authentication** → **URL Configuration** → **Site URL**: put your OS address, for example `https://ateidanmike.github.io/ateidevopsos/`. Confirmation emails will link there.

## Step 4: Connect the OS to Supabase

1. Left menu → **Project Settings** → **API** (in newer dashboards: **Data API** and **API Keys**).
2. Copy the **Project URL** and the **anon / public** key. Never copy the `service_role` key: that one bypasses all your rules and must stay secret.
3. In this GitHub repo, open `config.js` and click the pencil icon to edit it. Paste them in:

   ```js
   window.ATEI_CONFIG = {
     url: 'https://YOUR-PROJECT.supabase.co',
     anonKey: 'eyJhbGciOi...'
   };
   ```
4. Click **Commit changes**.

The anon key is designed to be public. Your access rules decide what anyone can read or write.

## Step 5: Put the OS online (GitHub Pages)

1. In this repo: **Settings** → **Pages**.
2. **Source:** *Deploy from a branch* → **main** → **/ (root)** → **Save**.
3. After a minute your OS is live at `https://ateidanmike.github.io/ateidevopsos/`.

## Step 6: Make yourself super admin

1. Open your OS link. You'll see the **Sign in** screen.
2. Click **Create account** with your email (danmikeatei952@gmail.com) and a password.
3. Back in Supabase → **SQL Editor** → **New query**. Run this (with your email):

   ```sql
   update public.members set is_admin = true where email = 'danmikeatei952@gmail.com';
   ```
4. Reload the OS. You're in as **Super admin** and can see everything.

## Step 7: Move your existing data across (optional)

1. In the **claude.ai** version of the OS, open **Team** → **Your data** → **Export all data**. A `.json` file downloads.
2. In your new Supabase-powered OS, open **Team** → **Your data** → **Import data** and choose that file.

Clients, brains, posts, scripts, invoices and the rest copy over. Uploaded videos and b-roll don't; upload those again.

## Step 8: Add your team

For each person:
1. **Team** → **Add team member**: name, role, and the clients they work on.
2. Click **Copy message** and send it to them (WhatsApp works). It has your OS link.
3. They open the link, click **Create account**, and sign up with their email.
4. Back on **Team** → **Logins**, find their email and choose their name from the drop-down. They're in.

To take access away, set their login back to **Not linked**, or remove them from the team.

## Step 9: Turn on the AI team (scripts, carousels, plans, reports)

The self-hosted OS calls Claude through a small server function in Supabase, using your own Anthropic API key. The key stays on the server, and only signed-in team members can use it. You pay Anthropic for what the team uses.

1. **Get an API key.**
   - **Free option:** go to **aistudio.google.com**, sign in with Google, click **Get API key › Create API key**, and copy it. Save it in step 2 as `GEMINI_API_KEY`. On the free tier there are per-minute and daily limits, and Google may use what you send to improve its products, so avoid pasting anything clients have asked you to keep confidential.
   - **Claude (paid):** go to **console.anthropic.com**, sign up, add credit under **Billing** (a few dollars covers a lot of scripts), then **API Keys › Create Key**. Copy it; it starts with `sk-ant-`.
2. **Add it to Supabase.** Go to **Edge Functions › Secrets** (or **Project Settings › Edge Functions**), click **Add new secret**, enter Name `GEMINI_API_KEY` (free) or `ANTHROPIC_API_KEY` (Claude) and paste the key as the Value, then save.
3. **Create the function.**
   - Go to **Edge Functions › Deploy a new function › Via Editor**.
   - Name it exactly `ai`.
   - Delete the sample code and paste everything from `supabase/functions/ai/index.ts` in this repo.
   - Click **Deploy function**.
4. Reload the OS. The Scriptwriter, Carousel builder, Strategist, month planner, reports and proposals now write.

Never put the Anthropic key in `config.js` or anywhere in the website, only in Supabase Secrets.

## Step 10: Turn on email (Resend)

The OS can email invoices (PDF attached), receipts, payment reminders, monthly reports, proposals, approval links and team invites, straight from the app. It uses Resend. The free plan sends 100 emails a day and 3,000 a month, with one sending domain.

1. Sign up free at **resend.com**.
2. Add your domain. In Resend, open **Domains → Add domain** and enter `agency.danmikeatei.co.ke`. Using the subdomain keeps your main domain's email setup untouched.
3. Prove you own it. Resend shows a few DNS records (MX, TXT for SPF, TXT for DKIM). Add each one in **Vercel → Domains → danmikeatei.co.ke → DNS records**, copying the name, type and value exactly. Leave out the `.danmikeatei.co.ke` part of the name if Vercel adds it for you. Back in Resend, click **Verify**. It usually turns green within minutes, sometimes up to a few hours.
4. Create a key. In Resend, open **API Keys → Create API key**, permission **Sending access**. Copy it (starts with `re_`). Don't paste it anywhere else.
5. Add the secrets. In Supabase, open **Edge Functions → Secrets** and add:
   - `RESEND_API_KEY` = the key from step 4
   - `RESEND_FROM` = `Atei Devops <hello@agency.danmikeatei.co.ke>` (any name before the @ works, the domain must be the verified one)
   - `RESEND_REPLY_TO` = `danmikeatei952@gmail.com` (optional: where clients' replies land)
6. Create the function. **Edge Functions → Deploy a new function → Via editor**, name it exactly `email`, paste everything from `supabase/functions/email/index.ts`, click **Deploy function**. Then open its **Details** and turn **Verify JWT** off (the function checks the login itself, like `ai`).
7. Reload the OS. You'll see **Email** buttons on invoices and receipts, **Email** next to overdue invoices in Chase payments, **Email report**, **Email proposal**, **Email it** on approval links, and **Email invite** when adding a team member. Every email opens a draft you can edit first, and every send is logged.

Add each client's email on their Clients card so the To field fills in by itself.

Never put the Resend key in `config.js` or anywhere in the website, only in Supabase Secrets.

## Step 11: Turn on notifications and the morning digest

The bell at the top of the sidebar shows new tasks assigned to you, client approvals and change requests, tasks a team member finished, and anything overdue. The same updates go out by email (batched every 5 minutes), and at 8am Nairobi time everyone with work due today or late gets a morning digest. You get the whole team's view. Needs Step 10 (Resend) done first.

1. Make up a secret. Any long random phrase, for example 30 random letters and numbers. You'll paste it in two places below. Don't share it.
2. Add it as a secret. In Supabase, **Edge Functions → Secrets → Add**: name `CRON_SECRET`, value your phrase.
3. Create the function. **Edge Functions → Deploy a new function → Via editor**, name it exactly `notify`, paste everything from `supabase/functions/notify/index.ts`, click **Deploy function**, then turn **Verify JWT** off in its Details.
4. Run the SQL. Open `supabase/notifications.sql`, replace `PASTE-YOUR-CRON-SECRET` with your phrase (keep the quotes around it), paste it all into **SQL Editor → New query**, click **Run**. This makes notifications private to each person, alerts you when a client decides on an approval link, and runs `notify` every 5 minutes.
5. Test it. Click the bell, then **Send today's digest now**. Anyone with work due today or late gets an email.

Emails go to the address each person signs in with. Digests skip anyone with nothing due, which saves your 100-a-day Resend allowance.

---

## Who can see what

| | Super admin | Account exec | Social media mgr | Content creator | Video editor | Developer |
|---|:-:|:-:|:-:|:-:|:-:|:-:|
| Their clients' brain, posts, scripts, carousels, b-roll | ✓ all | ✓ | ✓ | ✓ | ✓ | – |
| Proposals | ✓ | ✓ | – | – | – | – |
| Tasks & projects (theirs + their clients') | ✓ all | ✓ | ✓ | ✓ | ✓ | ✓ |
| Invoices, profit, money settings | ✓ | ✗ | ✗ | ✗ | ✗ | ✗ |
| Team list, rate card | edit | view | view | view | view | view |

The database enforces these rules, not just the app. Even someone technical can't read another client's work or your invoices.

## Troubleshooting

- **No notification emails**: check `notify` is deployed with Verify JWT off, the `CRON_SECRET` secret matches the phrase in `notifications.sql` exactly, and Step 10 is done. In Supabase, **Integrations → Cron** shows whether `atei-notify` is running.

- **Email: "Email isn't set up yet"**: add `RESEND_API_KEY` and `RESEND_FROM` in Step 10, then try again.
- **Email: "sending domain isn't verified"**: finish the DNS records in Step 10.3 and click Verify in Resend. `RESEND_FROM` must use that exact domain.
- **Email: "Can't reach the email function"**: the function must be named `email` and Verify JWT must be off.
- **Email: "Today's free email limit is used up"**: the free plan resets at midnight UTC (3am Nairobi).

- **"The ANTHROPIC_API_KEY secret isn't set"** or the AI won't write: check Step 9. The function must be named `ai`, and the secret `ANTHROPIC_API_KEY`.

- **"Could not connect to Supabase"**: check the URL and key in `config.js`. The URL starts with `https://` and ends with `.supabase.co`.
- **Signed in but stuck on "You're signed up"**: link their login under **Team → Logins**, or for yourself, run the Step 6 SQL.
- **Changes don't appear for others**: reload once. Live updates need the `supabase_realtime` step in `schema.sql`, so run the file again if you skipped it.
- **Upload fails**: check that the `media` bucket exists under **Storage**. Run `schema.sql` again if it doesn't.
- **Free plan pauses after a week of no use**: open the project in Supabase and click **Restore**, or upgrade to Pro ($25/month) when the team relies on it daily.
