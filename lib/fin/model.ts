// Financial model for the dashboard tabs: mapped monthly lines per statement
// and the metric definitions in HANDOFF §6. Pure: the loader (lib/fin/load.ts)
// reads the latest successful sync and hands the rows in.

import { DASHBOARD_GROUPS, groupByKey, suggestMapping, type EffectiveMap } from "@/lib/accounts";
import { NET_INCOME_ID } from "@/lib/qbo/parse";

export type Fact = { accountId: string; periodStart: string; amount: number; section?: string | null };
export type Account = { accountId: string; name: string; accountType: string | null; accountSubtype: string | null; fullyQualifiedName?: string | null; parentAccountId: string | null };
export type GlRow = { accountId: string; txnDate: string; amount: number };

export type LedgerInput = {
  months: string[]; // period starts, ascending (P&L columns)
  pl: Fact[];
  bs: Fact[];
  cfTotals: { section: string; periodStart: string; amount: number }[];
  accounts: Account[];
  maps: Map<string, EffectiveMap>;
  gl: GlRow[];
};

/** Lines keyed "group|line". Each value is one number per month. */
export type Lines = Record<string, number[]>;

export type Ledger = {
  months: string[];
  pl: Lines;
  bs: Lines;
  /** Monthly cash flow totals (OperatingActivities, InvestingActivities, FinancingActivities, CashIncrease). */
  cf: Record<string, number[]>;
  funded: number[];
  repaid: number[];
  distributions: number[];
  /** Accounts behind each line, for drill-down labels. */
  members: Record<string, string[]>;
};

export const key = (group: string, line: string) => `${group}|${line}`;

const zeros = (n: number) => Array.from({ length: n }, () => 0);

function fallback(a: Account | undefined, accountId: string, section: string | null | undefined, statement: "PL" | "BS") {
  if (accountId === NET_INCOME_ID) return { group: "equity", line: "Members' equity" };
  if (a) {
    const s = suggestMapping(a);
    if (s && (groupByKey(s.group)?.statement === statement)) return s;
  }
  if (statement === "PL") {
    switch (section) {
      case "Income": return { group: "revenue", line: "Other revenue" };
      case "COGS": return { group: "cost_of_revenue", line: "Investor note interest" };
      case "OtherIncome": return { group: "other_income", line: "Other income" };
      case "OtherExpenses": return { group: "other_expense", line: "Other expense" };
      default: return { group: "opex", line: "Other" };
    }
  }
  return section === "TotalAssets" ? { group: "assets", line: "Other assets" } : { group: "liabilities", line: "Other liabilities" };
}

/**
 * Builds one entity's ledger. With `excludeIntercompany`, accounts flagged
 * intercompany are left out (consolidation eliminates both sides).
 */
export function buildLedger(input: LedgerInput, opts: { excludeIntercompany?: boolean } = {}): Ledger {
  const n = input.months.length;
  const idx = new Map(input.months.map((m, i) => [m, i]));
  const acct = new Map(input.accounts.map((a) => [a.accountId, a]));
  const pl: Lines = {};
  const bs: Lines = {};
  const members: Record<string, string[]> = {};
  const add = (target: Lines, k: string, i: number, v: number, accountId: string) => {
    (target[k] ??= zeros(n))[i] += v;
    const list = (members[k] ??= []);
    if (!list.includes(accountId)) list.push(accountId);
  };
  for (const g of DASHBOARD_GROUPS) for (const l of g.lines) (g.statement === "PL" ? pl : bs)[key(g.key, l)] = zeros(n);

  for (const [facts, statement, target] of [[input.pl, "PL", pl], [input.bs, "BS", bs]] as const) {
    for (const f of facts) {
      const i = idx.get(f.periodStart);
      if (i === undefined) continue;
      const m = input.maps.get(f.accountId);
      if (m && opts.excludeIntercompany && m.isIntercompany) continue;
      const mapped = m && groupByKey(m.group)?.statement === statement ? m : null;
      const t = mapped ?? fallback(acct.get(f.accountId), f.accountId, f.section, statement);
      // P&L amounts come signed by QBO section (income and expense both positive); the map's sign flips contra accounts.
      add(target, key(t.group, t.line), i, f.amount * (mapped ? mapped.sign : 1), f.accountId);
    }
  }

  const cf: Record<string, number[]> = {};
  for (const t of input.cfTotals) {
    const i = idx.get(t.periodStart);
    if (i !== undefined) (cf[t.section] ??= zeros(n))[i] = t.amount;
  }

  // Loans funded / repaid: GL activity on accounts mapped to Notes receivable (debits = funded).
  const nrLine = key("assets", "Notes receivable — loans");
  const nrAccounts = new Set([...input.maps].filter(([, m]) => key(m.group, m.line) === nrLine).map(([id]) => id));
  const funded = zeros(n);
  const repaid = zeros(n);
  for (const g of input.gl) {
    if (!nrAccounts.has(g.accountId)) continue;
    const i = idx.get(`${g.txnDate.slice(0, 7)}-01`);
    if (i === undefined) continue;
    if (g.amount > 0) funded[i] += g.amount;
    else repaid[i] += -g.amount;
  }

  // Owner distributions: equity accounts named like distributions/draws carry a
  // debit balance that resets at year end, so the monthly draw is the change.
  const distIds = input.accounts
    .filter((a) => a.accountType === "Equity" && /distribution|draw/i.test(a.name))
    .map((a) => a.accountId);
  const distributions = zeros(n);
  for (const id of distIds) {
    const bal = zeros(n);
    for (const f of input.bs) if (f.accountId === id && idx.has(f.periodStart)) bal[idx.get(f.periodStart)!] = f.amount;
    for (let i = 0; i < n; i++) {
      const newYear = i === 0 || input.months[i].slice(0, 4) !== input.months[i - 1].slice(0, 4);
      const prev = newYear ? 0 : bal[i - 1];
      distributions[i] += -(bal[i] - prev); // balance is negative (contra equity) as draws accumulate
    }
  }
  if (input.months.length && distIds.length) {
    // First month of the window has no prior balance in the same year unless it's January.
    if (input.months[0].slice(5, 7) !== "01") distributions[0] = 0;
  }

  return { months: input.months, pl, bs, cf, funded, repaid, distributions, members };
}

/** Sums ledgers (consolidated view). Months must match. */
export function combineLedgers(list: Ledger[]): Ledger | null {
  if (!list.length) return null;
  const months = list[0].months;
  const n = months.length;
  const sumLines = (pick: (l: Ledger) => Lines): Lines => {
    const out: Lines = {};
    for (const l of list) for (const [k, v] of Object.entries(pick(l))) {
      const t = (out[k] ??= zeros(n));
      v.forEach((x, i) => (t[i] += x));
    }
    return out;
  };
  const sumArr = (pick: (l: Ledger) => number[]) => {
    const t = zeros(n);
    for (const l of list) pick(l).forEach((x, i) => (t[i] += x));
    return t;
  };
  const members: Record<string, string[]> = {};
  for (const l of list) for (const [k, v] of Object.entries(l.members)) members[k] = [...(members[k] ?? []), ...v];
  return {
    months,
    pl: sumLines((l) => l.pl),
    bs: sumLines((l) => l.bs),
    cf: sumLines((l) => l.cf),
    funded: sumArr((l) => l.funded),
    repaid: sumArr((l) => l.repaid),
    distributions: sumArr((l) => l.distributions),
    members,
  };
}

// ---- Derived series ----

export type Series = ReturnType<typeof derive>;

const sumGroup = (lines: Lines, group: string, n: number) => {
  const t = zeros(n);
  for (const [k, v] of Object.entries(lines)) if (k.startsWith(`${group}|`)) v.forEach((x, i) => (t[i] += x));
  return t;
};
const line = (lines: Lines, group: string, l: string, n: number) => lines[key(group, l)] ?? zeros(n);
const sub = (a: number[], b: number[]) => a.map((x, i) => x - b[i]);
const plus = (...xs: number[][]) => xs[0].map((_, i) => xs.reduce((s, x) => s + x[i], 0));
const avgPrev = (bal: number[]) => bal.map((x, i) => (i === 0 ? x : (x + bal[i - 1]) / 2));

export function derive(l: Ledger) {
  const n = l.months.length;
  const rev = sumGroup(l.pl, "revenue", n);
  const cof = sumGroup(l.pl, "cost_of_revenue", n);
  const opex = sumGroup(l.pl, "opex", n);
  const otherInc = sumGroup(l.pl, "other_income", n);
  const otherExp = sumGroup(l.pl, "other_expense", n);
  const gp = sub(rev, cof);
  const noi = sub(gp, opex);
  const ni = plus(noi, sub(otherInc, otherExp));

  const interest = line(l.pl, "revenue", "Interest income — loans", n);
  const investorInt = line(l.pl, "cost_of_revenue", "Investor note interest", n);
  const locInt = line(l.pl, "cost_of_revenue", "Line of credit interest", n);

  const cash = line(l.bs, "assets", "Cash & equivalents", n);
  const notesRec = line(l.bs, "assets", "Notes receivable — loans", n);
  const intRec = line(l.bs, "assets", "Accrued interest receivable", n);
  const totalAssets = sumGroup(l.bs, "assets", n);
  const invNotes = line(l.bs, "liabilities", "Investor notes payable", n);
  const loc = line(l.bs, "liabilities", "Line of credit", n);
  const accruedInt = line(l.bs, "liabilities", "Accrued interest payable", n);
  const ap = line(l.bs, "liabilities", "Accounts payable", n);
  const totalLiab = sumGroup(l.bs, "liabilities", n);
  const equity = sumGroup(l.bs, "equity", n);

  const bookAvg = avgPrev(notesRec);
  const fundingAvg = avgPrev(plus(invNotes, loc));
  return {
    n, rev, cof, opex, otherInc, otherExp, gp, noi, ni, interest, investorInt, locInt,
    cash, notesRec, intRec, totalAssets, invNotes, loc, accruedInt, ap, totalLiab, equity,
    bookAvg, fundingAvg,
    cfo: l.cf.OperatingActivities ?? zeros(n),
    cfi: l.cf.InvestingActivities ?? zeros(n),
    cff: l.cf.FinancingActivities ?? zeros(n),
    funded: l.funded, repaid: l.repaid, distributions: l.distributions,
  };
}

// ---- Periods ----

export type PeriodKey = "MTD" | "QTD" | "YTD" | "TTM";
export const PERIODS: PeriodKey[] = ["MTD", "QTD", "YTD", "TTM"];

/** Month indexes for a period ending at `asOf` (inclusive). */
export function periodIdx(months: string[], asOf: number, p: PeriodKey): number[] {
  const m = Number(months[asOf].slice(5, 7));
  const start =
    p === "MTD" ? asOf
    : p === "QTD" ? asOf - ((m - 1) % 3)
    : p === "YTD" ? asOf - (m - 1)
    : asOf - 11;
  const out: number[] = [];
  for (let i = Math.max(0, start); i <= asOf; i++) out.push(i);
  return out;
}

/** Same months one year earlier, or [] if outside the window. */
export const priorYear = (ix: number[]) => (ix.every((i) => i >= 12) ? ix.map((i) => i - 12) : []);

export const total = (ix: number[], s: number[]) => ix.reduce((a, i) => a + s[i], 0);

/** Annualized ratio of summed numerators over summed (average-balance) denominators. */
export function annualized(ix: number[], num: number[], den: number[]): number | null {
  const d = total(ix, den);
  return d ? (total(ix, num) / d) * 12 : null;
}

export function spread(s: Series, ix: number[]) {
  const y = annualized(ix, s.interest, s.bookAvg);
  const c = annualized(ix, plus(s.investorInt, s.locInt), s.fundingAvg);
  return { yield: y, cost: c, spread: y !== null && c !== null ? y - c : null };
}

/** Cash ÷ average monthly operating expense over the last 3 months. */
export function runway(s: Series, asOf: number): number | null {
  const ix = [asOf - 2, asOf - 1, asOf].filter((i) => i >= 0);
  const avg = total(ix, s.opex) / ix.length;
  return avg > 0 ? s.cash[asOf] / avg : null;
}

export const ratio = (a: number, b: number) => (b ? a / b : null);

/** Index of the last complete month (the window ends with the current, partial month). */
export function lastCompleteMonth(months: string[], today: string): number {
  const cur = `${today.slice(0, 7)}-01`;
  let i = months.length - 1;
  while (i > 0 && months[i] >= cur) i--;
  return i;
}

export const monthLabel = (iso: string) =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", timeZone: "UTC" }) + " " + iso.slice(2, 4);
export const monthName = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { month: "long", timeZone: "UTC" });
export const monthEnd = (iso: string) => {
  const [y, m] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0));
};
export const monthEndLabel = (iso: string, withYear = true) =>
  monthEnd(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", ...(withYear ? { year: "numeric" } : {}), timeZone: "UTC" });

