import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parseSummaryReport, round2, type QboReport } from "@/lib/qbo/parse";
import { resolveMaps, suggestMapping, type OwnMap } from "@/lib/accounts";
import {
  buildLedger, combineLedgers, derive, key, lastCompleteMonth, monthLabel, periodIdx, priorYear, runway, spread, total,
  type Account, type LedgerInput,
} from "@/lib/fin/model";

const fx = (n: string) => JSON.parse(readFileSync(join(__dirname, "fixtures/qbo", `${n}.json`), "utf8"));
const pl = parseSummaryReport(fx("ProfitAndLoss") as QboReport);
const bs = parseSummaryReport(fx("BalanceSheet") as QboReport);
const cf = parseSummaryReport(fx("CashFlow") as QboReport);
type RawAcct = { Id: string; Name: string; AccountType: string; AccountSubType: string; ParentRef?: { value: string } };
const accounts: Account[] = (fx("Account").QueryResponse.Account as RawAcct[]).map((a) => ({
  accountId: a.Id, name: a.Name, accountType: a.AccountType, accountSubtype: a.AccountSubType, parentAccountId: a.ParentRef?.value ?? null,
}));

function input(own: Map<string, OwnMap>): LedgerInput {
  return {
    months: pl.periods.map((p) => p.start),
    pl: pl.facts.map((f) => ({ accountId: f.accountId, periodStart: f.periodStart, amount: f.amount, section: f.groups[0] })),
    bs: bs.facts.map((f) => ({ accountId: f.accountId, periodStart: f.periodStart, amount: f.amount, section: f.groups[0] })),
    cfTotals: cf.totals.map((t) => ({ section: t.group, periodStart: t.periodStart, amount: t.amount })),
    accounts,
    maps: resolveMaps(accounts, own),
    gl: [],
  };
}
const suggested = new Map<string, OwnMap>(
  accounts.flatMap((a) => {
    const s = suggestMapping(a);
    return s && !a.parentAccountId ? [[a.accountId, { ...s, sign: 1, isIntercompany: false }] as const] : [];
  }),
);

describe("financial model on sandbox data", () => {
  for (const [label, own] of [["unmapped", new Map<string, OwnMap>()], ["suggested mapping", suggested]] as const) {
    it(`net income equals QuickBooks every month (${label})`, () => {
      const s = derive(buildLedger(input(own)));
      pl.periods.forEach((p, i) => {
        const qbo = pl.totals.find((t) => t.group === "NetIncome" && t.periodStart === p.start)!.amount;
        expect([p.start, round2(s.ni[i])]).toEqual([p.start, qbo]);
      });
    });

    it(`balance sheet balances every month (${label})`, () => {
      const s = derive(buildLedger(input(own)));
      bs.periods.forEach((p, i) => {
        const qboAssets = bs.totals.find((t) => t.group === "TotalAssets" && t.periodStart === p.start)!.amount;
        expect(round2(s.totalAssets[i])).toBe(qboAssets);
        expect(round2(s.totalAssets[i] - s.totalLiab[i] - s.equity[i])).toBe(0);
      });
    });
  }

  it("puts bank accounts on the cash line", () => {
    const l = buildLedger(input(suggested));
    const s = derive(l);
    const last = s.n - 1;
    const bankIds = accounts.filter((a) => a.accountType === "Bank").map((a) => a.accountId);
    const bankBal = bs.facts.filter((f) => bankIds.includes(f.accountId) && f.periodStart === bs.periods[last].start).reduce((a, f) => a + f.amount, 0);
    expect(round2(s.cash[last])).toBe(round2(bankBal));
  });

  it("drops intercompany accounts when consolidating and sums entities", () => {
    const ic = new Map(suggested);
    const bank = accounts.find((a) => a.accountType === "Bank")!;
    ic.set(bank.accountId, { ...ic.get(bank.accountId)!, isIntercompany: true });
    const a = buildLedger(input(suggested));
    const b = buildLedger(input(ic), { excludeIntercompany: true });
    const both = combineLedgers([a, a])!;
    const k = key("assets", "Cash & equivalents");
    expect(b.bs[k].at(-1)).toBeLessThan(a.bs[k].at(-1)!);
    expect(both.bs[k].at(-1)).toBeCloseTo(2 * a.bs[k].at(-1)!, 6);
  });
});

describe("periods and metrics", () => {
  const months = Array.from({ length: 25 }, (_, i) => {
    const d = new Date(Date.UTC(2024, 11 + i, 1));
    return d.toISOString().slice(0, 10);
  });
  const asOf = lastCompleteMonth(months, "2026-12-07");
  it("finds the last complete month", () => {
    expect(months[asOf]).toBe("2026-11-01");
    expect(monthLabel(months[asOf])).toBe("Nov 26");
  });
  it("builds MTD/QTD/YTD/TTM and prior-year windows", () => {
    expect(periodIdx(months, asOf, "MTD")).toEqual([asOf]);
    expect(periodIdx(months, asOf, "QTD").map((i) => months[i])).toEqual(["2026-10-01", "2026-11-01"]);
    expect(periodIdx(months, asOf, "YTD")).toHaveLength(11);
    expect(periodIdx(months, asOf, "TTM")).toHaveLength(12);
    expect(priorYear(periodIdx(months, asOf, "YTD")).map((i) => months[i])[0]).toBe("2025-01-01");
  });
  it("computes spread and runway", () => {
    const n = 3;
    const s = {
      interest: [100, 100, 100], bookAvg: [12000, 12000, 12000], investorInt: [40, 40, 40], locInt: [10, 10, 10],
      fundingAvg: [10000, 10000, 10000], opex: [50, 50, 50], cash: [0, 0, 300],
    } as unknown as ReturnType<typeof derive>;
    const r = spread(s, [0, 1, 2]);
    expect(r.yield).toBeCloseTo(0.1);
    expect(r.cost).toBeCloseTo(0.06);
    expect(r.spread).toBeCloseTo(0.04);
    expect(runway(s, n - 1)).toBe(6);
    expect(total([0, 2], [1, 2, 3])).toBe(4);
  });
});
