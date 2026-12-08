// Effective owner compensation (Resources LLC). Pure: lib/fin/owner-load.ts reads the rows.
//
//   effective comp = Resources net income
//                  + each owner's payroll wages
//                  + personal expense reimbursements (split transactions set on Settings → Inputs)
//   per owner      = effective comp ÷ number of owners
//
// Owner names and the reimbursement split come from Settings → Inputs, never from code:
// the repository is public.

/** One general-ledger line, with its account. */
export type GlRow = {
  /** Transaction identity: type + ID ("Expense:1794"). */
  txn: string;
  txnType?: string | null;
  date: string; // YYYY-MM-DD
  account: string; // full QuickBooks path, "Payroll expenses:Wages"
  accountType: string | null;
  party: string | null;
  memo?: string | null;
  amount: number;
};

/**
 * The personal expense reimbursement split, from Settings → Inputs: one transaction whose
 * expense lines are exactly these accounts and amounts. `account` matches the end of the
 * account's name, case-insensitively ("Rent" matches "Rent" and "Office:Rent", not "Rental income").
 */
export type SplitLine = { account: string; amount: number };
export const splitTotal = (split: SplitLine[]) => Math.round(split.reduce((a, l) => a + l.amount, 0) * 100) / 100;
const accountIs = (path: string, want: string) => {
  const p = path.toLowerCase().trim(), w = want.toLowerCase().trim();
  return p === w || p.endsWith(`:${w}`) || p.split(":").at(-1)!.trim() === w;
};

/** "Car: 1,000" / "Rent 2500" per line → split lines. Throws on a line it can't read. */
export function parseSplit(raw: string): SplitLine[] {
  return raw.split(/\n+/).map((l) => l.trim()).filter(Boolean).map((l) => {
    const m = /^(.+?)[\s:=]+\$?([\d,]+(?:\.\d{1,2})?)$/.exec(l);
    if (!m) throw new Error(`"${l}" should look like "Account name: 1,000"`);
    const amount = Number(m[2].replace(/,/g, ""));
    if (!(amount > 0)) throw new Error(`"${l}" needs an amount above zero`);
    return { account: m[1].trim().replace(/:$/, ""), amount };
  });
}

const EXPENSE = new Set(["Expense", "Other Expense", "Cost of Goods Sold"]);
const WAGES = /(^|:)\s*(wages|salar(y|ies)|officer('s)? (comp|salar))/i;
const norm = (s: string | null) => (s ?? "").toLowerCase().replace(/[^a-z]/g, "");
const near = (a: number, b: number) => Math.abs(a - b) < 0.005;

/** Transactions whose expense lines are exactly the reimbursement split. */
export function reimbursements(rows: GlRow[], split: SplitLine[]): { txn: string; date: string; amount: number }[] {
  if (!split.length) return [];
  const byTxn = new Map<string, GlRow[]>();
  for (const r of rows) if (EXPENSE.has(r.accountType ?? "")) (byTxn.get(r.txn) ?? byTxn.set(r.txn, []).get(r.txn)!).push(r);
  const out: { txn: string; date: string; amount: number }[] = [];
  for (const [txn, lines] of byTxn) {
    if (lines.length !== split.length) continue;
    const used = new Set<GlRow>();
    const ok = split.every((p) => {
      const hit = lines.find((l) => !used.has(l) && accountIs(l.account, p.account) && near(l.amount, p.amount));
      if (hit) used.add(hit);
      return !!hit;
    });
    if (ok) out.push({ txn, date: lines[0].date, amount: splitTotal(split) });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

export type OwnerComp = {
  owners: string[];
  /** Per owner, payroll wages by month (aligned to `months`). */
  wages: number[][];
  ni: number[];
  reimb: number[];
  reimbCount: number[];
  total: number[];
  perOwner: number[];
  /** Owners with no wage lines at all (name doesn't match payroll). */
  unmatched: string[];
};

/** Monthly effective owner compensation. `months` are first-of-month ISO dates. */
export function ownerComp(months: string[], ni: number[], rows: GlRow[], owners: string[], split: SplitLine[] = []): OwnerComp {
  const idx = new Map(months.map((m, i) => [m.slice(0, 7), i]));
  const at = (d: string) => idx.get(d.slice(0, 7));
  const keys = owners.map(norm);
  const wages = owners.map(() => months.map(() => 0));
  for (const r of rows) {
    if (!EXPENSE.has(r.accountType ?? "") || !WAGES.test(r.account)) continue;
    const o = keys.indexOf(norm(r.party));
    const i = at(r.date);
    if (o >= 0 && i !== undefined) wages[o][i] += r.amount;
  }
  const reimb = months.map(() => 0);
  const reimbCount = months.map(() => 0);
  for (const t of reimbursements(rows, split)) {
    const i = at(t.date);
    if (i === undefined) continue;
    reimb[i] += t.amount;
    reimbCount[i]++;
  }
  const total = months.map((_, i) => ni[i] + wages.reduce((a, w) => a + w[i], 0) + reimb[i]);
  const n = Math.max(1, owners.length);
  return {
    owners, wages, ni, reimb, reimbCount, total,
    perOwner: total.map((t) => t / n),
    unmatched: owners.filter((_, o) => wages[o].every((x) => !x)),
  };
}

/** "Alex Q Sample\nBea Example" or comma-separated → trimmed, de-duplicated names. */
export function parseOwnerNames(raw: string): string[] {
  const seen = new Set<string>();
  return raw.split(/[\n,;]+/).map((s) => s.trim().replace(/\s+/g, " ")).filter((s) => s && !seen.has(norm(s)) && seen.add(norm(s)));
}

// ---- Owners as people: matching names, distributions, Fund capital ----

const tokens = (s: string | null | undefined) => (s ?? "").toLowerCase().replace(/\([^)]*\)/g, " ").replace(/[^a-z ]/g, " ").split(/\s+/).filter(Boolean);

/**
 * Does `text` name this owner? Needs the last name plus the first name or its initial
 * ("Alex Q Sample" matches "Alex Sample LOC" and "A Sample", not "Rory Sample").
 */
export function namesOwner(owner: string, text: string | null | undefined): boolean {
  const o = tokens(owner);
  if (o.length < 2) return o.length === 1 && tokens(text).includes(o[0]);
  const [first, last] = [o[0], o.at(-1)!];
  const t = tokens(text);
  return t.includes(last) && (t.includes(first) || t.includes(first[0]));
}
const whichOwner = (owners: string[], ...texts: (string | null | undefined)[]) => {
  for (const x of texts) {
    const hits = owners.map((o, k) => (namesOwner(o, x) ? k : -1)).filter((k) => k >= 0);
    if (hits.length === 1) return hits[0];
  }
  return -1;
};
const lastSeg = (path: string) => path.split(":").at(-1)!.trim();

export type Distribution = { date: string; owner: number; amount: number; intoFund: boolean; account: string; shared: boolean };

/**
 * Partner distributions (equity accounts named distribution/draw), one entry per owner.
 * Each line goes to the owner its memo names; the line memo wins over the transaction's payee
 * (one payment to one owner often carries a line for each owner). With no owner in the memo,
 * the payee decides. Distributions are always equal, so a line naming no owner is split evenly
 * (`shared`). Amount is positive for money paid out; reversing entries come through negative.
 */
export function partnerDistributions(rows: GlRow[], owners: string[]): Distribution[] {
  const out: Distribution[] = [];
  for (const r of rows) {
    if (r.accountType !== "Equity" || !/distribution|draw/i.test(r.account) || Math.abs(r.amount) < 0.005) continue;
    const base = { date: r.date, intoFund: /income fund|\bfund\b/i.test(r.party ?? ""), account: lastSeg(r.account) };
    const owner = whichOwner(owners, r.memo, r.party);
    if (owner >= 0 || !owners.length) out.push({ ...base, owner, amount: -r.amount, shared: false });
    else owners.forEach((_, k) => out.push({ ...base, owner: k, amount: -r.amount / owners.length, shared: true }));
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || a.owner - b.owner);
}

export type CapitalMove = { date: string; owner: number; account: string; kind: "In" | "Out" | "Journal entry"; amount: number; fromResources: boolean };

/** Money in and out of each owner's Fund capital accounts (equity accounts named for the owner). */
export function fundCapital(rows: GlRow[], owners: string[]): CapitalMove[] {
  const out: CapitalMove[] = [];
  for (const r of rows) {
    if (r.accountType !== "Equity" || Math.abs(r.amount) < 0.005) continue;
    const owner = whichOwner(owners, lastSeg(r.account));
    if (owner < 0) continue;
    const kind = /journal/i.test(r.txnType ?? "") ? "Journal entry" : r.amount > 0 ? "In" : "Out";
    out.push({ date: r.date, owner, account: lastSeg(r.account), kind, amount: r.amount, fromResources: /resources/i.test(r.party ?? "") });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

/** Sums dated amounts into month buckets aligned to `months` (first-of-month ISO). */
export function byMonth<T extends { date: string }>(months: string[], items: T[], v: (x: T) => number): number[] {
  const idx = new Map(months.map((m, i) => [m.slice(0, 7), i]));
  const out = months.map(() => 0);
  for (const x of items) { const i = idx.get(x.date.slice(0, 7)); if (i !== undefined) out[i] += v(x); }
  return out;
}

/** URL-friendly owner key: "Alex Q Sample" → "alex-sample" (first and last name). */
export function ownerSlug(owner: string): string {
  const t = tokens(owner);
  return (t.length > 1 ? [t[0], t.at(-1)!] : t).join("-");
}

/** The owner a `?o=` value picks (by slug); the first owner by default. */
export function pickOwner(owners: string[], o: string | undefined): number {
  const k = owners.findIndex((x) => ownerSlug(x) === (o ?? "").toLowerCase());
  return k >= 0 ? k : 0;
}
