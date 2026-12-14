# Crown Capital Finance Dashboard: Kickoff Decisions

**Interview date:** December 7, 2026
**Source spec:** HANDOFF.md (David Little, Dec 7, 2026) + prototype/index.html
**Where an answer here differs from HANDOFF.md, this file wins.**

---

## Pending: ask David

| # | Question | What we're doing until answered |
|---|---|---|
| 1 | **How does the Servicing Dashboard sign people in?** (Dev chose "same as Servicing Dashboard" but there's no repo to check.) | Build Auth.js + Microsoft Entra ID, restricted to the Crown Capital tenant plus an email allow-list (the HANDOFF default). Swap if David says otherwise. |
| 2 | **How is each entity taxed?** Resources LLC, Income Fund LP and REIT LLC. The REIT likely files as a REIT (corporate return), not pass-through. | Not needed for Phase 1. Tax & Owners tab stays pass-through per HANDOFF until answered; REIT treatment flagged. |
| 3 | **Line of credit: which entity carries it, and what is the limit?** | Stored per entity in `manual_input`, entered later on a settings screen. Prototype placeholder ($4.0M) shown with a "placeholder" label until entered. |
| 4 | **Minimum-cash policy.** | Stored in `manual_input`. Placeholder $750K shown with a "placeholder" label until entered. |
| 5 | **Default entity when the dashboard opens.** Dev chose "one entity" but didn't name it. | **Assumed: Crown Capital Resources, LLC.** One config value; easy to change. |
| 6 | ~~**Which accounts are intercompany**~~ **Answered Dec 8, 2026** (see "Dec 8, 2026: automatic mapping" below). | Detected automatically; list confirmed. |
| 7 | **Privacy policy and terms wording** for `/legal/privacy` and `/legal/terms` (Intuit requires these for production keys). | Not needed for sandbox. Simple placeholder pages in Phase 1. |
| 8 | **Official crown SVG** from the brand assets. | Prototype mark in use, labeled as placeholder. |

---

## Round 1: Project and hosting

| Question | Answer | Effect |
|---|---|---|
| Existing Servicing Dashboard repo to match? | **No, start fresh** | Use the HANDOFF stack: Next.js (App Router) + TypeScript, Neon Postgres, Drizzle, Auth.js. |
| Vercel account and plan | **Crown Capital team (Pro)** | Cron frequency isn't plan-limited. |
| New repo or inside Servicing repo? | **New repo** | Standalone repo: `crown-capital-finance-dashboard`. |
| Sign-in | **Same as Servicing Dashboard** → method unknown, **ask David** (Pending #1) | Entra ID SSO built as the working default. |

## Round 2: QuickBooks access

| Question | Answer | Effect |
|---|---|---|
| Intuit Developer account on a shared company login? | **Yes** | Use the existing account; create the app `Crown Capital Finance Dashboard` (Accounting scope only). |
| QuickBooks admin who approves the connection | **Jeremy** (not David, as HANDOFF assumed) | Jeremy runs the OAuth consent for each company file. |
| Number of QuickBooks company files | **Three separate files** | **Multi-entity from Phase 1:** three `realmId`s, three OAuth connections, entity selector in the top bar + Consolidated view later. |
| Entities | Crown Capital Resources, LLC · Crown Capital Income Fund, LP · Crown Capital REIT LLC | Seeded as the entity list. |
| Default view | **One entity** → assumed Resources LLC (Pending #5) | Entity pill defaults to Resources LLC. |
| Sandbox first? | **Yes** | All Phase 1 work against `sandbox-quickbooks.api.intuit.com`. Preview deployments use sandbox keys only. |

## Round 3: Accounting setup

| Question | Answer | Effect |
|---|---|---|
| How is the loan book recorded? | **Sub-account or class per loan** | Phase 2 mapping rolls loan sub-accounts up to "Notes receivable — loans" by parent account; parser keeps the per-loan detail for later Lendr tie-outs. |
| 2026 budget in QuickBooks? | **No budget yet** | Overview "budget vs actual" card shows an empty state until a budget is entered in `manual_input`. No `BudgetVsActuals` sync. |
| Entity tax type | **Ask David** (Pending #2) | — |
| LOC limit and minimum cash | **Developer will enter real values later**; not provided today (Pending #3, #4) | Settings screen for `manual_input`, per entity. |

## Round 4: Scope and timing

| Question | Answer | Effect |
|---|---|---|
| Phase for this session | **Phase 1 only:** connection and plumbing | See build plan below. |
| Sync frequency | **Once a day** | Vercel Cron daily (Phase 2). Stale-data banner threshold stays at 24h + a grace period. |
| Stub Lendr tie-outs now? | **No, later** | Phase 4 as written. |
| Custom domain | **financials.crowncapitalresources.com** (HANDOFF said `finance.`) | Production redirect URI: `https://financials.crowncapitalresources.com/api/qbo/callback`. |

---

## Standing ground rules (from the developer)

- **QuickBooks is read-only.** Only GET requests and SELECT queries, enforced in one client module plus a CI check, even though Intuit's scope allows writes.
- **Sandbox until production keys are approved.**
- **No secrets in git.** Credentials live in Vercel environment variables only.
- **Desktop first:** design for 1440–1920px; match the prototype and the Crown Capital brand guide.

---

## Phase 1 implementation notes (Dec 7, 2026)

Small departures from HANDOFF.md made during the build, and why:

| Item | HANDOFF said | Built | Why |
|---|---|---|---|
| Next.js version | App Router | **Next.js 16**; sign-in gate lives in `proxy.ts` | Next 16 renamed `middleware` to `proxy`. |
| Fonts | `next/font/google` | **Self-hosted via `@fontsource`** (same three faces) | No calls to Google at runtime; builds work offline. |
| OAuth callback | Public route | **Requires sign-in** (plus the state check) | Stricter. The admin's browser is already signed in when Intuit redirects back. |
| Connection table key | `realm_id` | **`entity_key`** (resources / fund / reit), with (realm, environment) unique | Three company files. One QuickBooks company can't be attached to two entities. |
| Token environment | — | Each connection records `sandbox` or `production`; the client refuses a mismatch with `QBO_ENV` | Sandbox tokens can never hit production, or the reverse. |
| Audit | `sync_run` | `sync_run` + **`qbo_api_call`** (every GET) + **`connection_event`** | Answers Intuit's security questionnaire and Books Health later. |
| Admins | "signed-in admins" | `ADMIN_EMAILS` env var (subset of `ALLOWED_EMAILS`) | Jeremy approves the connections. |
| Logo | Official SVG from brand assets | Prototype's simplified crown, marked as placeholder | **Need the official crown SVG** (add to Pending). |
| Sync tests in UI | — | "Test: pull chart of accounts" and "Test token refresh" buttons per entity | Phase 1 acceptance checks, runnable against the sandbox. |

## Phase 1 verification notes (Dec 7, 2026)

| Item | Planned | Actual | Follow-up |
|---|---|---|---|
| GitHub repo | Private | **Public**: `jeremyadrian13/crown-capital-finance-dashboard` (developer's choice) | No secrets in git; keep Vercel Deployment Protection on for previews. |
| Vercel team | Crown Capital team (Pro) | **Developer's personal Vercel team** for the sandbox phase; no Crown Capital team on this login | Transfer the project to a Crown Capital Pro team before production keys (Hobby terms don't allow commercial use). |
| Sandbox companies | One per entity | Resources = US 280d; Fund = US ab94; REIT = US 23ce (Fund/REIT swapped on reconnect; harmless in sandbox) | Production: each entity's real company file. |
| Environments and database | Separate per environment | One Neon database and one `TOKEN_ENCRYPTION_KEY` shared by Development, Preview and Production | Split with a Neon branch and a new production key before production keys. |
| Redirect URIs | localhost + production domain | Also the `phase1-preview` branch alias (Entra, Intuit, `QBO_REDIRECT_URI` scoped to that branch) | Each new preview branch needs its URI registered, or test on `phase1-preview`. |
| Entra client secret | — | Rotated once during setup after a value was exposed in a tool log; current secret expires Dec 2028 | Calendar the renewal. |
| Local testing | — | `DEV_AUTH_BYPASS_EMAIL` in `.env.development.local` (gitignored) for in-app browser testing | Never set it on Vercel (the code ignores it there anyway). |

## Phase 2 implementation notes (Dec 7, 2026)

| Item | Choice | Why / follow-up |
|---|---|---|
| Sync schedule | Daily at 10:00 UTC (4–5 AM CT) via Vercel Cron | Hobby plan allows one run a day; enough for books that close monthly. |
| Window | 24 months, monthly columns, Accrual | HANDOFF §3.6. The latest balance sheet column is month-to-date. |
| General ledger | One call per calendar quarter over the window (8 calls) | Report size cap. Parent accounts appear by name only in the GL, so they are resolved via `FullyQualifiedName`. |
| Vendor spend | Last calendar year + this year to date | 1099 prep in January needs last year. |
| Parent accounts | Report header amounts are stored as the parent's own facts | Summary = parent's own postings + children; nothing is lost or counted twice. |
| ID-less rows | Balance sheet / cash flow "Net Income" → `__net_income`; GL "Not Specified" → `__not_specified`; vendor-less spend → `__no_vendor` | Every stored fact has an ID. Zero-amount GL link lines are skipped. |
| Net income check | Mapped NI = Σ amount × sign × group direction; unmapped P&L accounts fall back to their QBO section | A run fails on any month off by ≥ half a cent. Unmapped accounts are a Books Health warning, not a failure. |
| Snapshot retention | Keep rows for the last 7 sync runs per entity; `sync_run` rows are kept forever | Neon free plan storage. Revisit for "what changed after close" history in Phase 4. |
| Chart of accounts | Includes inactive accounts | Historical facts can point at accounts that were since made inactive. |
| Manual input keys | `loc_limit`, `loc_rate`, `min_cash`, `tax_treatment`, `tax_rate`, `budget_<year>` (per entity) | Budget lines follow the prototype card: revenue, opex, net income, origination points. |


## Phase 3 implementation notes (Dec 7, 2026)

| Item | Choice | Why / follow-up |
|---|---|---|
| Sync window | 25 months: 24 complete months plus the current partial month (GL = 9 calls) | Tabs report on the **last complete month**; the partial month only feeds live balances. |
| Entity selector | Cookie `ccr_entity` (resources / fund / reit / all), set via `/api/entity`, same-site redirects only | Applies to every tab; Settings pages keep their own `?entity=`. Default = `DEFAULT_ENTITY` (Resources, pending David). |
| Consolidated | Sum of each entity's ledger with `is_intercompany` accounts dropped | True eliminations (matching both sides) need David's intercompany list. |
| Stale banner | Shown when the oldest in-scope sync is > 26h old or the latest cron/manual run failed | HANDOFF says 24h; +2h covers the daily cron's start jitter so it doesn't flash every morning. |
| Data read path | `lib/fin/load.ts` reads only each entity's `latestOkRun`; `lib/fin/model.ts` builds mapped monthly lines | Unmapped accounts fall back to suggestions / their QBO section, so totals always tie to QuickBooks. |
| Loans funded / repaid | GL lines on accounts mapped to "Notes receivable — loans" (debits = funded) | Needs loan sub-accounts mapped to that line in production. |
| Distributions | Monthly change in Equity accounts named like "distribution" or "draw" | Confirm the real account names with David. |
| Cash bridge | Opening cash → NI, working capital (CFO − NI), funded, repaid, investor notes Δ, LOC Δ, distributions, "Other" plug → closing | The plug keeps the bridge closed; large "Other" values mean a mapping gap. |
| 13-week forecast | Open invoices and bills by due date (overdue and undated in week 1), starting from bank balances at last sync | Recurring payroll, investor interest and new fundings aren't modeled yet (Phase 4 candidate). |
| Bank reconciliation dates | Not shown | The Accounting API doesn't expose them; Books Health lists it as a manual check. |
| Tax estimates | Per entity: quarter net income × `tax_rate`; REIT on undistributed income; C-corp/REIT due Dec 15 for Q4 | Paid status can't be read from QuickBooks; tax type per entity pending David. |
| 1099 threshold | $2,000 for 2026 payments | Confirm with the CPA. W-9 status isn't in QuickBooks; investor 1099-INT comes from Lendr (Phase 4). |
| Budget | Sum of each in-scope entity's `budget_<year>` for the YTD months | Empty state until a budget is entered. |


## Dec 8, 2026: production address

| Item | Choice | Why |
|---|---|---|
| Production URL | `https://crown-capital-finance-dashboard.vercel.app` instead of `financials.crowncapitalresources.com` | Matches the other Crown dashboards (e.g. `crown-investor-dashboard.vercel.app`) and needs no DNS change. Vercel Deployment Protection doesn't apply to the production `.vercel.app` address, so the legal pages are public and the app goes straight to Microsoft sign-in. Previews stay protected. |
| Production database | Separate free Neon database `crown-finance-prod` (iad1), connected to Production only with the `PROD_` prefix; the app prefers `PROD_DATABASE_URL` | Real books never share the sandbox database. Migrations applied Dec 8, 2026; it starts empty. |
| Production encryption key | Own `TOKEN_ENCRYPTION_KEY` for Production (generated straight into Vercel, never displayed); Preview and Development keep the old one | Sandbox tokens can't decrypt production ones and vice versa. |
| Intuit production keys | Reuse the already-approved Intuit app (set up for the older `ccr-accounting-dashboard` project); add this project's callback to its production redirect URIs | No new application needed. The older project is left running. |

## Dec 8, 2026: automatic mapping and intercompany (confirmed by Jeremy)
- **Mapping is automatic.** Accounts without an admin mapping map from their QuickBooks account type, detail type and parent path (`suggestMapping`, `withAutoMaps`). Admin mappings on `/settings/accounts` still win; "Lock in automatic mappings" is optional.
- **Preferred returns are a cost of revenue** (Investor note interest), as is any interest named for investors or notes.
- **Other interest expense is Line of credit interest**: Resources pays the line of credit.
- **Intercompany is detected automatically** (`lib/intercompany.ts`): names that refer to a sister company (not bank or card accounts), and exact, unique, non-round opposite-side matches. The detected list on the real books was reviewed and confirmed: the management fees between the Fund and the REIT and between Resources and the Fund, the Fund's investment in the REIT against the REIT's owner's equity, and Resources' investment in and due to/from the Fund (with its capital account in the Fund). Consolidated excludes them.
- The repo is public: tests and commit messages use made-up names and amounts, never figures or names from the books.

## Dec 8, 2026: CFO tabs (requested by Jeremy)
Five tabs added after Overview/Lending/Cash, all computed from synced QuickBooks data (`lib/fin/cfo.ts`, per-account series from `lib/fin/load.ts`). Jeremy: "we can delete later if desired."
- **Executive** (`/executive`, `?p=`): NIM, portfolio yield, cost of funds, efficiency ratio (opex ÷ net revenue), annualized ROE, lending capacity; profit waterfall; month-over-month net income bridge by line; net income by company after intercompany; rolling 12-month ROE / NIM / efficiency.
- **Portfolio** (`/portfolio`): loans are the sub-accounts mapped to Notes receivable. Count, balance, average/median, top-10 share, diversification (1 ÷ HHI), new loans and payoffs, size and months-on-book histograms, largest loans. A month where most loans close and reopen at once is treated as a bookkeeping reshuffle (loan accounts re-created): left out of new/payoff counts, and ages restart there. Rates, maturities and LTV wait for Lendr (Phase 4).
- **Capital** (`/capital`): investor classes are equity path segments containing "Class"; the preferred rate is parsed from "(10% Pref)". Capital stack, preferred return owed (balance × rate), coverage = (net income + preferred returns) ÷ preferred returns, capital raised/returned from investor account changes, debt to equity, largest investors.
- **REO** (`/reo`): properties are Real Estate Owned accounts and building/land fixed assets, grouped by address segment; postings on the REO parent itself show as "(unallocated)". Time held counts from the first month with a balance in the synced window ("+" when already held at the start). Holding costs are expense accounts whose name contains the property's house number and street word (Resources' "REO Holding Costs: REO - <address>" pattern).
- **Decisions** (`/decisions`): lending capacity (cash above minimum + undrawn LOC), interactive what-if (new loans, rate, points, share funded by LOC, LOC and book repricing), rate-sensitivity grid, breakeven book (opex ÷ NIM), 13-week outlook with a 3-month run rate.
- Tab labels shortened so all 14 fit at 1440px: P&L, Lending, Cash, AR & AP.

## Company combinations (Dec 8, 2026)
- The top-bar selector takes one company, Consolidated (all three), or any combination via "Combine" (scope cookie `fund+reit`, canonical ENTITIES order).
- Combined views remove intercompany only between the selected companies: detection runs on the subset, plus any all-company match whose partner is also selected. An admin intercompany flag with no partner in the selection is kept as a real cost or income of that selection.
- With more than one company, the P&L shows "How the companies combine" (YTD per company, intercompany removed, combined). (The list of removed accounts was taken off at Jeremy's request, Dec 8.) Each company's column ties to its own QuickBooks P&L.
- The REO tab always covers every company and shows the note or loan each property came from (followed across lenders) and moves between companies.

## Owner Comp tab (Dec 8, 2026)
- Effective owner compensation = Resources net income + each owner's payroll Wages lines (by name on the payroll check; employer taxes excluded) + personal expense reimbursements, ÷ number of owners. Requested by Jeremy.
- Reimbursements: transactions whose expense lines are exactly the accounts and amounts entered on Settings → Inputs (four expense accounts; "A&P" read as Advertising and Promotion). Counted in the month QuickBooks dates them.
- Owner names and the reimbursement split live in `manual_input` (Resources, `owner_names` and `reimbursement_split`, Settings → Inputs), never in code: the repo is public.
- Partner distributions: Resources equity accounts named distribution/draw, attributed by payee, else memo ("J Smith"); lines naming no owner are shown as "not tagged", never guessed. Paid-to-the-Fund lines are flagged. Reversing journal entries reduce the total.
- Fund investment: equity accounts in the Income Fund named for each owner (last name + first name or initial, so a relative with the same surname isn't matched); balances from the BalanceSheet, money in/out from the GeneralLedger.
- 15 tabs: tab padding tightens below 1700px so all fit at 1440px.
- AR & AP tab removed at Jeremy's request (Dec 8, 2026). Aging and open items are still synced; the Overview alert for receivables over 60 days stays, without a link.

## REO: Income Fund properties table (Dec 14, 2026)
- The REO tab has an "Income Fund properties" card that lists only properties the Income Fund's books still carry, with address, on-books-since date, book value (cost basis) and anticipated sale price.
- The anticipated sale price will come from a new Lendr field. Lendr isn't connected to the app yet: that needs the field to exist in Lendr and a read-only Lendr API key in Vercel env, entered by Jeremy. Until then, the column shows "—". Prices will be matched to properties by address (`addressKey`).
- Dec 14: until Lendr is connected, anticipated sale prices are stored in `manual_input` (entity `fund`, key `reo_sale_prices`, a list of `{address, price}`) and matched by address. The card also shows sale price less book value. Real prices live only in the database, never in git.
- Dec 14: the card has a Crown Capital / Income Fund switch (`?co=resources|fund`, default Income Fund). For Crown Capital it adds "Money put in": REO Capital Improvements sub-account balances plus every REO Holding Cost matched to the address in the synced window (including costs paid before the property came on the books). Hovering the figure shows the split.
- Dec 14: "Uncollected at foreclosure" column (both companies): what the borrower still owed in Lendr on the payoff date beyond principal (unpaid payments plus charges such as interest, extension, late, NSF and legal fees). Most foreclosed loans carry a negative "Payoff discrepancy" charge on the payoff date that equals this amount exactly. Where there is none, it is the paused/unpaid payments due by payoff plus the charges marked paid on the payoff date. Stored in `manual_input` key `reo_uncollected` per entity (`{address, amount, payoff}`) until Lendr is connected; real figures stay out of git.
- Dec 14: a sale price may carry a short `note` (e.g. "Owner financed"), shown before the amount.
- Dec 14: a note can stand alone with no price yet (e.g. a rented property), shown in place of the price.
- Dec 14: on the active-properties card, Book value is the purchase amount only (REO basis less REO Capital Improvements); improvements count in Money put in. The KPIs and the Properties table still show the full QuickBooks cost basis.
- Dec 14: last column "P/L on dollars allocated" = anticipated sale price − (book value + money put in), before selling costs. Uncollected fees at foreclosure are not counted as dollars allocated. Negative values show in red.

## Finance tab cleanup (Dec 14, 2026)
- **Removed tabs:** Tax & Owners, Cash and Lending. `/tax`, `/cash` and `/lending` redirect to Overview (`next.config.ts`). The cash-minimum and LOC alerts stay on Overview without a link; the estimated-tax alert is gone with its tab.
- **P&L and Balance Sheet date range:** both default to this calendar year through the current month, which is in progress and labeled "to date" (balances and activity as of the last sync). Presets: This year, Last year, Last 12 months; or any From / To month in the synced window (`?from=YYYY-MM&to=YYYY-MM`). `pickRange` in `lib/fin/view.ts`.
  - P&L columns: each month, Total, Prior year (same months a year earlier) and Change. For a month in progress the prior-year column is the full month.
  - Balance Sheet columns: the month-end before the range (opening), each month-end in the range, and Change (last − opening). KPIs are at the range's last month.
- **Balance Sheet:** removed the Funding structure card and the Investor-funded share KPI (and its caption sentence).
- **"Other" operating expense:** on the P&L, Executive "What changed" and the Overview alerts and headline, the Education and Training and Default Expense accounts come out of the catch-all "Other" onto their own lines (`OPEX_BREAKOUT` in `lib/fin/view.ts`) and everything else stays in "Other". The Expenses tab keeps the full detail: Education and Training and Default Expense by name, every other Other account as "Other: <account>", and any amount the accounts don't explain as "Other (unassigned)".
