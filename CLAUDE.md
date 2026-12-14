# CLAUDE.md: Crown Capital Finance Dashboard

Internal finance dashboard for Crown Capital Resources (San Antonio, Texas). Reads QuickBooks Online through the Intuit Accounting API, stores snapshots in Neon Postgres and serves pages from Postgres. Hosted on Vercel (Crown Capital team, Pro).

## Read these first
1. `docs/decisions.md`: kickoff interview answers, the **Pending: ask David** list, and Phase 1 implementation notes. **Where it differs from HANDOFF.md, decisions.md wins.**
2. `docs/handoff/HANDOFF.md`: full spec (architecture, QBO setup, data model, metric definitions, brand, phases). **Section 0's kickoff interview is already done. Do not re-run it.**
3. `docs/handoff/prototype.html`: the visual and functional spec for the original 9 tabs (Tax & Owners, Cash and Lending were removed Dec 14, 2026). Open it in a browser.
4. `README.md`: setup, scripts, layout.

## Hard rules (never break)
- **QuickBooks is read-only.** Only `lib/qbo/client.ts` may call the Accounting API, and it only sends GET requests and single-statement SELECT queries. `lib/qbo/oauth.ts` handles OAuth token endpoints only. `npm run check:readonly` must pass. Never weaken the guard, add a write-capable SDK (node-quickbooks, intuit-oauth), or add a second fetch path to Intuit.
- **Sandbox until production keys are approved.** Preview and Development use sandbox keys and `QBO_ENV=sandbox`.
- **No secrets in git.** Credentials live in Vercel env vars only. Never print, log or commit tokens or keys. `.env*` is gitignored except `.env.example`.
- **Desktop first:** 1440–1920px. Match the prototype and the brand guide (HANDOFF §7). Every data card names its QuickBooks source in the footer.
- **Snapshots, not overwrites.** Synced rows carry `sync_run_id` and `synced_at`.
- Texas-only lender, internal tool. Don't add public pages beyond `/signin` and `/legal/*`.

## Key decisions (summary)
- **Three QuickBooks company files**, one OAuth connection each: `resources` (Crown Capital Resources, LLC), `fund` (Crown Capital Income Fund, LP), `reit` (Crown Capital REIT LLC). Consolidated view later needs intercompany eliminations (`account_map.is_intercompany`).
- Default entity: **Resources LLC** (assumed, pending David).
- **Jeremy** is the QuickBooks admin who approves connections (`ADMIN_EMAILS`).
- Loans are recorded as **sub-accounts or classes per loan**. Roll up via `qbo_account.parent_account_id`, and keep `class_id`.
- **No 2026 budget** in QuickBooks. The budget card uses `manual_input` and shows an empty state until a budget is entered.
- Line of credit limit and minimum cash are entered later in `manual_input` per entity. Until then, placeholders ($4.0M / $750K) are shown, labeled "placeholder".
- Tax treatment per entity is pending David. The REIT probably isn't pass-through.
- Sync runs **once a day** (Vercel Cron). Lendr tie-outs are deferred to Phase 4.
- Domain: **crown-capital-finance-dashboard.vercel.app** (Vercel's production address, matching the other Crown dashboards; the custom `financials.` subdomain was dropped Dec 8, 2026). Production QBO redirect: `https://crown-capital-finance-dashboard.vercel.app/api/qbo/callback`.
- Sign-in: Auth.js v5 + Microsoft Entra ID, single tenant plus `ALLOWED_EMAILS` (pending David's confirmation that this matches the Servicing Dashboard).

## Stack and conventions
- Next.js **16** App Router + TypeScript. The auth gate is `proxy.ts` (Next 16's name for middleware). `params` and `searchParams` are Promises.
- Drizzle + `@neondatabase/serverless` **Pool** (WebSockets), because token refresh needs a real transaction with `SELECT … FOR UPDATE`. Don't switch to neon-http.
- Plain CSS in `app/globals.css`, ported from the prototype. No Tailwind. Fonts are self-hosted via `@fontsource`.
- Tests: Vitest with in-memory PGlite and the real migrations (`tests/helpers.ts`). Mock `fetch` for Intuit.
- Migrations: edit `lib/db/schema.ts`, then `npm run db:generate`, and commit the SQL in `drizzle/`.
- Run `npm run ci` (guard → typecheck → tests → build) before calling anything done.

## Status

### Phase 1: connection and plumbing, VERIFIED (sandbox, Dec 7, 2026)
Built: app shell and 9 placeholder tabs, Entra sign-in and the proxy gate, schema and migration, per-entity connect/callback/disconnect, encrypted tokens, row-locked refresh, force-expire test, chart-of-accounts smoke test, GET-only client, CI guard, GitHub Actions, placeholder legal pages. 34 tests pass and `next build` is clean.

**Verification checklist (all done):**
- [x] `git init`, first commit, and push to the GitHub repo the developer names (ask first). Pushed to `jeremyadrian13/crown-capital-finance-dashboard` (public, by the developer's choice), Dec 7, 2026
- [x] Neon provisioned via Vercel Marketplace; `npm run db:migrate` run. Neon `crown-finance-db` (free plan, `iad1`), connected to all environments; `0000_init` applied and all 11 tables verified, Dec 7, 2026
- [x] Entra ID app registered; sign-in works locally and on a preview deployment. App `Crown Capital Finance Dashboard` (client ID `e339c0dd-c1de-4a14-95d5-5ef1d489b347`), single tenant; tenant sign-in is federated through GoDaddy, which fails inside embedded browsers, so use a regular browser
- [x] Intuit app dev keys in Vercel env; three sandbox companies created. Accounting scope only; sandboxes US 280d / 23ce / ab94 (QBO Plus)
- [x] On `/settings/quickbooks`, for each entity: connect, run "Test: pull chart of accounts", run "Test token refresh", disconnect and reconnect. Passed for all three locally and on the `phase1-preview` deployment: 89 accounts per company, refresh recovered, revoke + reconnect OK, every QBO call a GET (15/15 returned 200)
- [x] Vercel Deployment Protection on for previews. Vercel Authentication covers all deployments except custom domains (verified via the Vercel API), Dec 7, 2026

### Phase 2: sync and mapping, VERIFIED (sandbox, Dec 7, 2026)
Built: report parsers (`lib/qbo/parse.ts`), the sync job (`lib/sync/run.ts`), `/api/cron/sync` + daily cron in `vercel.json`, Run sync now, net income tie-out that fails the run, `/settings/accounts` mapping (parent roll-up, intercompany flag, suggestions), `/settings/inputs`, Books Health warnings. Migration `0001_sync_snapshots` adds `report_total`, `gl_line`, `company_pref` and `report_fact.section`. 82 tests pass and `next build` is clean.

**Verification checklist:**
- [x] Parser flattens P&L / BS / CF by account ID, tested on real sandbox reports (section totals, P&L net income, BS balance and CF net income all tie)
- [x] Sync pulls every HANDOFF §3.6 dataset except `BudgetVsActuals`; `sync_run` logged. Run locally against all three sandboxes: 20 calls each, 60/60 GET → 200, net income ties for 24/24 months
- [x] `/settings/accounts` mapping screen; a flipped sign is caught by the net income check (tested on Resources)
- [x] `/settings/inputs` saves, validates and clears per entity
- [x] Sync on the `phase1-preview` deployment for all three entities: runs #16–18 ok, 20 calls each, 60/60 GET → 200, net income check passed. `CRON_SECRET` set for Production and Preview; the cron route answers 401 without it
- [x] All three sandboxes mapped (suggestions applied: 60 own mappings + 30 inherited each); re-sync passes the net income check for all three, 24/24 months, 0 unmapped (runs #13–15, local)
- [x] Merged to main (`a6cf08d`); production registers the cron (`0 10 * * *`). Triggered once with `vercel crons run /api/cron/sync`: runs #19–21 (trigger `cron`) ok, 60/60 GET → 200, net income check passed. It passes Deployment Protection with the real secret

**Rules for later phases:** read synced data only from the entity's `latestOkRun` (use `loadFin`). `report_fact.account_id` may be a synthetic ID (`__net_income`); GL lines may carry `__not_specified`.

### Phase 3: dashboard tabs, BUILT (sandbox, Dec 7, 2026)
Built: entity selector (cookie, `/api/entity`) with Consolidated, last-synced stamp and stale-data banner, `lib/fin/` (loader, mapped ledger model, view rules), SVG charts ported from the prototype (`lib/charts.ts`, `<Fig>`), and all nine tabs as real pages under `app/(dash)/<slug>/`. Overview has MTD/QTD/YTD/TTM (`?p=`), P&L has $/% (`?u=pct`), headlines are generated from the data. 95 tests pass and `next build` is clean. Notes in decisions.md "Phase 3 implementation notes".

**Verification checklist:**
- [x] All nine tabs render on sandbox data for each entity and Consolidated at 1440 and 1920px (local)
- [x] Model ties to QuickBooks on fixtures: NI every month, total assets, A − L − E = 0
- [ ] Preview deployment check (ask before pushing)
- [x] Production keys (CCR Integration, Production tab) in Vercel Production; all three real companies connected on production, Dec 8, 2026. Chart-of-accounts test: 6/6 GET → 200, 969 accounts. (A first attempt failed with "redirect_uri invalid" because the Development Client ID had been pasted; Development keys are checked against the Development redirect list.)
- [x] First production sync (all three, net income ties every month); mapping is automatic from QuickBooks types, Dec 8, 2026
- [ ] Re-check every tab on real books with David (distribution and loan account names, intercompany list)

### CFO tabs, BUILT (Dec 8, 2026)
Executive, Portfolio, Capital, REO and Decisions (`lib/fin/cfo.ts`; notes in decisions.md "CFO tabs"). Owner Comp (`lib/fin/owner.ts`; owner names from Settings → Inputs). Tests use made-up data only: the repo is public.

## Pending: ask David (see docs/decisions.md for the full table)
Servicing Dashboard sign-in method · tax type per entity · which entity carries the LOC and its limit · minimum-cash policy · default entity · intercompany accounts · privacy and terms wording · official crown SVG.
