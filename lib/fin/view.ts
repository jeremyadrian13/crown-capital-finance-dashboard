// Shared view logic for the dashboard tabs: line lists, period labels,
// the "Needs attention" rules engine and generated headlines.

import { DASHBOARD_GROUPS } from "@/lib/accounts";
import { getEntity } from "@/lib/entities";
import { money as m, pct as pc } from "@/lib/charts";
import { PLACEHOLDERS } from "@/lib/inputs";
import { key, monthEndLabel, monthLabel, monthName, periodIdx, PERIODS, total, type Ledger, type PeriodKey, type Series } from "./model";
import type { FinData } from "./load";

export const isPeriod = (v: unknown): v is PeriodKey => PERIODS.includes(v as PeriodKey);

/** "November 2026", "Q4 2026 to date", ... */
export function periodLabel(f: FinData, p: PeriodKey): string {
  const iso = f.months[f.asOf], y = iso.slice(0, 4), mo = Number(iso.slice(5, 7));
  if (p === "MTD") return `${monthName(iso)} ${y}`;
  if (p === "QTD") return `Q${Math.ceil(mo / 3)} ${y} through ${monthName(iso).slice(0, 3)}`;
  if (p === "YTD") return `Jan–${monthName(iso).slice(0, 3)} ${y}`;
  const ix = periodIdx(f.months, f.asOf, "TTM");
  return `${monthLabel(f.months[ix[0]])} – ${monthLabel(iso)}`;
}

/** Lines of one dashboard group in the configured order, plus any extra keys present. */
export function groupLines(l: Ledger, group: string, src: "pl" | "bs" = "pl"): { line: string; v: number[] }[] {
  const g = DASHBOARD_GROUPS.find((x) => x.key === group);
  const lines = l[src];
  const known: string[] = g ? [...g.lines] : [];
  const extra = Object.keys(lines).filter((k) => k.startsWith(`${group}|`)).map((k) => k.slice(group.length + 1)).filter((x) => !known.includes(x));
  return [...known, ...extra].map((line) => ({ line, v: lines[key(group, line)] ?? l.months.map(() => 0) }));
}

export const nonZero = <T extends { v: number[] }>(rows: T[], ix: number[]): T[] => rows.filter((r) => ix.some((i) => Math.abs(r.v[i]) >= 0.5));

const sumBy = <T,>(xs: T[], f: (x: T) => number) => xs.reduce((a, x) => a + f(x), 0);

/** Placeholder-aware manual inputs summed or picked across the entities in scope. */
export function scopeInputs(f: FinData) {
  const locSet = f.entities.filter((e) => e.inputs.loc_limit !== null);
  const minSet = f.entities.filter((e) => e.inputs.min_cash !== null);
  return {
    locLimit: locSet.length ? sumBy(locSet, (e) => e.inputs.loc_limit!) : PLACEHOLDERS.loc_limit,
    locPlaceholder: !locSet.length,
    minCash: minSet.length ? sumBy(minSet, (e) => e.inputs.min_cash!) : PLACEHOLDERS.min_cash,
    minPlaceholder: !minSet.length,
  };
}

export const longDate = (iso: string) =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });

export type Alert = { level: "r" | "a" | "g"; title: string; detail: string; href?: string };

const SUSPENSE = /ask my accountant|uncategori[sz]ed|suspense|undeposited/i;

/** "Needs attention": rules over the synced data. Red first, then amber, then green. */
export function alerts(f: FinData): Alert[] {
  const out: Alert[] = [];
  const { s, asOf, months } = f;
  const mon = monthName(months[asOf]);

  // Operating expense categories well above their 3-month average.
  if (asOf >= 3) {
    for (const { line, v } of opexDetail(f)) {
      const avg = (v[asOf - 1] + v[asOf - 2] + v[asOf - 3]) / 3, cur = v[asOf];
      if (avg > 0 && cur > avg * 1.25 && cur - avg > 1000)
        out.push({ level: "r", title: `${line === "Other" ? "Other operating expense" : line} ran ${pc(cur / avg - 1, 0)} above its 3-month average`, detail: `${m(cur)} in ${mon} vs ${m(avg)} average. Review the vendor detail on the Expenses tab.`, href: "/expenses" });
    }
  }
  // Old receivables.
  const ar60 = f.entities.flatMap((e) => e.aging).filter((a) => a.kind === "AR" && (a.bucket === "61-90" || a.bucket === "91+"));
  const ar60t = sumBy(ar60, (a) => a.amount);
  if (ar60t >= 1) {
    const n = new Set(ar60.map((a) => `${a.entity}|${a.partyName}`)).size;
    out.push({ level: "r", title: `${m(ar60t)} of receivables are more than 60 days old`, detail: `${n} customer${n === 1 ? "" : "s"}; see AR aging in QuickBooks.` });
  }
  // Cash below the minimum.
  const inp = scopeInputs(f);
  if (s.cash[asOf] < inp.minCash)
    out.push({ level: "r", title: `Cash is below the ${m(inp.minCash)} minimum${inp.minPlaceholder ? " (placeholder)" : ""}`, detail: `${m(s.cash[asOf])} at ${monthEndLabel(months[asOf])}.` });
  // Mapping problems.
  for (const e of f.entities) {
    if (!e.mappedNiOk) out.push({ level: "r", title: `${e.companyName ?? e.entity}: mapped net income doesn't equal QuickBooks`, detail: "Check the account mapping before relying on these figures.", href: `/settings/accounts?entity=${e.entity}` });
    if (e.unmappedWithActivity) out.push({ level: "a", title: `${e.unmappedWithActivity} account${e.unmappedWithActivity === 1 ? "" : "s"} with activity not mapped`, detail: `${e.companyName ?? e.entity}: they're grouped by QuickBooks section until mapped.`, href: `/settings/accounts?entity=${e.entity}&show=activity` });
  }
  // Suspense-type balances.
  const susp = f.entities.flatMap((e) => e.accounts).filter((a) => a.active && SUSPENSE.test(a.name) && Math.abs(a.currentBalance ?? 0) >= 1);
  for (const a of susp)
    out.push({ level: "a", title: `${m(Math.abs(a.currentBalance!))} sitting in ${a.name}${f.entities.length > 1 ? ` (${getEntity(a.entity).short})` : ""}`, detail: `Categorize before ${mon} is final.`, href: "/health" });
  // Books not closed through the last complete month.
  const closeTarget = monthEnd(months[asOf]);
  const open = f.entities.filter((e) => !e.bookCloseDate || e.bookCloseDate < closeTarget);
  if (open.length)
    out.push({ level: "a", title: `Books not closed through ${monthEndLabel(months[asOf])}`, detail: open.length === f.entities.length && f.entities.length === 1 ? `QuickBooks closing date: ${open[0].bookCloseDate ? longDate(open[0].bookCloseDate) : "not set"}.` : `${open.length} of ${f.entities.length} companies have an earlier or no closing date.`, href: "/health" });
  // Line of credit usage.
  if (s.loc[asOf] > 0) {
    const used = s.loc[asOf] / inp.locLimit;
    out.push({ level: used > 0.85 ? "r" : "a", title: `Line of credit ${pc(used, 0)} drawn`, detail: `${m(inp.locLimit - s.loc[asOf])} of ${m(inp.locLimit)} available${inp.locPlaceholder ? " (placeholder limit)" : ""}.` });
  }
  for (const k of f.missing) out.push({ level: "a", title: `${getEntity(k).short} has no successful sync yet`, detail: "It's left out of these figures.", href: "/settings/quickbooks" });
  const rank = { r: 0, a: 1, g: 2 };
  return out.sort((a, b) => rank[a.level] - rank[b.level]);
}

const monthEnd = (iso: string) => {
  const [y, mo] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, mo, 0)).toISOString().slice(0, 10);
};

/** Overview headline + caption, generated from the last complete month vs the one before. */
export function overviewHeadline(f: FinData): { title: string; caption: string } {
  const { s, asOf, months } = f, i = asOf, j = asOf - 1;
  const mon = monthName(months[i]);
  if (j < 0) return { title: `${mon} net income of ${m(s.ni[i])}`, caption: "Not enough history for a comparison yet." };
  const prevMon = monthName(months[j]);
  // A percentage only reads right when both months are profits; otherwise give the dollar change.
  const up = s.ni[i] >= s.ni[j];
  const delta = s.ni[i] > 0 && s.ni[j] > 0 ? pc(Math.abs(s.ni[i] / s.ni[j] - 1), 0) : m(Math.abs(s.ni[i] - s.ni[j]));
  const title = Math.abs(s.ni[i]) < 0.5 && Math.abs(s.ni[j]) < 0.5
    ? `No net income recorded in ${mon} or ${prevMon}`
    : `${mon} net income of ${m(s.ni[i])}, ${up ? "up" : "down"} ${delta} on ${prevMon}`;
  const rev = groupLines(f.ledger, "revenue");
  const dk = [...rev].sort((a, b) => Math.abs(b.v[i] - b.v[j]) - Math.abs(a.v[i] - a.v[j]))[0];
  const ox = [...opexDetail(f)].sort((a, b) => (b.v[i] - b.v[j]) - (a.v[i] - a.v[j]))[0];
  const dc = s.cof[i] + s.opex[i] - (s.cof[j] + s.opex[j]);
  const parts = [
    `Revenue of ${m(s.rev[i])} was ${s.rev[i] >= s.rev[j] ? "up" : "down"} ${m(Math.abs(s.rev[i] - s.rev[j]))} from ${prevMon}` +
      (dk && Math.abs(dk.v[i] - dk.v[j]) >= 1 ? `, mostly ${dk.line.toLowerCase()} (${m(dk.v[i] - dk.v[j])}).` : "."),
    `Costs ${dc >= 0 ? "rose" : "fell"} ${m(Math.abs(dc))}` + (ox && ox.v[i] - ox.v[j] >= 1 ? `; the biggest increase was ${ox.line === "Other" ? "other operating expense" : ox.line.toLowerCase()}.` : "."),
  ];
  if (s.notesRec[i] > 0) {
    const y = s.bookAvg[i] ? (s.interest[i] / s.bookAvg[i]) * 12 : null;
    const c = s.fundingAvg[i] ? ((s.investorInt[i] + s.locInt[i]) / s.fundingAvg[i]) * 12 : null;
    if (y !== null && c !== null) parts.push(`Net interest spread was ${pc(y - c, 2)} on a ${m(s.notesRec[i])} book.`);
  }
  return { title, caption: parts.join(" ") };
}

/** Budget vs actual rows for the YTD months, summing every in-scope entity's manual budget. */
export function budgetRows(f: FinData) {
  const ix = periodIdx(f.months, f.asOf, "YTD");
  const mIdx = ix.map((i) => Number(f.months[i].slice(5, 7)) - 1);
  const budgets = f.entities.map((e) => e.inputs.budget).filter((b): b is NonNullable<typeof b> => !!b);
  if (!budgets.length) return null;
  const bud = (k: "revenue" | "opex" | "net_income" | "points") =>
    budgets.reduce((a, b) => a + mIdx.reduce((x, mi) => x + (b[k][mi] ?? 0), 0), 0);
  const pts = f.ledger.pl[key("revenue", "Origination points")] ?? [];
  const rows: { n: string; a: number; b: number; inv?: boolean }[] = [
    { n: "Revenue", a: total(ix, f.s.rev), b: bud("revenue") },
    { n: "Net income", a: total(ix, f.s.ni), b: bud("net_income") },
    { n: "Operating expense", a: total(ix, f.s.opex), b: bud("opex"), inv: true },
    { n: "Origination points", a: pts.length ? total(ix, pts) : 0, b: bud("points") },
  ];
  return rows.filter((r) => r.b !== 0);
}

export type { Series };

/** Month indexes and labels for charts (everything through the last complete month) and the trailing 12. */
export function axis(f: FinData) {
  const all = f.months.slice(0, f.asOf + 1).map((_, i) => i);
  return { all, labels: all.map((i) => monthLabel(f.months[i])), last12: periodIdx(f.months, f.asOf, "TTM") };
}

/** Index of the prior calendar year-end month (December), or 0 if outside the window. */
export function priorYearEnd(f: FinData): number {
  const y = Number(f.months[f.asOf].slice(0, 4)) - 1;
  const i = f.months.indexOf(`${y}-12-01`);
  return i < 0 ? 0 : i;
}

/** Monthly change of a balance series (first month 0). */
export const delta = (v: number[]) => v.map((x, i) => (i ? x - v[i - 1] : 0));

/** A month range on the P&L and Balance Sheet tabs: indexes into FinData.months, inclusive. */
export type MonthRange = { preset: "year" | "last-year" | "ttm" | "custom"; from: number; to: number; ix: number[]; label: string };
export const RANGE_PRESETS = [["year", "This year"], ["last-year", "Last year"], ["ttm", "Last 12 months"]] as const;

/** The month is the current one, still in progress (the window ends with it). */
export const isPartial = (f: Pick<FinData, "months" | "asOf">, i: number) => i > f.asOf;
/** "Dec 26", or "Dec 26 to date" for the month in progress. */
export const colLabel = (f: Pick<FinData, "months" | "asOf">, i: number) => monthLabel(f.months[i]) + (isPartial(f, i) ? " to date" : "");

/**
 * Reads ?p=year|last-year|ttm or ?from=YYYY-MM&to=YYYY-MM. Defaults to this calendar
 * year through the current month (in progress), clamped to the synced window.
 */
export function pickRange(f: Pick<FinData, "months" | "asOf">, q: { p?: string; from?: string; to?: string }): MonthRange {
  const last = f.months.length - 1;
  const at = (ym?: string) => (ym && /^\d{4}-\d{2}$/.test(ym) ? f.months.indexOf(`${ym}-01`) : -1);
  const y = f.months[last].slice(0, 4);
  const firstOf = (yr: string) => { const i = f.months.findIndex((m) => m.startsWith(yr)); return i < 0 ? 0 : i; };
  let preset: MonthRange["preset"] = "year", from = firstOf(y), to = last;
  const a = at(q.from), b = at(q.to);
  if (a >= 0 || b >= 0) {
    preset = "custom";
    from = a >= 0 ? a : 0; to = b >= 0 ? b : last;
    if (from > to) [from, to] = [to, from];
  } else if (q.p === "last-year") {
    const py = String(Number(y) - 1);
    preset = "last-year"; from = firstOf(py); to = Math.max(from, f.months.findLastIndex((m) => m.startsWith(py)));
  } else if (q.p === "ttm") {
    preset = "ttm"; from = Math.max(0, last - 11); to = last;
  }
  const ix = Array.from({ length: to - from + 1 }, (_, k) => from + k);
  const label = from === to ? colLabel(f, from) : `${monthLabel(f.months[from])} – ${colLabel(f, to)}`;
  return { preset, from, to, ix, label };
}

/** Accounts in the catch-all "Other" operating expense that get a line of their own (QuickBooks account name). */
export const OPEX_BREAKOUT = ["Education and Training", "Default Expense"];

/**
 * Operating expense lines with the OPEX_BREAKOUT accounts pulled out of "Other"
 * onto their own lines (named for the account); everything else stays in "Other".
 * `full` (Expenses tab) splits every Other account instead ("Other: <account>").
 */
export function opexDetail(f: Pick<FinData, "ledger" | "entities" | "series" | "months">, full = false): { line: string; v: number[] }[] {
  const k = key("opex", "Other");
  const lines = groupLines(f.ledger, "opex");
  const other = lines.find((l) => l.line === "Other");
  if (!other) return lines;
  const combined = f.entities.length > 1;
  const want = new Map(OPEX_BREAKOUT.map((n) => [n.toLowerCase(), n]));
  const byName = new Map<string, number[]>();
  for (const e of f.entities) {
    const ids = new Set((combined ? e.ledgerNoIc : e.ledger).members[k] ?? []);
    for (const a of f.series) {
      const name = want.get(a.name.trim().toLowerCase()) ?? (full ? `Other: ${a.path.replaceAll(":", " › ")}` : null);
      if (!name || a.entity !== e.entity || a.st !== "PL" || !ids.has(a.accountId)) continue;
      const v = byName.get(name) ?? f.months.map(() => 0);
      a.v.forEach((x, i) => (v[i] += x));
      byName.set(name, v);
    }
  }
  const named = OPEX_BREAKOUT.filter((n) => byName.has(n));
  const parts = [...named, ...[...byName.keys()].filter((n) => !named.includes(n))].map((line) => ({ line, v: byName.get(line)! }));
  const rest = other.v.map((x, i) => x - parts.reduce((a, p) => a + p.v[i], 0));
  // In full mode "Other" only holds what the accounts don't explain (e.g. a sign flip in the map).
  const tail = !full ? [{ line: "Other", v: rest }] : rest.some((x) => Math.abs(x) >= 0.5) ? [{ line: "Other (unassigned)", v: rest }] : [];
  return [...lines.filter((l) => l.line !== "Other"), ...parts, ...tail];
}
