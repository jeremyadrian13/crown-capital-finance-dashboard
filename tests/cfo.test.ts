// Made-up names and amounts only (the repository is public).
import { describe, expect, it } from "vitest";
import { addressKey, capacity, capitalFlows, equityClasses, histogram, netIncomeDrivers, portfolio, prefExpense, ratios, reoProperties, rolling, type Acct } from "@/lib/fin/cfo";
import { DASHBOARD_GROUPS } from "@/lib/accounts";
import { derive, key, type Ledger } from "@/lib/fin/model";

const acct = (o: Partial<Acct> & { accountId: string; v: number[] }): Acct => ({
  entity: "reit", name: o.accountId, path: o.name ?? o.accountId, type: null, subtype: null, st: "BS", group: null, line: null, ic: false, ...o,
});
const loan = (id: string, v: number[], entity: Acct["entity"] = "reit") => acct({ accountId: id, name: `${id} Example St`, path: `Loans Receivable:${id} Example St`, group: "assets", line: "Notes receivable — loans", entity, v });

function ledger(n: number, set: Record<string, number[]>): Ledger {
  const pl: Record<string, number[]> = {}, bs: Record<string, number[]> = {};
  for (const g of DASHBOARD_GROUPS) for (const l of g.lines) (g.statement === "PL" ? pl : bs)[key(g.key, l)] = Array(n).fill(0);
  for (const [k, v] of Object.entries(set)) (k in pl ? pl : bs)[k] = v;
  return { months: Array.from({ length: n }, (_, i) => `2026-${String(i + 1).padStart(2, "0")}-01`), pl, bs, cf: {}, funded: Array(n).fill(0), repaid: Array(n).fill(0), distributions: Array(n).fill(0), members: {} };
}

describe("ratios", () => {
  it("annualizes yield, cost, NIM, efficiency and ROE on average balances", () => {
    const n = 2;
    const s = derive(ledger(n, {
      [key("revenue", "Interest income — loans")]: [10_000, 10_000],
      [key("revenue", "Origination points")]: [2_000, 2_000],
      [key("cost_of_revenue", "Line of credit interest")]: [3_000, 3_000],
      [key("opex", "Payroll & benefits")]: [4_500, 4_500],
      [key("assets", "Notes receivable — loans")]: [1_000_000, 1_000_000],
      [key("liabilities", "Line of credit")]: [400_000, 400_000],
      [key("equity", "Members' equity")]: [600_000, 600_000],
    }));
    const r = ratios(s, [1]);
    expect(r.yield).toBeCloseTo(0.12);
    expect(r.cost).toBeCloseTo(0.09);
    expect(r.nim).toBeCloseTo(0.084);
    expect(r.efficiency).toBeCloseTo(4_500 / 9_000);
    expect(r.roe).toBeCloseTo((4_500 / 600_000) * 12);
  });
  it("capacity adds cash above the minimum to undrawn line", () => {
    const s = derive(ledger(1, { [key("assets", "Cash & equivalents")]: [900_000], [key("liabilities", "Line of credit")]: [1_000_000] }));
    expect(capacity(s, 0, 750_000, 4_000_000)).toEqual({ cashAbove: 150_000, locRoom: 3_000_000, total: 3_150_000 });
  });
  it("rolling sums start once k months exist", () => {
    expect(rolling([1, 2, 3, 4], 3)).toEqual([null, null, 6, 9]);
  });
});

describe("netIncomeDrivers", () => {
  it("explains the month-over-month change by line, signed for net income", () => {
    const l = ledger(2, {
      [key("revenue", "Interest income — loans")]: [10_000, 12_000],
      [key("opex", "Legal & professional")]: [1_000, 4_000],
      [key("opex", "Marketing")]: [500, 400],
    });
    const d = netIncomeDrivers(l, 1, 0, 2);
    expect(d.prior).toBe(8_500);
    expect(d.now).toBe(7_600);
    expect(d.drivers).toEqual([{ label: "Legal & professional", v: -3_000 }, { label: "Interest income — loans", v: 2_000 }, { label: "Everything else", v: 100 }]);
  });
});

describe("portfolio", () => {
  it("measures the book, concentration, new loans and payoffs", () => {
    const series = [loan("1", [0, 100, 100]), loan("2", [50, 50, 0]), loan("3", [0, 0, 300]), acct({ accountId: "x", v: [5, 5, 5], group: "assets", line: "Cash & equivalents" })];
    const p = portfolio(series, 2);
    expect(p.loans.map((l) => l.accountId)).toEqual(["3", "1"]);
    expect(p.book).toBe(400);
    expect(p.top10).toBeCloseTo(1);
    expect(p.hhi).toBeCloseTo(0.75 ** 2 + 0.25 ** 2);
    expect(p.count).toEqual([1, 2, 2]);
    expect(p.newLoans).toEqual([0, 1, 1]);
    expect(p.payoffs).toEqual([0, 0, 1]);
    expect(p.loans.find((l) => l.accountId === "1")).toMatchObject({ ageMonths: 2, agePlus: false });
  });
  it("treats a month where most loans close and reopen as a reshuffle", () => {
    const series = [loan("a", [10, 10, 0, 0]), loan("b", [10, 10, 0, 0]), loan("c", [10, 10, 10, 10]), loan("a2", [0, 0, 10, 10]), loan("b2", [0, 0, 10, 10])];
    const p = portfolio(series, 3);
    expect(p.reshuffles).toEqual([2]);
    expect(p.newLoans[2]).toBe(0);
    expect(p.payoffs[2]).toBe(0);
    expect(p.loans.find((l) => l.accountId === "a2")).toMatchObject({ ageMonths: 2, agePlus: true });
  });
  it("leaves out intercompany loans", () => {
    expect(portfolio([{ ...loan("1", [100]), ic: true }], 0).loans).toHaveLength(0);
  });
  it("buckets with open-ended last bucket", () => {
    expect(histogram([1, 5, 10, 50], (x) => x, [5, 20])).toEqual([1, 2, 1]);
  });
});

describe("capital", () => {
  const eq = (id: string, path: string, v: number[]) => acct({ entity: "fund", accountId: id, name: path.split(":").at(-1), path, group: "equity", line: "Members' equity", v });
  const series = [
    eq("1", "Paid In Capital:Class A Equity (10% Pref):Investor One", [100, 150]),
    eq("2", "Paid In Capital:Class A Equity (10% Pref):Investor Two", [200, 180]),
    eq("3", "Paid In Capital:Class B Equity (8.5% Pref):Investor Three", [300, 300]),
    eq("4", "Retained Earnings", [40, 40]),
    acct({ entity: "fund", accountId: "p", st: "PL", path: "Preferred Return Distributions:Pref Return - Paid", v: [3, 4] }),
  ];
  it("groups investors by class and parses the preferred rate", () => {
    const c = equityClasses(series);
    expect(c.map((x) => [x.name, x.rate, x.v[1], x.investors.length])).toEqual([
      ["Class A Equity (10% Pref)", 0.1, 330, 2],
      ["Class B Equity (8.5% Pref)", 0.085, 300, 1],
      ["Retained earnings", null, 40, 0],
    ]);
  });
  it("splits capital raised and returned", () => {
    expect(capitalFlows(equityClasses(series))).toEqual({ raised: [0, 50], returned: [0, -20] });
  });
  it("finds preferred return expense", () => {
    expect(prefExpense(series, 2)).toEqual([3, 4]);
  });
});

describe("REO", () => {
  const reo = (id: string, path: string, v: number[], entity: Acct["entity"] = "resources") => acct({ entity, accountId: id, name: path.split(":").at(-1), path, type: "Fixed Asset", subtype: "Buildings", group: "assets", line: "Other assets", v });
  const cost = (id: string, path: string, v: number[], type = "Other Expense") => acct({ entity: "resources", accountId: id, name: path.split(":").at(-1), path, type, st: "PL", v });
  it("keys addresses by number and street word", () => {
    expect(addressKey("REO - 12 N Sample Ave")).toEqual(["12", "sample"]);
    expect(addressKey("Real Estate Owned")).toBeNull();
  });
  it("tracks held and sold properties, time held and holding costs by address", () => {
    const series = [
      reo("a", "Real Estate Owned:12 N Sample Ave", [0, 100, 100, 100]),
      reo("a2", "Real Estate Owned:12 N Sample Ave:Improvements", [0, 0, 20, 20]),
      reo("b", "Real Estate Owned:9 Example Rd", [50, 50, 0, 0]),
      reo("c", "34 Test Blvd", [70, 70, 70, 70], "fund"),
      cost("x", "REO Holding Costs:REO - 12 N Sample Ave", [0, 5, 5, 5]),
      cost("y", "REO Holding Costs:REO - 9 Example Rd", [2, 2, 0, 0]),
      cost("z", "REO Holding Costs:General", [1, 1, 1, 1]),
      cost("w", "Utilities", [9, 9, 9, 9], "Expense"),
    ];
    const { props, unassigned } = reoProperties(series, 3);
    const by = Object.fromEntries(props.map((p) => [p.name, p]));
    expect(Object.keys(by)).toEqual(["34 Test Blvd", "12 N Sample Ave", "9 Example Rd"]);
    expect(by["12 N Sample Ave"]).toMatchObject({ status: "Held", acquired: 1, monthsHeld: 3, sincePlus: false });
    expect(by["12 N Sample Ave"].basis[3]).toBe(120);
    expect(by["12 N Sample Ave"].costs).toEqual([0, 5, 5, 5]);
    expect(by["9 Example Rd"]).toMatchObject({ status: "Sold", sold: 2, monthsHeld: 2, sincePlus: true });
    expect(by["34 Test Blvd"]).toMatchObject({ entity: "fund", monthsHeld: 4, sincePlus: true });
    expect(unassigned).toEqual([1, 1, 1, 1]);
  });
  it("keeps a company's own REO, marks moves between companies and finds the loan it came from", () => {
    const loan = (id: string, path: string, v: number[], entity: Acct["entity"]) => acct({ entity, accountId: id, name: path.split(":").at(-1), path, type: "Other Current Asset", group: "assets", line: "Notes receivable — loans", v });
    const series = [
      loan("l1", "Loans Receivable:34 Test Blvd", [80, 80, 0, 0, 0], "reit"),
      reo("f1", "34 Test Blvd", [0, 0, 70, 70, 70], "fund"),
      loan("l2", "Notes Receivable:56 Mock St", [0, 90, 0, 0, 0], "fund"),
      reo("f2", "Real Estate Owned:56 Mock St", [0, 0, 90, 0, 0], "fund"),
      reo("r2", "Real Estate Owned:56 Mock St", [0, 0, 0, 90, 90], "resources"),
      loan("l3", "Notes Receivable:78 Fake Ln", [60, 0, 0, 0, 0], "fund"),
      reo("r3", "Real Estate Owned:78 Fake Ln", [0, 0, 0, 0, 55], "resources"),
    ];
    const { props } = reoProperties(series, 4);
    const at = (e: string, n: string) => props.find((p) => p.entity === e && p.name.endsWith(n))!;
    expect(at("fund", "34 Test Blvd")).toMatchObject({ status: "Held", transferredTo: null, fromLoan: { entity: "reit", lenders: ["reit"], first: 0, last: 1, sincePlus: true } });
    expect(at("fund", "56 Mock St")).toMatchObject({ status: "Transferred", transferredTo: "resources", fromLoan: { entity: "fund", last: 1 } });
    expect(at("resources", "56 Mock St")).toMatchObject({ status: "Held", acquired: 3 });
    // A note that moved from the Fund to the REIT before foreclosure shows both lenders.
    const chain = reoProperties([
      loan("n1", "Notes Receivable:90 Demo Ct", [40, 40, 40, 0, 0, 0], "fund"),
      loan("n2", "Loans Receivable:90 Demo Ct", [0, 0, 40, 40, 0, 0], "reit"),
      reo("r9", "Real Estate Owned:90 Demo Ct", [0, 0, 0, 0, 40, 40]),
    ], 5).props[0];
    expect(chain.fromLoan).toMatchObject({ entity: "reit", lenders: ["fund", "reit"], first: 0, last: 3, sincePlus: true });
    // A loan that ended long before the property came on the books isn't its origin.
    expect(at("resources", "78 Fake Ln").fromLoan).toBeNull();
    expect(props.map((p) => p.status)).toEqual(["Held", "Held", "Held", "Transferred"]);
  });
  it("labels postings on the REO parent account as unallocated", () => {
    const { props } = reoProperties([reo("p", "Real Estate Owned", [10, 0])], 1);
    expect(props[0].name).toBe("Real Estate Owned (unallocated)");
  });
});
