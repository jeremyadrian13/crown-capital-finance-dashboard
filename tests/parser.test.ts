import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  NET_INCOME_ID,
  groupTotal,
  parseAging,
  parseAmount,
  parseSummaryReport,
  parseVendorExpenses,
  round2,
  sumFacts,
  type QboReport,
} from "@/lib/qbo/parse";

// Fixtures were captured from a QBO sandbox company with scripts/capture-fixtures.ts.
const fixture = (name: string): QboReport =>
  JSON.parse(readFileSync(join(__dirname, "fixtures/qbo", `${name}.json`), "utf8"));

const pl = parseSummaryReport(fixture("ProfitAndLoss"));
const bs = parseSummaryReport(fixture("BalanceSheet"));
const cf = parseSummaryReport(fixture("CashFlow"));

const PL_SIGN: Record<string, number> = { Income: 1, OtherIncome: 1, COGS: -1, Expenses: -1, OtherExpenses: -1 };

describe("parseAmount", () => {
  it("handles blanks, negatives and parentheses", () => {
    expect(parseAmount("")).toBeNull();
    expect(parseAmount(undefined)).toBeNull();
    expect(parseAmount("-12.50")).toBe(-12.5);
    expect(parseAmount("(1,200.00)")).toBe(-1200);
    expect(() => parseAmount("abc")).toThrow();
  });
});

describe("summary report parser", () => {
  it("reads 24 monthly periods and skips the Total column", () => {
    expect(pl.periods).toHaveLength(24);
    expect(cf.periods).toHaveLength(24);
    expect(bs.periods).toHaveLength(24);
    expect(pl.periods.every((p) => p.start <= p.end)).toBe(true);
    expect(pl.periods.some((p) => p.title === "Total")).toBe(false);
  });

  it("gives every fact an account ID", () => {
    for (const r of [pl, bs, cf]) {
      expect(r.facts.length).toBeGreaterThan(0);
      expect(r.facts.every((f) => f.accountId !== "")).toBe(true);
    }
  });

  it("keeps parent accounts' own postings so section totals tie", () => {
    // Landscaping Services (45) is a parent with its own postings in the sandbox.
    expect(pl.facts.some((f) => f.accountId === "45")).toBe(true);
    for (const r of [pl, bs, cf]) {
      for (const group of new Set(r.totals.map((t) => t.group))) {
        const sums = sumFacts(r.facts, (f) => f.groups.includes(group));
        for (const p of r.periods) {
          const total = groupTotal(r, group, p.start);
          // Computed groups (GrossProfit, NetIncome, ...) have no facts of their own.
          if (!r.facts.some((f) => f.groups.includes(group))) continue;
          if (group === "NetIncome" || group === "CashIncrease") continue;
          expect([group, p.start, sums.get(p.start) ?? 0]).toEqual([group, p.start, total]);
        }
      }
    }
  });

  it("reproduces P&L net income per month from account facts", () => {
    for (const p of pl.periods) {
      const ni = round2(
        pl.facts
          .filter((f) => f.periodStart === p.start)
          .reduce((s, f) => s + f.amount * (PL_SIGN[f.groups[0]] ?? NaN), 0),
      );
      expect([p.start, ni]).toEqual([p.start, groupTotal(pl, "NetIncome", p.start)]);
    }
  });

  it("balances the balance sheet and maps the equity Net Income row", () => {
    for (const p of bs.periods) {
      expect(groupTotal(bs, "TotalAssets", p.start)).toBe(groupTotal(bs, "TotalLiabilitiesAndEquity", p.start));
    }
    expect(bs.facts.some((f) => f.accountId === NET_INCOME_ID)).toBe(true);
  });

  it("ties cash flow net income to the P&L", () => {
    for (const p of cf.periods) {
      const cfNi = cf.facts.find((f) => f.accountId === NET_INCOME_ID && f.periodStart === p.start)?.amount ?? 0;
      expect([p.start, cfNi]).toEqual([p.start, groupTotal(pl, "NetIncome", p.start) ?? 0]);
    }
  });

  it("rejects a report without dated columns", () => {
    expect(() => parseSummaryReport({ Columns: { Column: [{ ColTitle: "" }] } })).toThrow();
  });
});

describe("aging and vendor parsers", () => {
  it("parses AR aging and ties to the grand total", () => {
    const ar = parseAging(fixture("AgedReceivables"));
    expect(ar.rows.length).toBeGreaterThan(0);
    expect(round2(ar.rows.reduce((s, r) => s + r.total, 0))).toBe(ar.grandTotal);
    for (const r of ar.rows) {
      expect(round2(r.current + r.d1_30 + r.d31_60 + r.d61_90 + r.d91plus)).toBe(r.total);
    }
  });

  it("parses AP aging", () => {
    const ap = parseAging(fixture("AgedPayables"));
    expect(round2(ap.rows.reduce((s, r) => s + r.total, 0))).toBe(ap.grandTotal);
  });

  it("parses vendor expenses", () => {
    const v = parseVendorExpenses(fixture("VendorExpenses"));
    expect(v.length).toBeGreaterThan(0);
    expect(round2(v.reduce((s, x) => s + x.amount, 0))).toBe(8232.59);
  });
});
