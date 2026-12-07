# Crown Capital Finance Dashboard: Build Handoff

**For:** the developer building the dashboard
**From:** David Little, Crown Capital Resources
**Date:** December 7, 2026
**Status:** Design approved for a first build. Data in the prototype is sample data.

---

## 0. Instructions for Claude Code: start here

> **Claude: before you write, scaffold or install anything, use the `AskUserQuestion` tool to run the kickoff interview below.** Do not guess answers to these questions. Do not skip a round because a "sensible default" exists. The person running you is the developer, not David. Some answers belong to David, so every round offers a **"Need to ask David"** option. Record those as open items, carry on with the build, and list them back at the end.

Run the interview in four rounds of `AskUserQuestion` calls (up to 4 questions each). Ask one round, wait for the answers, then ask the next. Adapt follow-up questions to earlier answers. For example, if the Servicing Dashboard repo exists, read it before Round 2 and only ask about what you couldn't find there.

**Round 1: Project and hosting**
1. Is there an existing Servicing Dashboard repo we should match (stack, auth, styling)? *Yes, I'll give the path / Yes, on GitHub / No, start fresh*
2. Which Vercel account and plan will host this? *Crown Capital team (Pro) / Personal or Hobby / Not set up yet / Need to ask David*
3. Should this be a new repo or a new app inside the Servicing Dashboard repo? *New repo (recommended) / Inside existing repo / Need to ask David*
4. How should team members sign in? *Microsoft 365 / Entra ID SSO (recommended) / Same as Servicing Dashboard / Vercel password protection only / Need to ask David*

**Round 2: QuickBooks access**
1. Does an Intuit Developer account exist on a shared company login? *Yes / No, create one / Need to ask David*
2. Who is the QuickBooks admin who will approve the connection? *David / Bookkeeper or accountant / Other / Need to ask David*
3. How many QuickBooks company files are there? *One company file / Separate files for the management company and fund(s) / Need to ask David*
4. Should development start against the Intuit sandbox? *Yes, sandbox first (recommended) / Go straight to production keys*

**Round 3: Accounting setup (mostly David's answers)**
1. How is the loan book recorded in QuickBooks? *One Notes Receivable balance / Sub-account or class per loan / Need to ask David*
2. Is there a 2026 budget in QuickBooks? *Yes, in QuickBooks / Kept elsewhere, enter manually / No budget yet / Need to ask David*
3. What is the entity's tax type? *LLC / partnership (pass-through) / S-corp / C-corp / Need to ask David*
4. What are the line of credit limit and the minimum-cash policy? *Use the prototype placeholders ($4.0M limit, $750K minimum) for now / I'll enter real values / Need to ask David*

**Round 4: Scope and timing**
1. Which phase should this session build? *Phase 1 only: connection and plumbing / Phases 1–2: through sync and mapping / Everything through Phase 3*
2. How often should the sync run? *Every 6 hours (recommended) / Once a day (Hobby plan limit) / Hourly*
3. Should the Lendr tie-outs (Phase 4) be stubbed now? *No, later (recommended) / Yes, stub the tables and the Books Health rows*
4. What custom domain should the dashboard use? *Subdomain of our company site / Default vercel.app domain for now / Need to ask David*

After the interview:
- Write the answers to `docs/decisions.md` in the repo, with a **"Pending: ask David"** list at the top.
- Summarize the plan in a few lines and confirm it with the developer before starting Phase 1.
- Wherever an answer changes something in this document (for example, multiple QuickBooks files → multi-entity from Phase 1), follow the answer, not the default written here.

---

## 1. What you're building

This is an internal finance dashboard for Crown Capital Resources. It's the sibling of the **Servicing Dashboard**: same look, same chrome, same hosting. It runs on **Vercel** and reads our accounting data from **QuickBooks Online (QBO)** through the Intuit Accounting API. **It only reads. It never writes to QuickBooks.**

What's in this folder:

| File | What it is |
|---|---|
| `HANDOFF.md` | This document: architecture, QuickBooks setup, metric definitions, build plan |
| `prototype/index.html` | Clickable design prototype with 9 tabs of sample data. Open it in a browser. **This is the visual and functional spec.** Every card has a footer that names the QuickBooks report or query behind it. |

The prototype is plain HTML/JS. You don't have to reuse its code; build in the stack below. Do match its layout, tabs, metrics, colors and typography.

### The nine tabs

| # | Tab | Who it's for | What it answers |
|---|---|---|---|
| 1 | **Overview** | Owners | How did we do this month/quarter/year? What needs attention? |
| 2 | **Profit & Loss** | Owners + accountant | Full monthly income statement, $ or % of revenue, YTD vs prior YTD |
| 3 | **Lending Economics** | Owners | Yield on the book vs cost of funds (the spread), fee income, loans funded vs repaid |
| 4 | **Cash & Liquidity** | Owners + ops | Cash by account, November cash bridge, line of credit usage, 13-week forecast |
| 5 | **Balance Sheet** | Accountant + lenders/investors | Condensed balance sheet, leverage and liquidity ratios, funding structure |
| 6 | **Receivables & Payables** | Ops | AR/AP aging, oldest invoices, bills due in the next 14 days |
| 7 | **Expenses** | Owners + accountant | Opex by category vs last year, anomaly check vs 3-month average, top vendors |
| 8 | **Tax & Owners** | Owners + CPA | Estimated tax reserve, quarterly estimates, distributions vs earnings, 1099 readiness |
| 9 | **Books Health** | Accountant/controller | Month-end close checklist, reconciliation status, sync status. Answers whether the numbers can be trusted. |

---

## 2. Architecture

```
┌──────────────────┐   OAuth 2.0 (one-time admin consent)   ┌──────────────────────┐
│  QuickBooks       │◄──────────────────────────────────────│  Vercel (Next.js)     │
│  Online (Intuit)  │   GET only: Reports API + Query API    │                       │
│                   │──────────────────────────────────────►│  /api/qbo/connect     │
└──────────────────┘                                        │  /api/qbo/callback    │
                                                            │  /api/cron/sync  ◄── Vercel Cron (every 6h)
                                                            │        │              │
                                                            │        ▼              │
                                                            │  Postgres (Neon)      │  ← tokens (encrypted),
                                                            │        │              │    report snapshots,
                                                            │        ▼              │    sync log
                                                            │  Dashboard pages      │  ← read from Postgres only
                                                            └──────────────────────┘
                                                                     ▲
                                               Team members sign in (Microsoft 365 / Entra ID)
```

**Key decision: sync, then serve.** The dashboard never calls QuickBooks when someone loads a page. A scheduled job pulls reports into Postgres, and pages read from there. That keeps pages fast, keeps us well inside Intuit's rate limits, gives us history and an audit trail, and means a QuickBooks outage doesn't break the dashboard (it shows "last synced at…" instead).

### Recommended stack

Match the Servicing Dashboard repo if it already sets a convention. Otherwise:

- **Next.js (App Router) + TypeScript** on Vercel
- **Postgres via Neon** (Vercel Marketplace → Storage → Neon). Vercel's old built-in KV/Postgres products were moved to Marketplace partners, so create it from the Marketplace.
- **Drizzle or Prisma** for the schema
- **Recharts or Visx** for charts (the prototype's charts are hand-drawn SVG; either library can match them)
- **Auth:** Auth.js (NextAuth) with the Microsoft Entra ID provider (we're on Microsoft 365), restricted to our tenant plus an email allow-list. Turn on Vercel Deployment Protection for preview deployments too.
- **Fonts:** Cormorant Garamond, Inter and Lora via `next/font/google`

---

## 3. QuickBooks API setup, step by step

> **Read this first: there is no "read-only" scope in QuickBooks.** Intuit's accounting scope (`com.intuit.quickbooks.accounting`) grants read and write. **We enforce read-only ourselves**, in code and in process (section 3.7). Treat this as a hard requirement.

### 3.1 Create the Intuit Developer account and app

1. Go to **developer.intuit.com** and sign in. Use a company-controlled login (e.g. a shared `dev@` / `it@` mailbox), **not** a personal one, so the app isn't tied to one person.
2. **Dashboard → Create an app → QuickBooks Online and Payments.**
3. App name: `Crown Capital Finance Dashboard`.
4. Scope: select **Accounting** only (`com.intuit.quickbooks.accounting`). Do **not** select Payments or Payroll.
5. Intuit creates a **sandbox company** for you automatically. Do all development against it first.

### 3.2 Development keys and redirect URIs

1. In the app, open **Keys & credentials → Development**.
2. Copy the **Client ID** and **Client Secret**. They go in env vars, never in git.
3. Add redirect URIs:
   - `http://localhost:3000/api/qbo/callback` (dev keys allow localhost)
   - `https://<your-preview-domain>.vercel.app/api/qbo/callback` (optional)
4. Use the sandbox base URL: `https://sandbox-quickbooks.api.intuit.com`

### 3.3 Production keys

Production keys unlock our real company file. Intuit requires:

1. **Keys & credentials → Production → complete the requirements checklist.** Expect:
   - App/company profile info
   - **Privacy policy URL** and **EULA / terms URL**. Simple pages on the dashboard domain are fine for an internal app (e.g. `/legal/privacy`, `/legal/terms`). Ask David for the wording.
   - **Host domain** and launch URL
   - A short **compliance / security questionnaire** (how tokens are stored, who has access, etc.). Section 3.7 answers most of it.
2. Add the production redirect URI. **It must be HTTPS**, e.g. `https://finance.crowncapitalresources.com/api/qbo/callback`.
3. Production base URL: `https://quickbooks.api.intuit.com`

> **API usage tiers:** Intuit meters "CorePlus" (read/query) API calls under its App Partner Program. The free Builder tier currently includes a monthly allowance far above what we'll use (a few thousand calls a month at our sync frequency). Check the current limits in the developer portal when you set up production keys.

### 3.4 OAuth 2.0 connection flow (one-time, done by a QuickBooks admin)

| Item | Value |
|---|---|
| Authorization URL | `https://appcenter.intuit.com/connect/oauth2` |
| Token URL | `https://oauth.platform.intuit.com/oauth2/v1/tokens/bearer` |
| Revoke URL | `https://developer.api.intuit.com/v2/oauth2/tokens/revoke` |
| Scope | `com.intuit.quickbooks.accounting` |
| Access token lifetime | 1 hour |
| Refresh token lifetime | ~100 days, rolling. **Every refresh can return a new refresh token: always save the latest one.** |

Flow:

1. An admin (David) visits `/settings/quickbooks` → clicks **Connect QuickBooks** → goes to `/api/qbo/connect`.
2. `/api/qbo/connect` builds the auth URL with a random `state` stored in an HttpOnly cookie and redirects to Intuit.
3. David signs in to Intuit and approves access to **Crown Capital Resources**.
4. Intuit redirects to `/api/qbo/callback?code=…&state=…&realmId=…`.
5. The callback checks `state`, exchanges `code` for tokens, and **stores `realmId` + encrypted tokens** in Postgres.
6. The cron job uses the refresh token from then on. No one has to sign in again unless the connection lapses (no successful refresh for ~100 days) or is revoked.

You can use Intuit's official Node library **`intuit-oauth`** or plain `fetch`. A minimal `fetch` version:

```ts
// app/api/qbo/connect/route.ts
import { NextResponse } from "next/server";
import crypto from "crypto";

export async function GET() {
  const state = crypto.randomBytes(16).toString("hex");
  const url = new URL("https://appcenter.intuit.com/connect/oauth2");
  url.search = new URLSearchParams({
    client_id: process.env.QBO_CLIENT_ID!,
    response_type: "code",
    scope: "com.intuit.quickbooks.accounting",
    redirect_uri: process.env.QBO_REDIRECT_URI!,
    state,
  }).toString();
  const res = NextResponse.redirect(url);
  res.cookies.set("qbo_state", state, { httpOnly: true, secure: true, sameSite: "lax", maxAge: 600 });
  return res;
}
```

```ts
// app/api/qbo/callback/route.ts
import { NextRequest, NextResponse } from "next/server";
import { saveConnection } from "@/lib/qbo/tokens"; // encrypts + upserts

export async function GET(req: NextRequest) {
  const p = req.nextUrl.searchParams;
  if (p.get("state") !== req.cookies.get("qbo_state")?.value)
    return new NextResponse("Bad state", { status: 400 });

  const basic = Buffer.from(`${process.env.QBO_CLIENT_ID}:${process.env.QBO_CLIENT_SECRET}`).toString("base64");
  const r = await fetch("https://oauth.platform.intuit.com/oauth2/v1/tokens/bearer", {
    method: "POST",
    headers: { Authorization: `Basic ${basic}`, "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: new URLSearchParams({ grant_type: "authorization_code", code: p.get("code")!, redirect_uri: process.env.QBO_REDIRECT_URI! }),
  });
  if (!r.ok) return new NextResponse("Token exchange failed", { status: 502 });
  const t = await r.json(); // access_token, refresh_token, expires_in, x_refresh_token_expires_in
  await saveConnection({ realmId: p.get("realmId")!, ...t });
  return NextResponse.redirect(new URL("/settings/quickbooks?connected=1", req.url));
}
```

Protect both routes so only signed-in admins can start a connection.

### 3.5 The read-only API client

Every QuickBooks call goes through one module, and that module **only exposes GET**.

```ts
// lib/qbo/client.ts
const BASE = process.env.QBO_ENV === "production"
  ? "https://quickbooks.api.intuit.com"
  : "https://sandbox-quickbooks.api.intuit.com";
const MINOR = "75"; // Intuit retired minor versions below 75 in 2025

export async function qboGet(realmId: string, path: string, params: Record<string, string> = {}) {
  const token = await getValidAccessToken(realmId); // refreshes if <5 min left, persists new refresh token
  const url = new URL(`${BASE}/v3/company/${realmId}/${path}`);
  url.search = new URLSearchParams({ ...params, minorversion: MINOR }).toString();
  const r = await fetch(url, { method: "GET", headers: { Authorization: `Bearer ${token}`, Accept: "application/json" } });
  if (r.status === 429) throw new RetryableError("rate limited");
  if (!r.ok) throw new Error(`QBO ${r.status} ${path}: ${await r.text()}`);
  return r.json();
}

export const report = (realmId: string, name: string, params: Record<string, string>) =>
  qboGet(realmId, `reports/${name}`, params);

export const query = (realmId: string, sql: string) =>
  qboGet(realmId, "query", { query: sql }); // SELECT only (see guard below)
```

Add a guard so `query()` throws unless the statement starts with `SELECT`. No other module may import `fetch` against `*.intuit.com`. A lint rule or a CI `grep` check enforces that.

**Token refresh** (`getValidAccessToken`): POST `grant_type=refresh_token` to the token URL with Basic auth. Save the returned `access_token`, the **new** `refresh_token`, and both expiry times. Take a row lock (`SELECT … FOR UPDATE`) during refresh so two cron runs can't race and lose a refresh token.

### 3.6 What to pull (sync job)

Run `/api/cron/sync` from **Vercel Cron**. Every 6 hours is plenty; the books don't change faster than that. (Vercel's Hobby plan only runs crons once a day; Pro allows more often. We're on Pro if the Servicing Dashboard is.) Protect the route with `CRON_SECRET` (Vercel sends it as a bearer token).

| Dataset | Endpoint | Params | Feeds tabs |
|---|---|---|---|
| Monthly P&L, 24 months | `reports/ProfitAndLoss` | `start_date`, `end_date`, `summarize_column_by=Month`, `accounting_method=Accrual` | Overview, P&L, Lending, Expenses, Tax |
| Monthly balance sheet, 24 months | `reports/BalanceSheet` | same, `summarize_column_by=Month` | Cash, Balance Sheet, Lending |
| Cash flow, monthly | `reports/CashFlow` | `summarize_column_by=Month` | Cash |
| AR aging | `reports/AgedReceivables` | `report_date` | Receivables & Payables |
| AP aging | `reports/AgedPayables` | `report_date` | Receivables & Payables |
| Notes Receivable / Notes Payable activity | `reports/GeneralLedger` or `reports/TransactionList` | `account=<id>`, date range | Lending (funded vs repaid), Cash bridge |
| Vendor spend | `reports/VendorExpenses` | `start_date`, `end_date` | Expenses, Tax (1099) |
| Budget vs actual | `reports/BudgetVsActuals` *(if a budget exists in QBO)* or the `Budget` entity | fiscal year | Overview |
| Chart of accounts | `query` `SELECT * FROM Account MAXRESULTS 1000` | | Account mapping, Books Health |
| Open invoices | `query` `SELECT * FROM Invoice WHERE Balance > '0'` | | Receivables |
| Open bills | `query` `SELECT * FROM Bill WHERE Balance > '0'` | | Payables, 13-week forecast |
| Vendors | `query` `SELECT * FROM Vendor` (`Vendor1099` flag) | | Tax (1099) |
| Company prefs | `preferences` (closing date, fiscal year start) | | Books Health |
| Change feed *(optional)* | `cdc?entities=…&changedSince=…` | | Incremental sync later |

**Practical notes:**

- **Report JSON is nested**: `Rows.Row[]` holds `Header`, `Rows`, `Summary` and `ColData`. Write one recursive parser that flattens a report into `{account_id, account_name, period, amount}` rows. Use the **account ID** carried in `ColData[0].id`, not the name. Names change.
- **Rate limits:** ~500 requests/minute per company and ~10 concurrent. Our sync makes about 15 calls, so this won't come up, but back off on `429`.
- **Big reports:** reports have a size cap. Request 24 months by month for summary reports; for `GeneralLedger`, page by quarter.
- **Accrual vs cash:** default to **Accrual** and pass it explicitly. Add a toggle later if David wants cash basis.
- **Sandbox first.** The sandbox company won't look like a lender, so build the parser and the account map against it, then switch to production keys.

### 3.7 Read-only and security controls (also your answers for Intuit's questionnaire)

1. **GET-only client**: one module, no POST/PUT/DELETE paths, guarded `SELECT`-only queries, plus a CI check that no other file calls Intuit hosts.
2. **Tokens encrypted at rest** (AES-256-GCM with `TOKEN_ENCRYPTION_KEY` from env). Never log tokens.
3. **Secrets only in Vercel env vars**, scoped per environment. Preview deployments use **sandbox** keys only.
4. **Dashboard behind SSO** (Entra ID, our tenant) with an allow-list. No public routes except `/legal/*` and the OAuth callback.
5. **Disconnect button** on `/settings/quickbooks` that calls Intuit's revoke endpoint and deletes the stored tokens.
6. **Audit**: the `sync_runs` table records every call (endpoint, status, row count, duration). Intuit also lists connected apps inside QuickBooks (**Settings → Apps**), so David can revoke access there at any time.
7. **Who connects:** the OAuth consent is done by a QuickBooks **admin** user. Access then belongs to the app, not to that person, so keep the developer account on a shared company login.

### 3.8 Environment variables

```bash
QBO_CLIENT_ID=
QBO_CLIENT_SECRET=
QBO_REDIRECT_URI=https://finance.crowncapitalresources.com/api/qbo/callback
QBO_ENV=production            # or sandbox
TOKEN_ENCRYPTION_KEY=         # 32 random bytes, base64
DATABASE_URL=                 # from the Neon integration
CRON_SECRET=
AUTH_SECRET=
AUTH_MICROSOFT_ENTRA_ID_ID=
AUTH_MICROSOFT_ENTRA_ID_SECRET=
AUTH_MICROSOFT_ENTRA_ID_ISSUER=
ALLOWED_EMAILS=               # comma-separated
```

---

## 4. Data model

```sql
qbo_connection (realm_id PK, company_name, access_token_enc, refresh_token_enc,
                access_expires_at, refresh_expires_at, connected_by, connected_at, status)

qbo_account    (realm_id, account_id, name, fully_qualified_name, account_type,
                account_subtype, active, current_balance, synced_at,
                PRIMARY KEY (realm_id, account_id))

account_map    (realm_id, account_id, dashboard_group, dashboard_line, sign, sort)  -- see §5

report_fact    (realm_id, report, basis, period_start, period_end, account_id,
                amount, synced_at)                     -- flattened P&L / BS / CF
aging_bucket   (realm_id, kind /*AR|AP*/, as_of, party_id, party_name, bucket, amount)
open_item      (realm_id, kind /*Invoice|Bill*/, txn_id, doc_number, party, due_date, balance, memo)
vendor_spend   (realm_id, vendor_id, vendor_name, is_1099, period, amount, txn_count)
sync_run       (id, started_at, finished_at, status, calls, rows, error)
manual_input   (key, value, updated_by, updated_at)   -- LOC limit, min-cash policy, tax rate, budget if not in QBO
```

Store snapshots, don't overwrite them: keep each sync's `synced_at`, so if a past month changes after close we can see when and by how much. (That's a useful Books Health check later.)

---

## 5. Account mapping: the most important accounting piece

Our QuickBooks chart of accounts won't line up one-to-one with the dashboard's lines. **Build an admin screen (`/settings/accounts`)** that lists every QBO account and lets David or our bookkeeper assign each one to a dashboard line. Store the result in `account_map`. Unmapped accounts with activity show up as a warning on Books Health.

Starting map (confirm the account names against our actual chart):

| Dashboard group | Dashboard line | Typical QBO account(s) |
|---|---|---|
| Revenue | Interest income — loans | Interest Income, Loan Interest |
| Revenue | Origination points | Points / Origination Fee Income |
| Revenue | Extension fees | Extension Fee Income |
| Revenue | Late & default fees | Late Fees, Default Interest |
| Revenue | Processing & doc fees | Doc Prep, Processing, Underwriting Fees |
| Cost of revenue | Investor note interest | Interest Expense – Investors / Note Holders |
| Cost of revenue | Line of credit interest | Interest Expense – LOC |
| Cost of revenue | Broker commissions | Broker Fees / Referral Fees |
| Operating expense | Payroll & benefits, Legal & professional, Software & data, Marketing, Rent & office, Insurance, Servicing & inspections, Travel & meals, Bank & wire fees, Other | matching expense accounts |
| Other income | Interest on deposits | Interest Earned (bank) |
| Assets | Cash & equivalents | all Bank-type accounts |
| Assets | Notes receivable — loans | Notes Receivable / Loans Receivable (and sub-accounts per loan if used) |
| Assets | Accrued interest receivable | Interest Receivable |
| Liabilities | Investor notes payable | Notes Payable – Investors |
| Liabilities | Line of credit | LOC / Line of Credit |
| Liabilities | Accrued interest payable | Accrued Interest Payable |
| Equity | Members' equity | Member capital, draws/distributions, retained earnings, net income |

**Open accounting questions for David (answer before production):**

1. **One QuickBooks company or several?** If the fund(s) and the management company have separate QBO files, each one is its own `realmId`, and you connect each separately. The top bar's "Entity" pill becomes a real selector (each entity + Consolidated). Consolidation must **eliminate intercompany** balances (e.g. management fees, intercompany loans), which needs a mapping flag for intercompany accounts.
2. Is the loan book recorded per loan (sub-accounts or classes) or as one Notes Receivable balance?
3. Is there a budget in QuickBooks? If not, we'll enter it in `manual_input`.
4. Entity tax type: confirm pass-through (LLC/partnership) so the Tax tab's "members pay estimates" framing is right, and which blended rate to use.
5. Line of credit limit, rate, and the minimum-cash policy ($750K is a placeholder in the prototype).

---

## 6. Metric definitions

All figures are accrual basis and come from mapped accounts unless noted. "Avg" balances are (opening + closing) ÷ 2 per month.

| Metric | Formula |
|---|---|
| Revenue | Sum of Revenue group |
| Net lending income (gross profit) | Revenue − Cost of revenue |
| Net operating income | Net lending income − Operating expense |
| Net income | Net operating income + Other income − Other expense (should match the QBO P&L bottom line; **assert this in the sync**) |
| Net margin | Net income ÷ Revenue |
| Yield on loan book | (Loan interest income × 12 / months) ÷ avg Notes Receivable |
| Cost of funds | ((Investor interest + LOC interest) × 12 / months) ÷ avg (Investor notes + LOC) |
| Net interest spread | Yield − Cost of funds |
| Fee income share | (Revenue − Loan interest income) ÷ Revenue |
| Revenue per $1M of book | Annualized revenue ÷ avg Notes Receivable × 1,000,000 |
| Loans funded / repaid | Debits / credits to Notes Receivable in the period (GeneralLedger) |
| Operating runway (months) | Cash ÷ avg monthly operating expense, last 3 months |
| Debt to equity | (Investor notes + LOC) ÷ Equity |
| Equity to assets | Equity ÷ Total assets |
| Liquidity ratio | Cash ÷ (Accrued interest payable + Accounts payable) |
| Investor-funded share | Investor notes payable ÷ Notes receivable |
| LOC utilization | LOC balance ÷ LOC limit (`manual_input`) |
| Opex ratio | Operating expense ÷ Revenue |
| Expense anomaly flag | This month > 125% of trailing 3-month average **and** > $1,000 over it |
| AR past 60 | AgedReceivables 61–90 + 90+ buckets |
| Estimated tax | YTD net income × blended rate (`manual_input`); label as an estimate |
| Retained in business | YTD net income − YTD distributions |
| Period comparisons | MTD/QTD/YTD/TTM vs the same period last year; cash and balances vs prior month end |

**Built-in integrity checks (Books Health tab):**

- Balance sheet balances (Assets − Liabilities − Equity = 0)
- Mapped P&L net income = QBO-reported net income
- Bank accounts reconciled through the last month end (from `Account` last reconciled data, or entered manually if the API doesn't expose it in our setup)
- Balances in *Uncategorized Income/Expense*, *Ask My Accountant*, *Undeposited Funds*, *Suspense*
- Closing date set (from `preferences`)
- Unmapped accounts with activity
- **Phase 2:** Notes Receivable ties to Lendr principal outstanding; Investor Notes ties to the Lendr investor ledger

---

## 7. Design system (Crown Capital Brand Guide, Nov 17, 2026)

| Token | Hex | Use |
|---|---|---|
| Crown Gold | `#C89D69` | Accent, active tab, secondary chart series, highlights |
| Onyx | `#111111` | Top bar, primary text, primary chart series |
| Ivory | `#F4ECDD` | Page background |
| Forest | `#1F3A2E` | Positive values, net income series |
| Champagne | `#E6D5B8` | Cost series, soft fills |
| Stone | `#B5AC9C` | Muted text, tertiary series |
| Slate | `#4A5568` | Labels, secondary text |
| Cream | `#FAF6EF` | Subtotal rows, subtle panels |
| Negative/alert | `#9C3B2E` | Not in the brand guide; carried over from the Servicing Dashboard for warnings only |

- **Type:** Cormorant Garamond for page titles and big numbers; Inter for UI, labels and tables; Lora Italic for captions and callouts. Fall back to Montserrat if a font is unavailable (per the brand guide).
- **Logo:** use the crown icon in the top bar (secondary mark, internal use), never stretched, outlined or recolored. Pull the official SVG from the brand assets rather than the prototype's simplified drawing.
- **Chrome:** onyx top bar with wordmark + entity / basis / last-synced pills; tab nav underneath; ivory page; white cards with hairline borders and 4px radius; uppercase tracked card titles, as in the Servicing Dashboard.
- **Every card shows its QuickBooks source** in the footer, as in the prototype. Keep that; it's how the accountant trusts the number.
- Numbers right-aligned with tabular figures; negatives in parentheses in tables.

---

## 8. Build plan and acceptance criteria

**Phase 1 — Connection & plumbing (sandbox)**
- [ ] Next.js app on Vercel, SSO working, Neon Postgres provisioned
- [ ] Intuit app created on a shared company login; dev keys in env
- [ ] Connect / callback / disconnect working against the sandbox; tokens encrypted; refresh verified (force-expire and confirm recovery)
- [ ] GET-only client + CI guard

**Phase 2 — Sync & mapping**
- [ ] Cron sync pulls every dataset in §3.6 into Postgres; `sync_run` logged
- [ ] Report parser flattens P&L / BS / CF by account ID
- [ ] `/settings/accounts` mapping screen
- [ ] Assertion: mapped net income = QBO net income for every month

**Phase 3 — Dashboard tabs (production data)**
- [ ] Production keys approved; David connects the real company
- [ ] All nine tabs match the prototype layout and metrics
- [ ] Overview period switcher (MTD / QTD / YTD / TTM) and P&L $ / % toggle work
- [ ] Headlines are generated from the data (e.g. "November net income of $X, up Y% on October"), not hard-coded
- [ ] "Last synced" timestamp visible; stale-data banner if the last sync is over 24h old or failed
- [ ] **Desktop-first:** primary use is a desktop monitor in a browser. Design and test at 1440–1920px wide first (6 KPI cards across, charts side by side, the full 12-month P&L visible without scrolling at 1920px). Laptop (1280px) must work well; iPad and phone only need to be readable.

**Phase 4 — Nice to have / later**
- [ ] Lendr join (loan-level yield, NR tie-out, investor ledger tie-out)
- [ ] Multi-entity selector + consolidation with intercompany eliminations
- [ ] Monthly PDF "board pack" export of Overview + P&L + Balance Sheet
- [ ] Email digest after month-end close
- [ ] Change Data Capture (CDC) for incremental syncs

**Definition of done:** David and our bookkeeper tie the dashboard's November P&L and Balance Sheet to QuickBooks' own reports to the dollar, and every Books Health check reflects reality.

---

## 9. Handy links

- Intuit Developer portal: https://developer.intuit.com
- QuickBooks Online Accounting API reference (Reports, Query, entities): https://developer.intuit.com/app/developer/qbo/docs/api/accounting/all-entities/account
- OAuth 2.0 guide: https://developer.intuit.com/app/developer/qbo/docs/develop/authentication-and-authorization/oauth-2.0
- `intuit-oauth` Node library: https://github.com/intuit/oauth-jsclient
- Vercel Cron Jobs: https://vercel.com/docs/cron-jobs
- Vercel Marketplace storage (Neon): https://vercel.com/marketplace

Questions on the accounting definitions → David. Questions on the visual spec → open `prototype/index.html`; every card's footer says where its number comes from.
