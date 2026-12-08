# Crown Capital Finance Dashboard

Internal finance dashboard for Crown Capital Resources. It reads accounting data from QuickBooks Online (three company files) and **never writes to QuickBooks**.

- Spec: [`docs/handoff/HANDOFF.md`](docs/handoff/HANDOFF.md) (from David) and [`docs/handoff/prototype.html`](docs/handoff/prototype.html)
- Decisions and open questions: [`docs/decisions.md`](docs/decisions.md)
- **Status: Phase 3 (all nine dashboard tabs on synced data, sandbox).** Entity selector with Consolidated; production keys pending.

## Stack

Next.js 16 (App Router) + TypeScript · Neon Postgres via Drizzle · Auth.js v5 with Microsoft Entra ID · Vercel (Pro).

## Read-only, enforced three ways

1. **`lib/qbo/client.ts`** is the only code that calls the QuickBooks Accounting API. Every request is a hard-coded `GET` with no body. `query()` only accepts a single `SELECT`.
2. **`lib/qbo/oauth.ts`** handles sign-in tokens only (authorize, token exchange/refresh, revoke) and may not touch the Accounting API.
3. **`npm run check:readonly`** (runs in CI) fails the build if any other file talks to Intuit, if the client gains a write verb, method, body or batch endpoint, or if a write-capable QuickBooks SDK is installed.

Every API call is logged to `qbo_api_call`, and every connect, refresh and disconnect to `connection_event`. Tokens are never logged.

## First-time setup

1. **Neon:** In Vercel → Storage → Marketplace → Neon, create a database and link it to this project. That sets `DATABASE_URL`.
2. **Migrations:** `DATABASE_URL=… npm run db:migrate` (applies everything in `drizzle/`).
3. **Entra ID app registration** (Azure portal → App registrations):
   - Single tenant (Crown Capital only).
   - Redirect URIs (Web): `http://localhost:3000/api/auth/callback/microsoft-entra-id` and `https://crown-capital-finance-dashboard.vercel.app/api/auth/callback/microsoft-entra-id`. Add the Vercel preview domain if you use one.
   - Copy the client ID, a client secret, and the issuer `https://login.microsoftonline.com/<TENANT_ID>/v2.0`.
4. **Intuit app** (developer.intuit.com, shared company login): create *Crown Capital Finance Dashboard*, **Accounting scope only**. Under Development keys, add the redirect URI `http://localhost:3000/api/qbo/callback`.
   - Intuit's sandbox: create **three sandbox companies** (one per entity), because one QuickBooks company can only be connected to one entity.
5. **Environment variables:** Set them in Vercel (Settings → Environment Variables), per environment. See `.env.example` for the full list. For local work, run `vercel env pull .env.local`. Never commit `.env*`.
   - Preview and Development use **sandbox** keys and `QBO_ENV=sandbox`.
   - `ADMIN_EMAILS` should include Jeremy (the QuickBooks admin who approves connections).
6. **Deployment Protection:** turn on Vercel Authentication for preview deployments.
7. **Cron:** set `CRON_SECRET` (any long random string) in Production. Vercel Cron sends it as a bearer token to `/api/cron/sync` daily at 10:00 UTC (`vercel.json`). Crons only run on the production deployment.

## Run locally

```bash
npm ci
vercel env pull .env.local   # or fill .env.local from .env.example
npm run dev                  # http://localhost:3000
```

If the Entra app isn't registered yet, set `DEV_AUTH_BYPASS_EMAIL` in `.env.local` to sign in as yourself (admin) under `next dev`. It is ignored in production builds and on Vercel.

## Phase 1 acceptance (sandbox)

On **Settings → QuickBooks** (`/settings/quickbooks`), signed in as an admin:

1. **Connect QuickBooks** for each entity and approve the matching sandbox company. The card shows the company name, which comes from a GET to `companyinfo`.
2. **Test: pull chart of accounts.** Runs `SELECT * FROM Account MAXRESULTS 1000` and stores the rows in `qbo_account`.
3. **Test token refresh.** Force-expires the access token, then confirms the refresh recovers and the new refresh token is saved.
4. **Disconnect.** Revokes at Intuit and deletes the stored tokens.

## Phase 2: sync and mapping

- **Sync** (`lib/sync/run.ts`): one `sync_run` per entity, about 20 read-only calls each. It pulls the chart of accounts (inactive accounts too), 24 months of monthly P&L, balance sheet and cash flow, AR/AP aging, the general ledger one quarter at a time, vendor spend for last year and this year, open invoices and bills, vendors and preferences. 429 and 5xx responses are retried with backoff. Every stored row carries the run's `sync_run_id`; the last 7 runs per entity are kept.
- **Net income check:** a run fails unless mapped net income equals QuickBooks' net income for every month. Dashboard reads use the latest successful run (`latestOkRun`).
- **Run it:** daily cron, or **Run sync now** on `/settings/quickbooks`.
- **Account mapping** (`/settings/accounts`): every account gets a dashboard line (HANDOFF §5), a sign and an intercompany flag. Sub-accounts inherit their parent's line, so per-loan sub-accounts roll up. "Apply suggestions" pre-fills lines from the account type and name for review. Unmapped accounts with activity show on Books Health.
- **Manual inputs** (`/settings/inputs`): LOC limit and rate, minimum cash, tax treatment and blended rate, and the monthly budget, per entity. Blank values fall back to the labeled placeholders ($4.0M LOC, $750K minimum cash).
- **Parser fixtures:** `tests/fixtures/qbo/` holds real sandbox report JSON. Refresh with `npx tsx --env-file=.env.local scripts/capture-fixtures.ts [entity]` (sandbox only; Intuit user IDs are scrubbed because the repo is public).

## Scripts

| Command | What it does |
|---|---|
| `npm run check:readonly` | QuickBooks read-only guard |
| `npm run typecheck` | TypeScript |
| `npm test` | Unit tests: encryption, SELECT guard, GET-only client, token refresh/force-expire/race/lapse, disconnect, CI guard, report parsers, sync job, cron auth, net income check, mapping, manual inputs |
| `npm run build` | Production build |
| `npm run ci` | All of the above, in order |
| `npm run db:generate` / `db:migrate` | Drizzle migrations |

## Layout

```
app/(dash)/            signed-in pages: 9 tabs (placeholders) + settings/{quickbooks,accounts,inputs}
app/api/qbo/           connect + callback (OAuth); disconnect/tests/sync-now are server actions
app/api/cron/sync      daily sync (CRON_SECRET bearer)
app/signin, app/legal  public pages (legal wording is a placeholder)
lib/qbo/client.ts      THE read-only QuickBooks client
lib/qbo/oauth.ts       Intuit OAuth endpoints only
lib/qbo/tokens.ts      encrypted storage, row-locked refresh, disconnect
lib/qbo/parse.ts       pure report parsers (P&L/BS/CF by account ID, aging, vendors, ledger)
lib/sync/run.ts        the sync job, snapshot pruning, latestOkRun
lib/accounts.ts        dashboard lines, suggestions, parent roll-up, net income check
lib/mapping.ts         mapping screen / Books Health loader
lib/inputs.ts          manual_input keys, parsers, placeholders
lib/db/schema.ts       all tables (HANDOFF §4 + multi-entity changes)
proxy.ts               sign-in gate (Next 16's name for middleware)
scripts/check-qbo-readonly.mjs
```
