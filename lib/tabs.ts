/**
 * The dashboard tabs: the nine from HANDOFF §1 (prototype/index.html) plus the
 * CFO tabs added Dec 8, 2026 (Executive, Portfolio, Capital, REO, Decisions).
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
  { slug: "executive", label: "Executive", audience: "CFO", question: "How is the business performing as a lender, what drove this month, and how much room do we have?",
    cards: [["Lender KPIs: NIM, yield, cost of funds, efficiency, ROE, LOC use, capacity", "ProfitAndLoss + BalanceSheet, monthly"], ["Profit waterfall", "ProfitAndLoss, mapped"], ["What changed this month", "ProfitAndLoss, mapped lines month over month"], ["Contribution by company", "each company's net income after intercompany"], ["Rolling 12-month returns", "derived"]] },
  { slug: "pnl", label: "P&L", audience: "Owners + accountant", question: "Full monthly income statement for this year or any date range, $ or % of revenue, vs the same months last year",
    cards: [["Income statement · 12 months + YTD", "ProfitAndLoss accounting_method=Accrual + account map"], ["Revenue by stream", "ProfitAndLoss"], ["Margins", "derived"]] },
  { slug: "portfolio", label: "Portfolio", audience: "CFO", question: "How big, how concentrated and how fresh is the loan book?",
    cards: [["Loans, balance, concentration", "BalanceSheet per loan sub-account mapped to Notes receivable"], ["Loan count and average size", "BalanceSheet monthly"], ["New loans and payoffs", "loan sub-account balances starting or ending"], ["Largest loans", "BalanceSheet"], ["Loan size and age", "derived"]] },
  { slug: "capital", label: "Capital", audience: "CFO + investors", question: "Who funds the book, what does it cost, and is preferred return covered?",
    cards: [["Capital stack", "BalanceSheet equity by investor class + LOC + notes"], ["Preferred return coverage", "ProfitAndLoss preferred return accounts"], ["Capital raised vs returned", "investor equity account changes"], ["Largest investors", "BalanceSheet investor accounts"]] },
  { slug: "reo", label: "REO", audience: "CFO + ops", question: "Which properties do we own, how long have we held them, and what are they costing?",
    cards: [["REO held, basis, months held", "BalanceSheet Real Estate Owned / building accounts"], ["Holding costs by property", "ProfitAndLoss accounts named for the property"], ["REO balance by company", "BalanceSheet monthly"]] },
  { slug: "decisions", label: "Decisions", audience: "CFO", question: "What can we fund today, and what would a decision do to the numbers?",
    cards: [["Lending capacity", "cash + undrawn LOC − minimum cash"], ["What-if: new loans and rates", "derived from TTM actuals"], ["Rate sensitivity", "derived"], ["Breakeven book", "operating expense ÷ net interest margin"], ["13-week cash outlook with run rate", "open Invoice + Bill + 3-month run rate"]] },
  { slug: "balance", label: "Balance Sheet", audience: "Accountant + lenders/investors", question: "Condensed balance sheet with leverage and liquidity ratios, for this year or any date range",
    cards: [["Condensed balance sheet", "BalanceSheet summarize_column_by=Month"], ["Loan book, investor notes and equity", "BalanceSheet monthly"]] },
  { slug: "expenses", label: "Expenses", audience: "Owners + accountant", question: "Opex by category vs last year, anomaly check vs 3-month average, top vendors",
    cards: [["Operating expense by category, with Other broken out by account", "ProfitAndLoss expense accounts, mapped"], ["This month vs 3-month average", "derived"], ["Monthly operating expense", "ProfitAndLoss monthly"], ["Top vendors", "VendorExpenses + Vendor.Vendor1099"]] },
  { slug: "owner-comp", label: "Owner Comp", audience: "Owners", question: "What does the business really pay each owner, what have they taken out, and what do they have in the Fund?",
    cards: [["Effective owner compensation", "Resources net income + owners' payroll wages + personal expense reimbursements, ÷ owners"], ["Monthly build-up", "ProfitAndLoss + GeneralLedger"], ["Partner distributions", "GeneralLedger Partner distributions, by payee or memo"], ["Investment in the Income Fund", "BalanceSheet + GeneralLedger on each owner's capital accounts"]] },
  { slug: "health", label: "Books Health", audience: "Accountant / controller", question: "Month-end close checklist, reconciliation status, sync status. Can the numbers be trusted?",
    cards: [["Month-end close checklist", "Preferences, Account balances"], ["Sync status", "sync_run + qbo_api_call tables"]] },
];

export const tabHref = (t: Tab) => (t.slug ? `/${t.slug}` : "/");
