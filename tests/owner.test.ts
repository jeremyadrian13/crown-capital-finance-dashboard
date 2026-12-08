import { describe, expect, it } from "vitest";
import { byMonth, fundCapital, namesOwner, ownerSlug, pickOwner, ownerComp, parseOwnerNames, parseSplit, partnerDistributions, reimbursements, type GlRow } from "@/lib/fin/owner";

const months = ["2026-01-01", "2026-02-01", "2026-03-01"];
const owners = ["Alex Q Sample", "Bea Example"];
let n = 0;
const row = (o: Partial<GlRow> & { account: string; amount: number; date: string }): GlRow => ({ txn: `T:${++n}`, accountType: "Expense", party: null, ...o });
const SPLIT = [{ account: "Car", amount: 111.11 }, { account: "Rent", amount: 222.22 }, { account: "Phone", amount: 33.33 }];
const split = (txn: string, date: string, amounts = [111.11, 222.22, 33.33]) => [
  row({ txn, date, account: "Car", amount: amounts[0] }),
  row({ txn, date, account: "Office:Rent", amount: amounts[1] }),
  row({ txn, date, account: "Phone", amount: amounts[2] }),
];

describe("owner compensation", () => {
  it("finds only transactions split exactly as set up", () => {
    const rows = [...split("E:1", "2026-01-09"), ...split("E:2", "2026-01-23"), ...split("E:3", "2026-02-06", [111.11, 222.22, 30]),
      row({ txn: "E:4", date: "2026-02-10", account: "Rent", amount: 222.22 }),
      ...split("E:5", "2026-02-11").map((x) => (x.account === "Office:Rent" ? { ...x, account: "Rental expense" } : x))];
    expect(reimbursements(rows, SPLIT).map((r) => r.txn)).toEqual(["E:1", "E:2"]);
    expect(reimbursements(rows, [])).toEqual([]);
  });
  it("reads the split from the settings box", () => {
    expect(parseSplit("Car: 111.11\nOffice Rent 2,222\n\nPhone=$33")).toEqual([{ account: "Car", amount: 111.11 }, { account: "Office Rent", amount: 2_222 }, { account: "Phone", amount: 33 }]);
    expect(() => parseSplit("Car")).toThrow(/should look like/);
  });
  it("adds owners' wages and reimbursements back to net income and splits it", () => {
    const rows = [
      row({ date: "2026-01-15", account: "Payroll expenses:Wages", party: "Alex Q Sample", amount: 4_321.5 }),
      row({ date: "2026-01-15", account: "Payroll expenses:Wages", party: "Bea Example", amount: 4_321.5 }),
      row({ date: "2026-01-15", account: "Payroll expenses:Wages", party: "Staff Person", amount: 3_000 }),
      row({ date: "2026-01-15", account: "Payroll expenses:Taxes", party: "Alex Q Sample", amount: 300 }),
      ...split("E:9", "2026-02-06"),
    ];
    const c = ownerComp(months, [10_000, 20_000, -1_000], rows, owners, SPLIT);
    expect(c.wages).toEqual([[4_321.5, 0, 0], [4_321.5, 0, 0]]);
    expect(c.reimb).toEqual([0, 366.66, 0]);
    expect(c.reimbCount).toEqual([0, 1, 0]);
    expect(c.total).toEqual([18_643, 20_366.66, -1_000]);
    expect(c.perOwner).toEqual([9_321.5, 10_183.33, -500]);
    expect(c.unmatched).toEqual([]);
    expect(ownerComp(months, [0, 0, 0], rows, ["Nobody Here"]).unmatched).toEqual(["Nobody Here"]);
  });
  it("matches owners by last name plus first name or initial", () => {
    expect(namesOwner("Alex Q Sample", "Alex Sample LOC")).toBe(true);
    expect(namesOwner("Alex Q Sample", "A Sample")).toBe(true);
    expect(namesOwner("Alex Q Sample", "Rory Sample")).toBe(false);
    expect(namesOwner("Bea Example", "12 Example Rd")).toBe(false);
    expect(namesOwner("Bea Example", "Bea Example (Second Bank)")).toBe(true);
  });
  it("goes by the line memo before the payee", () => {
    const eq = (memo: string) => row({ txn: "E:77", date: "2026-01-26", account: "Partner distributions", accountType: "Equity", party: "Alex Q Sample", memo, amount: -5_000 });
    const d = partnerDistributions([eq("Alex Sample"), eq("Bea Example")], owners);
    expect(d.map((x) => [x.owner, x.amount, x.shared])).toEqual([[0, 5_000, false], [1, 5_000, false]]);
  });
  it("attributes partner distributions by memo, then payee, splits unnamed ones evenly and flags ones paid into the Fund", () => {
    const eq = (o: Partial<GlRow> & { amount: number; date: string }) => row({ account: "Partner distributions", accountType: "Equity", ...o });
    const d = partnerDistributions([
      eq({ date: "2026-01-05", party: "Alex Q Sample", amount: -10_000 }),
      eq({ date: "2026-02-05", party: "Example Income Fund, LP", memo: "B Example", amount: -7_500 }),
      eq({ date: "2026-02-05", memo: "ACH payment", amount: -2_000 }),
      eq({ date: "2026-03-31", amount: 1_000 }),
      row({ date: "2026-01-05", account: "Deferred Distributions on NR", accountType: "Other Current Liability", amount: -99 }),
    ], owners);
    expect(d.map((x) => [x.owner, x.amount, x.intoFund, x.shared])).toEqual([
      [0, 10_000, false, false], [0, 1_000, false, true], [1, 7_500, true, false], [1, 1_000, false, true], [0, -500, false, true], [1, -500, false, true],
    ]);
    expect(byMonth(months, d.filter((x) => x.owner === 1), (x) => x.amount)).toEqual([0, 8_500, -500]);
  });
  it("tracks money in and out of each owner's Fund capital accounts", () => {
    const cap = (o: Partial<GlRow> & { account: string; amount: number; date: string }) => row({ accountType: "Equity", ...o });
    const moves = fundCapital([
      cap({ date: "2026-01-10", account: "Paid In Capital:Class A:Alex Sample", txnType: "Deposit", amount: 50_000 }),
      cap({ date: "2026-02-10", account: "Paid In Capital:Class A:Alex Sample LOC", txnType: "Expense", amount: -20_000 }),
      cap({ date: "2026-03-01", account: "Paid In Capital:Class A:Alex Sample", txnType: "Journal Entry", amount: 412.34 }),
      cap({ date: "2026-03-02", account: "Paid In Capital:Class A:Bea Example", txnType: "Deposit", party: "Example Resources, LLC", amount: 30_000 }),
      cap({ date: "2026-03-03", account: "Paid In Capital:Class A:Rory Sample", txnType: "Deposit", amount: 99_000 }),
    ], owners);
    expect(moves.map((x) => [x.owner, x.kind, x.amount, x.fromResources])).toEqual([
      [0, "In", 50_000, false], [0, "Out", -20_000, false], [0, "Journal entry", 412.34, false], [1, "In", 30_000, true],
    ]);
  });
  it("picks the owner from the link", () => {
    expect(ownerSlug("Alex Q Sample")).toBe("alex-sample");
    expect(pickOwner(owners, "bea-example")).toBe(1);
    expect(pickOwner(owners, "BEA-EXAMPLE")).toBe(1);
    expect(pickOwner(owners, "nobody")).toBe(0);
    expect(pickOwner(owners, undefined)).toBe(0);
  });
  it("reads owner names from the settings box", () => {
    expect(parseOwnerNames(" Alex Q  Sample \nBea Example, alex q sample\n")).toEqual(["Alex Q Sample", "Bea Example"]);
  });
});
