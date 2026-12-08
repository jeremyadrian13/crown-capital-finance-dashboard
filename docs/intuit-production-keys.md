# Getting Intuit production keys

The steps follow Intuit's "Publish your app" guide (developer.intuit.com → Docs → Go live → Publish your app), as checked on Dec 7, 2026.
The answers below come from this app's actual setup. Don't paste any secret into this file, into chat or into git.

The app is internal, so it **does not need a QuickBooks App Store listing**. Intuit's guide ends at Step 6 for private apps.
The one approval wait is the **App Assessment Questionnaire**. The production Client ID and secret only appear after Intuit approves it.

> **Update Dec 8, 2026:** production keys are **already approved** on the Intuit app used by the older `ccr-accounting-dashboard.vercel.app` project. We reuse that app instead of applying again. That older project stays as it is. What's left:
> 1. In that Intuit app: **Keys and credentials → Production → Redirect URIs**, add `https://crown-capital-finance-dashboard.vercel.app/api/qbo/callback` (you).
> 2. Blockers C, D and E below, before any real company is connected.
> 3. Production env vars in Vercel (Step 6 below). You enter the Client ID and secret yourself.
>
> Steps 1–5 below are only for reference, or in case Intuit asks for the app details to be updated.

---

## Before you start (blockers)

| # | Item | Status | Who |
|---|---|---|---|
| A | `crown-capital-finance-dashboard.vercel.app` is live over HTTPS | **Done**: legal pages load without sign-in; the app redirects to Microsoft sign-in | — |
| B | `/legal/privacy` and `/legal/terms` have final wording | They load publicly; the wording is a draft pending David | David approves the wording (or you accept the drafts) |
| C | Vercel project on a Crown Capital **Pro** team | It's on your personal Hobby team now (Hobby terms don't allow commercial use) | You create or choose the team; Claude can do the transfer with your OK |
| D | Production gets its own database and its own `TOKEN_ENCRYPTION_KEY` | **Done** (Dec 8): `crown-finance-prod`, migrated; new key set for Production only | — |
| E | Entra app has the production sign-in redirect: `https://crown-capital-finance-dashboard.vercel.app/api/auth/callback/microsoft-entra-id` | Only localhost and `phase1-preview` are registered | You, in the Entra portal |

A is done. B can go in with the drafts and be updated later. C, D and E must be done before real books are connected.

---

## Step 1: App Details for Production
Path: **My Hub → App dashboard → (your app) → Keys and credentials → Production → App Details**

| Section | Field | Enter |
|---|---|---|
| Contact | Email and other details | A shared Crown Capital address if you have one. Intuit sends notices there. |
| Legal | End User License Agreement URL | `https://crown-capital-finance-dashboard.vercel.app/legal/terms` |
| | Privacy Policy URL | `https://crown-capital-finance-dashboard.vercel.app/legal/privacy` |
| URLs | Host domain | `crown-capital-finance-dashboard.vercel.app` |
| | Launch URL | `https://crown-capital-finance-dashboard.vercel.app/` |
| | Disconnect URL | `https://crown-capital-finance-dashboard.vercel.app/settings/quickbooks` (shows each company's connection status after you sign in) |
| | Connect/Reconnect URL | `https://crown-capital-finance-dashboard.vercel.app/settings/quickbooks` |
| Categories (up to 4) | | Choose the reporting / analytics / accounting-type categories in Intuit's list (for example "Reporting", "Business intelligence", "Accounting"). |
| Regulated industries | | Your call. Crown Capital is a lender, but the app only reports on Crown Capital's own books and makes no credit or lending decisions. If Intuit lists "Lending" or "Financial services", answering truthfully means checking it. |
| Hosting | Regions | **United States** (Vercel `iad1` and Neon `us-east`) |

Also, under **Keys and credentials → Production → Redirect URIs**, add:
`https://crown-capital-finance-dashboard.vercel.app/api/qbo/callback`

## Step 2: OAuth review
This is already done in the sandbox: connect, test refresh, disconnect and reconnect all passed for all three companies, both locally and on the preview (Phase 1 checklist in CLAUDE.md).

## Step 3: Account profile
**My Hub → Account Profile**: check that the name, company (Crown Capital Resources, LLC) and contact details are correct.

## Step 4: App Assessment Questionnaire
Path: **Keys and credentials → Production → Compliance → Start Questionnaire**

Claude hasn't seen the exact questions (they appear only once you're signed in). These are the facts most questions ask about:

- **Who uses the app:** only Crown Capital Resources staff, for internal financial reporting. It's not sold or offered to other businesses. It connects to Crown Capital's own three company files: Resources LLC, Income Fund LP and REIT LLC.
- **Scope and data use:** `com.intuit.quickbooks.accounting` only. The app is **read-only**:
  - One code module makes every API call. It can send GET requests only, and queries must be a single SELECT.
  - A CI check fails the build if any other file calls Intuit.
  - The app doesn't create, update or delete anything.
- **Data read:**
  - Reports: P&L, Balance Sheet, Cash Flow, AR/AP aging, General Ledger, Vendor Expenses.
  - Lists: Accounts, Vendors, open Invoices and Bills.
  - Company preferences (closing date).
- **Sync:** once a day by a scheduled job, plus an on-demand admin button. Pages read from the app's own database and never call QuickBooks on page load.
- **Where data is stored:** Neon Postgres (US East), behind Vercel (US). Snapshots are kept for the last 7 syncs per company.
- **Token security:**
  - OAuth tokens are encrypted at rest with AES-256-GCM, and the key is held in Vercel's encrypted environment variables.
  - Tokens are never logged.
  - Refresh runs under a database row lock so a rotated token is never lost.
- **Secrets:** they're only in Vercel environment variables, never in source control.
- **User access:**
  - Microsoft Entra ID single sign-on (Crown Capital tenant) plus an email allow-list.
  - Only admins can connect or disconnect QuickBooks.
  - Every route requires sign-in except the legal pages, the OAuth callback and the cron endpoint, which needs a secret.
- **Transport:** HTTPS only. Preview deployments are behind Vercel Deployment Protection.
- **Audit:**
  - Every QuickBooks call is logged with endpoint, status, duration and Intuit's transaction ID.
  - Every sync run is logged with status, call count and row count.
- **Disconnect:**
  - An admin can disconnect from the app's settings. This calls Intuit's revoke endpoint and deletes the stored tokens.
  - Access can also be removed in QuickBooks under Settings → Apps.
- **Data deletion:** on request, Crown Capital deletes the synced snapshots from the database.
- **Incidents:** if a token or key may be exposed, rotate the keys in the Intuit and Vercel portals, revoke the connections and reconnect.

If the questionnaire asks about things Crown Capital doesn't have (a formal pen test, SOC 2 and so on), answer **No**. Internal apps are usually still approved.

## Step 5: Name and icon
**Settings → Basic app info**: app name "Crown Capital Finance Dashboard". Upload the crown logo (the official SVG is still pending David; a PNG export works).

## Step 6: Production credentials (after approval)
**Keys and credentials → Production → Show Credentials**. Enter the Client ID and secret **yourself** in Vercel (Production environment only) as `QBO_CLIENT_ID` and `QBO_CLIENT_SECRET`. Then set:
- `QBO_ENV=production`
- `QBO_REDIRECT_URI=https://crown-capital-finance-dashboard.vercel.app/api/qbo/callback`

Preview and Development keep the sandbox keys.

Then connect each real company on Settings → QuickBooks, map the accounts and run a sync.
