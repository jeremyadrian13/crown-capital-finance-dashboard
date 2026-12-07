/**
 * The nine dashboard tabs (HANDOFF §1, prototype/index.html).
 * `cards` lists the cards on each tab and the QuickBooks source
 * behind it (reference; the pages live in app/(dash)/<slug>/page.tsx).
 */
export type Tab = {
  slug: string; // "" = overview
  label: string;
  audience: string;
  question: string;
  cards: [title: string, source: string][];
};

export const TABS: Tab[] = [
  { slug: "", label: "Overview", audience: "Owners", question: "How did we do this month, quarter and year? What needs attention?",
    cards: [["KPIs: revenue, net income, margin, spread, cash, runway", "ProfitAndLoss + BalanceSheet, monthly"], ["Revenue, total cost and net income · 24 months", "ProfitAndLoss summarize_column_by=Month"], ["Revenue mix", "ProfitAndLoss income accounts, mapped"], ["Needs attention", "rules engine over synced reports"], ["Budget vs actual", "manual_input (no 2026 budget in QuickBooks)"]] },
  { slug: "pnl", label: "Profit & Loss", audience: "Owners + accountant", question: "Full monthly income statement, $ or % of revenue, YTD vs prior YTD",
    cards: [["Income statement · 12 months + YTD", "ProfitAndLoss accounting_method=Accrual + account map"], ["Revenue by stream", "ProfitAndLoss"], ["Margins", "derived"]] },
  { slug: "lending", label: "Lending Economics", audience: "Owners", question: "Yield on the book vs cost of funds, fee income, loans funded vs repaid",
    cards: [["Yield vs cost of funds", "interest ÷ avg Notes Receivable / funding"], ["Interest earned vs paid", "ProfitAndLoss"], ["Fee income", "ProfitAndLoss fee accounts"], ["Loans funded vs repaid", "GeneralLedger on Notes Receivable (loan sub-accounts)"]] },
  { slug: "cash", label: "Cash & Liquidity", audience: "Owners + ops", question: "Cash by account, monthly cash bridge, line of credit usage, 13-week forecast",
    cards: [["Monthly cash bridge", "CashFlow + Notes Receivable / Payable activity"], ["Bank accounts + reconciliation", "Account where AccountType = 'Bank'"], ["13-week cash forecast", "open Invoice + Bill due dates"], ["Cash and line of credit · 24 months", "BalanceSheet monthly; LOC limit from manual_input"]] },
  { slug: "balance", label: "Balance Sheet", audience: "Accountant + lenders/investors", question: "Condensed balance sheet, leverage and liquidity ratios, funding structure",
    cards: [["Condensed balance sheet", "BalanceSheet summarize_column_by=Month"], ["Funding structure", "BalanceSheet"], ["Loan book, investor notes and equity", "BalanceSheet monthly"]] },
  { slug: "arap", label: "Receivables & Payables", audience: "Ops", question: "AR/AP aging, oldest invoices, bills due in the next 14 days",
    cards: [["Receivables aging", "AgedReceivables"], ["Payables aging", "AgedPayables"], ["Oldest open invoices", "Invoice where Balance > 0"], ["Bills due next 14 days", "Bill where Balance > 0"]] },
  { slug: "expenses", label: "Expenses", audience: "Owners + accountant", question: "Opex by category vs last year, anomaly check vs 3-month average, top vendors",
    cards: [["Operating expense by category", "ProfitAndLoss expense accounts, mapped"], ["This month vs 3-month average", "derived"], ["Monthly operating expense", "ProfitAndLoss monthly"], ["Top vendors", "VendorExpenses + Vendor.Vendor1099"]] },
  { slug: "tax", label: "Tax & Owners", audience: "Owners + CPA", question: "Estimated tax reserve, quarterly estimates, distributions vs earnings, 1099 readiness",
    cards: [["Quarterly estimated payments", "ProfitAndLoss by quarter (tax treatment per entity pending David)"], ["Net income vs distributions", "ProfitAndLoss + equity GeneralLedger"], ["1099 readiness", "Vendor where Vendor1099 = true"]] },
  { slug: "health", label: "Books Health", audience: "Accountant / controller", question: "Month-end close checklist, reconciliation status, sync status. Can the numbers be trusted?",
    cards: [["Month-end close checklist", "Preferences, Account balances"], ["Sync status", "sync_run + qbo_api_call tables"]] },
];

export const tabHref = (t: Tab) => (t.slug ? `/${t.slug}` : "/");
