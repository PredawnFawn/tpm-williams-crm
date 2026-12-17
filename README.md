# TPM Williams CRM

An AI-native CRM for TPM Williams, built on Microsoft 365 and Claude.

- **Pipeline, deals, contacts, companies, tasks, renewals, templates, forecast, reports** with a data-health score.
- **Microsoft 365**: Outlook sign-in (Entra ID), Outlook mail in the CRM inbox, calendar, Outlook contacts import, OneDrive/SharePoint file links on deals, Teams meeting transcripts and a Teams channel digest, Excel import and export.
- **AI assistant** (Claude): answers questions about the pipeline, updates records, drafts emails. Every change it makes can be undone, and emails are only ever drafted; a person presses Send.
- **Admin panel**: connect the whole Microsoft 365 organization once, sync every account, set roles, switch integrations on or off, edit deal stages, audit log.
- **Claude connection (MCP)**: `/api/mcp` lets Claude (desktop, web or Teams) read and update the CRM as the person who owns the token.

Amounts are in UAE dirhams (AED) or Saudi riyals (SAR). Each deal carries its own currency, and totals are shown in the reporting currency chosen in Admin, converted at the fixed dollar peg (1 SAR = 0.9793 AED). The app has a light and a dark theme; the switch is in the side rail.

Stack: Next.js 16 (App Router), React 19, Tailwind 4, Drizzle ORM, Postgres, `@anthropic-ai/sdk`.

## Run it locally

```bash
cp .env.example .env        # then fill in the values, see below
npm install
npm run db:migrate          # creates the tables
npm run seed                # optional: fictional demo data (npm run seed -- --clear removes it)
npm run dev                 # http://localhost:3000
```

You need Node 20+ and a Postgres 14+ database.

Without Microsoft set up you can still sign in with the break-glass account (`SUPERADMIN_EMAIL` / `SUPERADMIN_PASSWORD`) to look around. Remove those two variables in production once a Microsoft admin exists, or keep a long random password.

## Environment variables

| Variable | What it is |
| --- | --- |
| `APP_URL` | Public address of the app, no trailing slash, e.g. `https://crm.tpmwilliams.com` |
| `DATABASE_URL` | Postgres connection string |
| `SESSION_SECRET` | Long random string (`openssl rand -hex 32`) that signs sign-in cookies |
| `CRON_SECRET` | Long random string that protects the scheduled job |
| `MS_CLIENT_ID`, `MS_CLIENT_SECRET`, `MS_TENANT_ID` | From the Entra app registration below |
| `ANTHROPIC_API_KEY` | Claude API key from console.anthropic.com |
| `ANTHROPIC_MODEL` | Optional. Defaults to `claude-sonnet-5-5`; can also be changed in Admin |
| `SUPERADMIN_EMAIL`, `SUPERADMIN_PASSWORD` | Optional break-glass sign-in |

Never commit `.env`.

## Microsoft 365 setup (once, by a Microsoft 365 administrator)

1. Open **entra.microsoft.com → Applications → App registrations → New registration**.
   - Name: `TPM Williams CRM`. Supported account types: *Accounts in this organizational directory only*.
   - Redirect URI (Web): `{APP_URL}/api/auth/callback`
2. Under **Authentication**, add a second Web redirect URI: `{APP_URL}/api/admin/consent/callback`.
3. Under **Certificates & secrets**, create a client secret. Copy its *Value* into `MS_CLIENT_SECRET`.
4. From **Overview**, copy *Application (client) ID* into `MS_CLIENT_ID` and *Directory (tenant) ID* into `MS_TENANT_ID`.
5. Under **API permissions → Add a permission → Microsoft Graph**, add:
   - **Delegated**: `openid`, `profile`, `email`, `offline_access`, `User.Read`, `Mail.ReadWrite`, `Mail.Send`, `Calendars.ReadWrite`, `Contacts.Read`, `Files.ReadWrite`, `OnlineMeetings.Read`, `OnlineMeetingTranscript.Read.All`
   - **Application**: `User.Read.All` (used only to list the organization's accounts)
6. Restart the app, sign in with Microsoft (the first person to sign in becomes the CRM admin), open **Admin** and press **Connect the whole organization**. This grants consent for everyone, so nobody else sees a permissions prompt, and imports every account.

After that, people just open the CRM and press **Sign in with Microsoft**.

### Teams channel digest

In Teams, open the channel → **Workflows** → *Post to a channel when a webhook request is received*. Paste the URL it gives you into **Admin → Integrations → Teams channel webhook**, save, and press **Send a test to Teams**.

## The scheduled job

Call this once an hour from any scheduler (Vercel Cron, GitHub Actions, Azure Logic Apps, plain cron):

```bash
curl -H "Authorization: Bearer $CRON_SECRET" "$APP_URL/api/cron/daily"
```

Each hour it sends task reminders. Once a day, at the autopilot hour set in Admin, it also syncs accounts, flags renewals, runs the AI autopilot and posts the Teams digest; once a week it saves a forecast snapshot and a data-health note. Add `?force=1` to run the daily part immediately.

## Connecting Claude (MCP)

1. In the CRM, open **Admin → Claude connection (MCP)** and create a token. It is shown once.
2. In Claude, add a custom connector with the URL `{APP_URL}/api/mcp` and the header `Authorization: Bearer <token>`.

Claude then sees exactly what that person can see in the CRM. Tools: `search_crm`, `list_deals`, `get_deal`, `create_company`, `update_company`, `create_contact`, `update_contact`, `create_deal`, `update_deal`, `log_activity`, `create_task`, `complete_task`, `draft_email`, `pipeline_summary`.

## Roles

- **Member**: sees and edits their own deals, contacts, tasks and mail.
- **Manager**: sees everyone's records.
- **Admin**: manager, plus the Admin page.

## Deploying

Any host that runs Next.js with a Postgres database works (Vercel + Neon, Azure App Service + Azure Database for PostgreSQL, or a container). Set the environment variables, run `npm run db:migrate` against the production database, then `npm run build && npm start`. Add the production redirect URIs to the Entra app registration and schedule the hourly job.

## Cloudflare Workers (test environment)

The test site runs on Cloudflare Workers through the OpenNext adapter, with Postgres on Neon reached through Hyperdrive. Settings are in `wrangler.jsonc`.

- Build command: `npx opennextjs-cloudflare build`. Deploy command: `npx wrangler deploy`.
- Secrets live on the Worker: `SESSION_SECRET`, `CRON_SECRET`, `SUPERADMIN_PASSWORD`, and later `MS_CLIENT_ID`, `MS_CLIENT_SECRET`, `MS_TENANT_ID`, `ANTHROPIC_API_KEY`.
- The hourly job is a Cron Trigger in `wrangler.jsonc`; no external scheduler is needed.
- After the first deploy, and after any deploy that adds a migration, create or update the tables:

  ```bash
  curl -X POST -H "Authorization: Bearer $CRON_SECRET" "$APP_URL/api/setup?seed=1"
  ```

  `seed=1` loads the fictional demo data, and only into an empty database.
- `npm run cf:preview` runs the Workers build locally against a local Postgres (copy `.env` to `.dev.vars` first).

## A second company on the same code (Al Jindi Advisory)

One codebase serves several companies. `NEXT_PUBLIC_BRAND` (set at build time) picks the company:
`tpm` (default: Microsoft 365, TPM Williams stages) or `aljindi` (Google Workspace sign-in, Gmail and
Google Calendar, client boards, content with AI-made visuals, AI agents). Each company has its own
Worker and its own database. Fixes and new features reach every company on the next deploy.

Al Jindi Advisory test site: `wrangler.aljindi.jsonc` (Worker `al-jindi-advisory-test`).
Workers Builds runs `npx opennextjs-cloudflare build --config wrangler.aljindi.jsonc` with the build
variable `NEXT_PUBLIC_BRAND=aljindi`, then `npx wrangler deploy --config wrangler.aljindi.jsonc`.
The hourly job applies migrations and, on an empty database, adds the starter clients.

Google setup (once): in Google Cloud Console create a project, enable the Gmail API and the Google
Calendar API, set the OAuth consent screen to Internal, and create an OAuth client of type Web
application with the redirect URI `{APP_URL}/api/auth/callback`. Put its id and secret on the Worker
as the secrets `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`. `GOOGLE_WORKSPACE_DOMAIN` limits sign-in
to that domain; `ADMIN_EMAILS` (comma-separated) are always admins.

Clay: Admin, Clay section. Paste a Clay table's webhook URL so the CRM can send companies to Clay,
and add the shown return link to an HTTP API column in Clay so the research comes back.

## Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Start in development |
| `npm run build` / `npm start` | Production build and server |
| `npm run typecheck`, `npm run lint` | Checks |
| `npm run db:generate` | Create a migration after changing `src/db/schema.ts` |
| `npm run db:migrate` | Apply migrations |
| `npm run seed` | Load fictional demo data |

## Not built yet

Passkey sign-in, a bot that lives inside Teams chat, voice input, and the Meetings module (transcript → minutes → approval → Outlook follow-ups).
