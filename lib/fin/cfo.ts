// CFO analytics for the Executive, Decisions, Portfolio, Capital and REO tabs.
// Pure: works on the derived series and per-account series that lib/fin/load.ts provides.

import { DASHBOARD_GROUPS } from "@/lib/accounts";
import type { EntityKey } from "@/lib/entities";
import { key, total, type Ledger, type Series } from "@/lib/fin/model";

/** The per-account fields these analytics need (lib/fin/load.ts AcctSeries). */
export type Acct = {
  entity: EntityKey;
  accountId: string;
  name: string;
  path: string;
  type: string | null;
  subtype: string | null;
  st: "PL" | "BS";
  group: string | null;
  line: string | null;
  ic: boolean;
  v: number[];
};

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const LIVE = 0.5; // balances under 50¢ count as zero

/** Trailing k-month sums; null until k months exist. */
export const rolling = (v: number[], k = 12): (number | null)[] => v.map((_, i) => (i < k - 1 ? null : sum(v.slice(i - k + 1, i + 1))));

// ---- Headline ratios ----

export type Ratios = { yield: number | null; cost: number | null; nim: number | null; efficiency: number | null; roe: number | null; interestPaid: number; nii: number };

/** Annualized ratios over month indexes `ix` (average balances, HANDOFF §6). */
export function ratios(s: Series, ix: number[]): Ratios {
  const book = total(ix, s.bookAvg), funding = total(ix, s.fundingAvg);
  const interest = total(ix, s.interest), interestPaid = total(ix, s.investorInt) + total(ix, s.locInt), nii = interest - interestPaid;
  const gp = total(ix, s.gp), opex = total(ix, s.opex), ni = total(ix, s.ni);
  const eq = ix.length ? total(ix, s.equity) / ix.length : 0;
  return {
    yield: book > 0 ? (interest / book) * 12 : null,
    cost: funding > 0 ? (interestPaid / funding) * 12 : null,
    nim: book > 0 ? (nii / book) * 12 : null,
    efficiency: gp > 0 ? opex / gp : null,
    roe: eq > 0 && ix.length ? (ni / eq) * (12 / ix.length) : null,
    interestPaid,
    nii,
  };
}

/** The same ratio for every month's trailing 12 months (null before 12 months exist). */
export function rollingRatio(s: Series, upTo: number, pick: (r: Ratios) => number | null): (number | null)[] {
  return Array.from({ length: upTo + 1 }, (_, i) => (i < 11 ? null : pick(ratios(s, Array.from({ length: 12 }, (_, k) => i - 11 + k)))));
}

/** Cash above the minimum plus undrawn line of credit. */
export function capacity(s: Series, i: number, minCash: number, locLimit: number) {
  const cashAbove = s.cash[i] - minCash;
  const locRoom = Math.max(0, locLimit - s.loc[i]);
  return { cashAbove, locRoom, total: Math.max(0, cashAbove) + locRoom };
}

// ---- What changed ----

export type Driver = { label: string; v: number };

/**
 * Change in net income from month j to month i, by dashboard line, largest first; the rest folds into "Everything else".
 * `opex` replaces the operating expense lines (e.g. with "Other" split by account).
 */
export function netIncomeDrivers(l: Ledger, i: number, j: number, top = 5, opex?: { line: string; v: number[] }[]): { prior: number; now: number; drivers: Driver[] } {
  const rows: Driver[] = [];
  let prior = 0, now = 0;
  for (const g of DASHBOARD_GROUPS) {
    if (g.statement !== "PL") continue;
    const list = g.key === "opex" && opex ? opex : g.lines.map((ln) => ({ line: ln, v: l.pl[key(g.key, ln)] }));
    for (const { line: ln, v } of list) {
      if (!v) continue;
      const a = v[j] * g.direction, b = v[i] * g.direction;
      prior += a; now += b;
      if (Math.abs(b - a) >= 0.5) rows.push({ label: g.key === "opex" && ln === "Other" ? "Other operating expense" : ln, v: b - a });
    }
  }
  rows.sort((x, y) => Math.abs(y.v) - Math.abs(x.v));
  const head = rows.slice(0, top), rest = sum(rows.slice(top).map((r) => r.v));
  return { prior, now, drivers: Math.abs(rest) >= 0.5 ? [...head, { label: "Everything else", v: rest }] : head };
}

// ---- Loan portfolio (loan sub-accounts mapped to Notes receivable) ----

export type Loan = { entity: EntityKey; accountId: string; name: string; bal: number; share: number; ageMonths: number; agePlus: boolean; v: number[] };

/** First index of the run of live balances ending at i (or -1). */
function runStart(v: number[], i: number): number {
  if (Math.abs(v[i]) < LIVE) return -1;
  let k = i;
  while (k > 0 && Math.abs(v[k - 1]) >= LIVE) k--;
  return k;
}

export const isLoan = (a: Acct) => a.st === "BS" && a.group === "assets" && a.line === "Notes receivable — loans" && !a.ic;

export function portfolio(series: Acct[], i: number) {
  const accts = series.filter(isLoan);
  const n = accts[0]?.v.length ?? 0;
  const live = (a: Acct, k: number) => a.v[k] >= LIVE;
  const count = Array.from({ length: n }, (_, k) => accts.filter((a) => live(a, k)).length);
  const balance = Array.from({ length: n }, (_, k) => sum(accts.filter((a) => live(a, k)).map((a) => a.v[k])));
  const newLoans = Array.from({ length: n }, (_, k) => (k ? accts.filter((a) => !live(a, k - 1) && live(a, k)).length : 0));
  const payoffs = Array.from({ length: n }, (_, k) => (k ? accts.filter((a) => live(a, k - 1) && !live(a, k)).length : 0));
  // A month where most loans "pay off" and as many "start" is a bookkeeping reshuffle
  // (loan accounts re-created), not real activity: drop it from counts and restart ages there.
  const reshuffles = newLoans.map((x, k) => k > 0 && count[k - 1] > 0 && Math.min(x, payoffs[k]) > 0.5 * count[k - 1]).flatMap((r, k) => (r ? [k] : []));
  for (const k of reshuffles) { newLoans[k] = 0; payoffs[k] = 0; }
  const book = sum(accts.filter((a) => live(a, i)).map((a) => a.v[i]));
  const loans: Loan[] = accts
    .filter((a) => live(a, i))
    .map((a) => {
      const st = runStart(a.v, i);
      return { entity: a.entity, accountId: a.accountId, name: a.name, bal: a.v[i], share: book ? a.v[i] / book : 0, ageMonths: i - st + 1, agePlus: st === 0 || reshuffles.includes(st), v: a.v };
    })
    .sort((x, y) => y.bal - x.bal);
  const hhi = sum(loans.map((l) => l.share ** 2));
  return {
    loans, book, hhi, reshuffles,
    effectiveN: hhi > 0 ? 1 / hhi : 0,
    top10: sum(loans.slice(0, 10).map((l) => l.share)),
    avg: loans.length ? book / loans.length : 0,
    count, balance, newLoans, payoffs,
    avgSize: balance.map((b, k) => (count[k] ? b / count[k] : 0)),
  };
}

/** Counts per bucket; `edges` are upper bounds, the last bucket is open-ended. */
export function histogram<T>(xs: T[], val: (x: T) => number, edges: number[]): number[] {
  const out = Array(edges.length + 1).fill(0);
  for (const x of xs) {
    const v = val(x);
    let b = edges.findIndex((e) => v < e);
    if (b < 0) b = edges.length;
    out[b]++;
  }
  return out;
}

// ---- Capital ----

export type EquityClass = { name: string; rate: number | null; v: number[]; investors: Acct[] };

const PREF = /(\d+(?:\.\d+)?)\s*%\s*pref/i;
/** Equity accounts grouped by investor class (a path segment naming a class), with the preferred rate parsed from the class name. */
export function equityClasses(series: Acct[]): EquityClass[] {
  const eq = series.filter((a) => a.st === "BS" && a.group === "equity" && !a.ic);
  const out = new Map<string, EquityClass>();
  for (const a of eq) {
    const parts = a.path.split(":");
    const cls = parts.find((p) => /\bclass\b/i.test(p));
    const name = cls ?? (/retained|net income/i.test(a.path) ? "Retained earnings" : /distribution|draw/i.test(a.path) ? "Distributions" : "Owners' capital");
    let c = out.get(name);
    if (!c) {
      const m = cls ? PREF.exec(cls) : null;
      c = { name, rate: m ? Number(m[1]) / 100 : null, v: a.v.map(() => 0), investors: [] };
      out.set(name, c);
    }
    a.v.forEach((x, k) => (c!.v[k] += x));
    if (cls) c.investors.push(a);
  }
  return [...out.values()].sort((x, y) => (y.rate ?? -1) - (x.rate ?? -1) || Math.abs(y.v.at(-1) ?? 0) - Math.abs(x.v.at(-1) ?? 0));
}

/** Monthly capital raised (increases) and returned (decreases) across investor accounts. */
export function capitalFlows(classes: EquityClass[]) {
  const inv = classes.flatMap((c) => c.investors);
  const n = inv[0]?.v.length ?? 0;
  const raised = Array(n).fill(0), returned = Array(n).fill(0);
  for (const a of inv) for (let k = 1; k < n; k++) {
    const d = a.v[k] - a.v[k - 1];
    if (d > 0) raised[k] += d; else returned[k] += d;
  }
  return { raised, returned };
}

/** Preferred return expense: P&L accounts named for preferred returns. */
export const prefExpense = (series: Acct[], n: number) => {
  const out = Array(n).fill(0);
  for (const a of series) if (a.st === "PL" && /pref(erred)?\s*return/i.test(a.path)) a.v.forEach((x, k) => (out[k] += x));
  return out;
};

// ---- REO ----

export type Property = {
  entity: EntityKey;
  name: string;
  accounts: Acct[];
  basis: number[];
  status: "Held" | "Sold" | "Transferred";
  /** Company the property moved to, when status is "Transferred". */
  transferredTo: EntityKey | null;
  /** The note or loan on the same address that this property came from (foreclosure or deed in lieu). */
  fromLoan: { entity: EntityKey; lenders: EntityKey[]; first: number; last: number; sincePlus: boolean } | null;
  /** Month index acquired (start of the latest run of balances); 0 with `sincePlus` means "before the window". */
  acquired: number;
  sincePlus: boolean;
  /** Month index the balance went to zero (sold), or null. */
  sold: number | null;
  monthsHeld: number;
  costs: number[];
  income: number[];
};

const DIRECTIONS = new Set(["n", "s", "e", "w", "ne", "nw", "se", "sw", "north", "south", "east", "west"]);
/** "12 N Sample Ave" → ["12", "sample"]: house number plus the first street word. */
export function addressKey(name: string): [string, string] | null {
  const t = name.toLowerCase().replace(/^reo\s*-\s*/, "").replace(/[^a-z0-9 ]/g, " ").split(/\s+/).filter(Boolean);
  if (!t.length || !/^\d+$/.test(t[0])) return null;
  const w = t.slice(1).find((x) => !DIRECTIONS.has(x));
  return w ? [t[0], w] : null;
}

const REO_PATH = /real estate owned|\breo\b|other real estate/i;
export const isReoAsset = (a: Acct) =>
  a.st === "BS" && !a.ic && a.subtype !== "AccumulatedDepreciation" &&
  (REO_PATH.test(a.path) || (a.type === "Fixed Asset" && ["Buildings", "Land", "DepreciableAssets"].includes(a.subtype ?? "")));

const EXPENSE_TYPES = new Set(["Expense", "Other Expense", "Cost of Goods Sold"]);

/** REO properties with cost basis, time held and holding costs matched by address. */
export function reoProperties(series: Acct[], i: number): { props: Property[]; unassigned: number[] } {
  const n = series[0]?.v.length ?? 0;
  const groups = new Map<string, Property>();
  for (const a of series.filter(isReoAsset)) {
    const parts = a.path.split(":");
    const ix = parts.findIndex((p) => REO_PATH.test(p));
    const found = (parts.find((p) => /^\s*\d+\s+\S/.test(p)) ?? (ix >= 0 ? parts[ix + 1] : undefined) ?? parts.at(-1)!).trim();
    // Postings on the REO parent account itself aren't tied to a property.
    const name = REO_PATH.test(found) && !/\d/.test(found) ? `${found} (unallocated)` : found;
    const k = `${a.entity}\u0000${name.toLowerCase()}`;
    let p = groups.get(k);
    if (!p) {
      p = { entity: a.entity, name, accounts: [], basis: Array(n).fill(0), status: "Held", transferredTo: null, fromLoan: null, acquired: 0, sincePlus: false, sold: null, monthsHeld: 0, costs: Array(n).fill(0), income: Array(n).fill(0) };
      groups.set(k, p);
    }
    p.accounts.push(a);
    a.v.forEach((x, m) => (p!.basis[m] += x));
  }
  const props = [...groups.values()].filter((p) => p.basis.some((x) => Math.abs(x) >= LIVE));
  const keys = props.map((p) => addressKey(p.name));
  const unassigned = Array(n).fill(0);
  for (const a of series) {
    if (a.st !== "PL") continue;
    const path = ` ${a.path.toLowerCase().replace(/[^a-z0-9 ]/g, " ")} `;
    const hit = props.findIndex((p, k) => p.entity === a.entity && keys[k] && path.includes(` ${keys[k]![0]} `) && path.includes(` ${keys[k]![1]}`));
    if (hit >= 0) {
      const tgt = EXPENSE_TYPES.has(a.type ?? "") ? props[hit].costs : props[hit].income;
      a.v.forEach((x, m) => (tgt[m] += x));
    } else if (EXPENSE_TYPES.has(a.type ?? "") && (REO_PATH.test(a.path) || /holding cost/i.test(a.path))) {
      a.v.forEach((x, m) => (unassigned[m] += x));
    }
  }
  for (const p of props) {
    const live = Math.abs(p.basis[i]) >= LIVE;
    let last = i;
    if (!live) { while (last >= 0 && Math.abs(p.basis[last]) < LIVE) last--; }
    const st = last >= 0 ? runStart(p.basis, last) : 0;
    p.acquired = Math.max(0, st);
    p.sincePlus = st === 0;
    p.status = live ? "Held" : "Sold";
    p.sold = live ? null : last + 1;
    p.monthsHeld = (live ? i : last) - p.acquired + 1;
  }
  // Same address in two places: a property that left one company's books as it
  // arrived on another's was transferred, not sold. A note/loan on the address that
  // ended as the property came on the books is where it came from.
  const same = (a: [string, string] | null, b: [string, string] | null) => !!a && !!b && a[0] === b[0] && a[1] === b[1];
  props.forEach((p, k) => {
    if (p.sold === null) return;
    const to = props.find((q, j) => j !== k && q.entity !== p.entity && same(keys[k], keys[j]) && Math.abs(q.acquired - p.sold!) <= 1);
    if (to) { p.status = "Transferred"; p.transferredTo = to.entity; }
  });
  const loans = series.filter((a) => a.st === "BS" && !isReoAsset(a) && /asset/i.test(a.type ?? "") && /note|loan/i.test(a.path) && a.v.some((x) => Math.abs(x) >= LIVE));
  props.forEach((p, k) => {
    if (!keys[k]) return;
    let best: Property["fromLoan"] = null;
    const mine = loans.filter((a) => same(keys[k], addressKey(a.path.split(":").at(-1)!)));
    for (const a of mine) {
      let last = Math.min(p.acquired + 1, a.v.length - 1);
      while (last >= 0 && Math.abs(a.v[last]) < LIVE) last--;
      // The loan has to end around when the property came on the books.
      if (last < 0 || last < p.acquired - 1 || (p.sincePlus && last > p.acquired + 1)) continue;
      if (last + 1 < a.v.length && Math.abs(a.v[last + 1]) >= LIVE) continue;
      const first = runStart(a.v, last);
      if (!best || last > best.last || (last === best.last && first < best.first)) best = { entity: a.entity, lenders: [a.entity], first: Math.max(0, first), last, sincePlus: first <= 0 };
    }
    // Follow the loan back through earlier lenders (a note moved from one company to another).
    for (let guard = 0; best && !best.sincePlus && guard < 5; guard++) {
      const b: NonNullable<Property["fromLoan"]> = best;
      // An earlier lender's note was live the month before this loan began.
      const prev = mine.find((a) => a.entity !== b.lenders[0] && Math.abs(a.v[b.first - 1] ?? 0) >= LIVE);
      if (!prev) break;
      const first = runStart(prev.v, b.first - 1);
      b.lenders.unshift(prev.entity);
      b.first = Math.max(0, first);
      b.sincePlus = first <= 0;
    }
    p.fromLoan = best;
  });
  const rank = { Held: 0, Transferred: 1, Sold: 2 } as const;
  props.sort((x, y) => (x.status === y.status ? y.monthsHeld - x.monthsHeld : rank[x.status] - rank[y.status]));
  return { props, unassigned };
}
