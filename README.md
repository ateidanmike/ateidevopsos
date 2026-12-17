# Atei Devops OS

The in-house operating system of [Atei Devops](https://ateidevops.co.ke), a digital agency in Nairobi. *We did it before.*

It combines an AI content team, which works per client, with the tools for running the agency.

**Content team**
- **Brain:** everything about each client: brand, audience, offers, story bank, voice, pillars, visual style. Paste notes and Claude files them.
- **Strategist:** paste numbers from Instagram or TikTok Insights to see what to double down on, what brought followers and what not to make again, plus trends found by web search and a chat box.
- **Scriptwriter:** turns a weekly dump into scripts in the client's voice, with five hooks each.
- **Carousel builder:** turns an idea or script into slides in dark, light or brand styles, downloaded as PNGs.
- **Editor:** upload cuts, leave notes at a timestamp, send them back as one task, approve.
- **B-roll:** upload clips and Claude sorts them into folders with tags.
- **Calendar:** a month view with funnel stages (TOFU, MOFU, BOFU), drag to move, and "Plan my month".

**Agency**
- **Leads:** pipeline from first message to won, with source and follow-up dates, win rate, WhatsApp in one click. Marking a lead won creates the client and a 10-step onboarding checklist.
- **Retainers:** each client's monthly package; one click creates the month's tasks for the right people with due dates.
- **Client health:** a score per client from overdue tasks, late payment, empty calendar, thin brain and missing results.
- **Payment chasing:** overdue invoices with WhatsApp reminders that include your M-Pesa details; receipts and invoice PDFs with KRA PIN and eTIMS number.
- **Client approval links** (live site): clients approve scripts, carousels and video cuts from a link, with no login.
- **Email** (live site, via Resend): send invoices and receipts with the PDF attached, payment reminders, monthly reports, proposals, approval links and team invites from inside the OS. Free: 100 emails a day. Setup: Step 10 of `SUPABASE_SETUP.md`.
- **Notifications** (bell + email): new assignments, client approvals and change requests, finished tasks, overdue work, and an 8am morning digest. Setup: Step 11.
- **SOPs:** the agency's steps and checklists, with AI drafting.
- Clients, projects board, tasks, rate card
- **Proposals:** services from the rate card and Claude-written copy; accepting one creates a project and a draft invoice
- **Invoices:** in KSh with optional 16% VAT
- **Profit per client:** hours, freelancers, ad spend and tools against revenue, with a timer
- **Client reports:** monthly branded report from logged results, downloaded as a PDF

**Team**
- **Roles:** Super admin (the owner) sees everything. Account executive, Social media manager, Content creator, Video editor and Developer each see only their own pages and the clients they're assigned.
- **Team page (admin only):** add people, assign clients and tasks, see open, overdue and done tasks, hours and recent activity for everyone.
- **My work:** each person's tasks, edits, clients, posts going out and a time tracker.
- **Logins:** each person joins with an invite code from the admin, after the page is shared with them on claude.ai with edit-data access. Invoices, profit and settings can be read only by the owner; the database enforces this. Which clients a person sees is controlled by the app, not the database.

## Files

| Path | What it is |
| --- | --- |
| `index.html` | The full workspace. One self-contained HTML file. |
| `demo/index.html` | Public demo with sample clients and numbers (made up). |
| `config.js` | Your Supabase URL and anon key for the self-hosted version. |
| `supabase/schema.sql` | Database tables, access rules, live updates and file storage. |
| `approve.html` | The page clients open from an approval link. |
| `supabase/approvals.sql` | Database setup for approval links (also included in `schema.sql`). |
| `SUPABASE_SETUP.md` | Step-by-step Supabase setup guide. |

## Running it

**On claude.ai (full features).** The app is built as a Claude artifact. There it uses:
- `db`: shared data that syncs across devices
- `sample`: Claude writes scripts, carousels, plans, reports and proposals
- `assets`: video and b-roll uploads
- `downloads`: PNG and PDF downloads

**With Supabase (recommended for the team).** Follow [SUPABASE_SETUP.md](SUPABASE_SETUP.md): real logins, live sync, file uploads and access rules enforced by the database.

**Anywhere else without Supabase (GitHub Pages, a local file, any web host).** Open `index.html` in a browser. Without claude.ai the app runs in browser-only mode:
- Data is saved in that browser's local storage.
- Clients, projects, tasks, calendar, invoices, proposals, profit and reports all work.
- Features that need Claude or uploads show a note saying they're unavailable.

To publish on GitHub Pages: open **Settings › Pages**, choose **Deploy from a branch**, then **main** and **/ (root)**. The workspace is then at `https://ateidanmike.github.io/ateidevopsos/` and the demo at `/demo/`.

## Next steps (backend)

- M-Pesa (Daraja) STK push for invoices
- Instagram and TikTok results sync, and auto-posting (Meta and TikTok APIs)
- WhatsApp alerts for approvals and overdue invoices
