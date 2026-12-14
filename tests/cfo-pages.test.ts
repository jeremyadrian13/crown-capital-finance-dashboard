// Renders the CFO tabs on a made-up company (the repository is public) to catch
// runtime errors in the populated layouts that the sandbox companies don't reach.
import { describe, expect, it, vi } from "vitest";
import { renderToString } from "react-dom/server";
import { DASHBOARD_GROUPS } from "@/lib/accounts";
import { derive, key, type Ledger } from "@/lib/fin/model";
import type { Acct } from "@/lib/fin/cfo";

const N = 14;
const months = Array.from({ length: N }, (_, i) => { const d = new Date(Date.UTC(2025, 10 + i, 1)); return d.toISOString().slice(0, 10); });
const ramp = (a: number, b: number) => Array.from({ length: N }, (_, i) => a + ((b - a) * i) / (N - 1));

function ledger(set: Record<string, number[]>): Ledger {
  const pl: Record<string, number[]> = {}, bs: Record<string, number[]> = {};
  for (const g of DASHBOARD_GROUPS) for (const l of g.lines) (g.statement === "PL" ? pl : bs)[key(g.key, l)] = Array(N).fill(0);
  for (const [k, v] of Object.entries(set)) (k in pl ? pl : bs)[k] = v;
  return { months, pl, bs, cf: { OperatingActivities: ramp(5_000, 9_000) }, funded: ramp(100_000, 200_000), repaid: ramp(80_000, 150_000), distributions: Array(N).fill(0), members: { [key("opex", "Other")]: ["OT1", "OT2"] } };
}

const l = ledger({
  [key("revenue", "Interest income — loans")]: ramp(90_000, 110_000),
  [key("revenue", "Origination points")]: ramp(10_000, 14_000),
  [key("cost_of_revenue", "Investor note interest")]: ramp(40_000, 45_000),
  [key("cost_of_revenue", "Line of credit interest")]: ramp(5_000, 7_000),
  [key("opex", "Payroll & benefits")]: ramp(20_000, 22_000),
  [key("opex", "Other")]: ramp(3_000, 9_000),
  [key("assets", "Cash & equivalents")]: ramp(1_500_000, 2_000_000),
  [key("assets", "Notes receivable — loans")]: ramp(9_000_000, 10_000_000),
  [key("liabilities", "Line of credit")]: ramp(700_000, 900_000),
  [key("equity", "Members' equity")]: ramp(9_800_000, 11_100_000),
});
const s = derive(l);

const a = (o: Partial<Acct> & { accountId: string; v: number[] }): Acct => ({ entity: "fund", name: o.accountId, path: o.accountId, type: null, subtype: null, st: "BS", group: null, line: null, ic: false, ...o });
const series: Acct[] = [
  ...Array.from({ length: 14 }, (_, k) => a({ accountId: `L${k}`, name: `${100 + k} Example St`, path: `Loans Receivable:${100 + k} Example St`, group: "assets", line: "Notes receivable — loans", v: months.map((_, i) => (i >= k % 5 ? 400_000 + k * 50_000 : 0)) })),
  ...Array.from({ length: 6 }, (_, k) => a({ accountId: `E${k}`, name: `Investor ${k}`, path: `Paid In Capital:Class ${k % 2 ? "B" : "A"} Equity (${k % 2 ? 9 : 10}% Pref):Investor ${k}`, group: "equity", line: "Members' equity", v: ramp(1_000_000 + k * 100_000, 1_200_000 + k * 100_000) })),
  a({ accountId: "RE", name: "Retained Earnings", path: "Retained Earnings", group: "equity", line: "Members' equity", v: ramp(500_000, 600_000) }),
  a({ accountId: "P", st: "PL", path: "Preferred Return Distributions:Pref Return - Paid", type: "Expense", subtype: "InterestPaid", v: ramp(40_000, 45_000) }),
  a({ accountId: "R1", entity: "resources", path: "Real Estate Owned:12 N Sample Ave", name: "12 N Sample Ave", type: "Fixed Asset", subtype: "Buildings", group: "assets", line: "Other assets", v: months.map((_, i) => (i >= 3 ? 250_000 : 0)) }),
  a({ accountId: "F1", entity: "fund", path: "Real Estate Owned:44 Placeholder Ln", name: "44 Placeholder Ln", type: "Fixed Asset", subtype: "Buildings", group: "assets", line: "Other assets", v: months.map((_, i) => (i >= 5 ? 310_000 : 0)) }),
  a({ accountId: "R1I", entity: "resources", path: "Real Estate Owned:12 N Sample Ave:REO Capital Improvements", name: "REO Capital Improvements", type: "Fixed Asset", subtype: "Buildings", group: "assets", line: "Other assets", v: months.map((_, i) => (i >= 4 ? 20_000 : 0)) }),
  a({ accountId: "R2", entity: "resources", path: "Real Estate Owned:9 Example Rd", name: "9 Example Rd", type: "Fixed Asset", subtype: "Buildings", group: "assets", line: "Other assets", v: months.map((_, i) => (i < 8 ? 180_000 : 0)) }),
  a({ accountId: "R3", path: "34 Test Blvd", name: "34 Test Blvd", type: "Fixed Asset", subtype: "Buildings", group: "assets", line: "Other assets", v: Array(N).fill(300_000) }),
  a({ accountId: "IC1", st: "PL", path: "Example Sister Co Management Fee", type: "Income", ic: true, v: ramp(2_345, 2_678) }),
  a({ accountId: "OT1", st: "PL", name: "Education and Training", path: "Education and Training", type: "Expense", v: ramp(1_000, 4_000) }),
  a({ accountId: "OT2", st: "PL", name: "Example Gift Expense", path: "Example Gift Expense", type: "Expense", v: ramp(100, 200) }),
  a({ accountId: "C1", entity: "resources", st: "PL", path: "REO Holding Costs:REO - 12 N Sample Ave", type: "Other Expense", v: months.map((_, i) => (i >= 3 ? 1_200 : 0)) }),
];

const entity = (e: "fund" | "resources" | "reit") => ({
  entity: e, realmId: "x", companyName: `Example ${e}`, runId: 1, syncedAt: new Date(), ledger: l, ledgerNoIc: l, qboNi: new Map(), bsTotals: [], accounts: [],
  unmappedWithActivity: 0, mappedNiOk: true, aging: [], openItems: [{ entity: e, kind: "Invoice", txnId: "1", docNumber: "1", party: "Example", dueDate: months[N - 1], balance: 5_000, memo: null }],
  vendors: [], bookCloseDate: null, inputs: { loc_limit: null, min_cash: null }, plYtd: new Map(), series: [],
});
const fin = {
  scope: "all", label: "Consolidated", today: "2026-12-15", months, asOf: N - 2, ledger: l, s, entities: [entity("fund"), entity("resources")],
  missing: [], lastSync: null, stale: false, series,
};

vi.mock("@/lib/inputs", async (orig) => ({ ...(await orig<typeof import("@/lib/inputs")>()), loadSalePrices: async () => [{ address: "44 Placeholder Lane", price: 400_000, note: "Owner financed" }, { address: "12 N Sample Ave", price: null, note: "Rented until the lease ends" }], loadUncollected: async () => [{ address: "44 Placeholder Ln", amount: 12_345.67, payoff: "2026-06-01" }] }));
vi.mock("@/lib/fin/load", () => ({ currentScope: async () => "all", loadFin: async () => fin }));
vi.mock("@/lib/fin/owner-load", async () => {
  const { ownerComp, partnerDistributions, fundCapital } = await import("@/lib/fin/owner");
  const owners = ["Alex Q Sample", "Bea Example"];
  const gl = months.flatMap((mo, i) => [
    { txn: `P${i}a`, date: mo, account: "Payroll expenses:Wages", accountType: "Expense", party: owners[0], amount: 8_765.43 },
    { txn: `P${i}b`, date: mo, account: "Payroll expenses:Wages", accountType: "Expense", party: owners[1], amount: 8_765.43 },
    ...[["Car", 111.11], ["Rent", 222.22]].map(([account, amount]) => ({ txn: `R${i}`, date: mo, account: account as string, accountType: "Expense", party: null, amount: amount as number })),
    { txn: `D${i}`, date: mo, account: "Partner distributions", accountType: "Equity", party: null, memo: i % 2 ? "A Sample" : "B Example", amount: -12_345 },
    { txn: `F${i}`, date: mo, account: "Paid In Capital:Class A:Alex Sample", accountType: "Equity", txnType: "Deposit", party: null, amount: 23_456 },
  ]);
  const bal = { ...series[0], accountId: "CAP", path: "Paid In Capital:Class A:Alex Sample", type: "Equity", v: ramp(100_000, 300_000) };
  return {
    OWNER_ENTITY: "resources", INVESTOR_ENTITY: "fund",
    loadOwnerComp: async () => ({ f: fin, owners, split: [{ account: "Car", amount: 111.11 }, { account: "Rent", amount: 222.22 }], comp: ownerComp(months, s.ni, gl, owners, [{ account: "Car", amount: 111.11 }, { account: "Rent", amount: 222.22 }]), dists: partnerDistributions(gl, owners), fund: fin, capital: fundCapital(gl, owners), balances: [[bal], []] }),
  };
});

const pages = {
  executive: () => import("@/app/(dash)/executive/page"),
  decisions: () => import("@/app/(dash)/decisions/page"),
  portfolio: () => import("@/app/(dash)/portfolio/page"),
  capital: () => import("@/app/(dash)/capital/page"),
  reo: () => import("@/app/(dash)/reo/page"),
  pnl: () => import("@/app/(dash)/pnl/page"),
  balance: () => import("@/app/(dash)/balance/page"),
  expenses: () => import("@/app/(dash)/expenses/page"),
  "owner-comp": () => import("@/app/(dash)/owner-comp/page"),
};

describe("CFO tabs render with data", () => {
  for (const [name, load] of Object.entries(pages)) {
    it(name, async () => {
      const Page = (await load()).default as (p: { searchParams: Promise<Record<string, string>> }) => Promise<React.ReactElement>;
      const html = renderToString(await Page({ searchParams: Promise.resolve({}) }));
      expect(html).not.toMatch(/NaN|undefined|Infinity/);
      expect(html.length).toBeGreaterThan(2_000);
    });
  }
  it("shows what each tab is about", async () => {
    const html = (n: keyof typeof pages) => load(n);
    const load = async (n: keyof typeof pages) => renderToString(await ((await pages[n]()).default as (p: { searchParams: Promise<Record<string, string>> }) => Promise<React.ReactElement>)({ searchParams: Promise.resolve({}) }));
    expect(await html("portfolio")).toContain("14 loans");
    expect(await html("capital")).toContain("6 investors");
    expect(await html("reo")).toMatch(/3 REO properties held/);
    expect(await html("reo")).toContain("Income Fund properties");
    expect(await html("reo")).toContain("Anticipated sale price");
    expect(await html("reo")).toContain("400,000");
    expect(await html("reo")).toContain("90,000");
    expect(await html("reo")).toContain("Uncollected at foreclosure");
    expect(await html("reo")).toContain("12,346");
    expect(await html("reo")).toContain("Owner financed");
    expect(await html("reo")).toContain("P/L on dollars allocated");
    const co = renderToString(await ((await pages.reo()).default as (p: { searchParams: Promise<Record<string, string>> }) => Promise<React.ReactElement>)({ searchParams: Promise.resolve({ co: "resources" }) }));
    expect(co).toContain("Crown Capital properties");
    expect(co).toContain("Money put in");
    expect(co).toContain("Rented until the lease ends");
    const row = co.slice(co.indexOf("Crown Capital properties")).match(/12 N Sample Ave<\/td>.*?<\/tr>/)?.[0] ?? ""; expect(row).toContain('<td>250,000</td><td title="Capital improvements 20,000 + holding costs 12,000">32,000</td>'); // 270,000 basis: 250,000 purchase + 20,000 improvements
    expect(co).toContain("12 N Sample Ave");
    expect(co).not.toContain("<h2>Income Fund properties</h2>");
    expect(await html("reo")).toContain("12 N Sample Ave");
    expect(await html("reo")).toContain("Came from");
    expect(await html("decisions")).toContain("available to lend today");
    expect(await html("pnl")).toContain("How the companies combine");
    expect(await html("pnl")).not.toContain("Intercompany accounts removed");
    // P&L and Balance Sheet default to this year through the month in progress, with a date range picker.
    const pnl = await html("pnl");
    expect(pnl).toContain("Jan 26 – Dec 26 to date");
    expect(pnl).toMatch(/<th>Jan 26<\/th>.*<th class="mtd">Dec 26 to date<\/th><th>Total<\/th><th>Prior year<\/th>/);
    expect(pnl).toContain('name="from"');
    expect(pnl).toContain('href="/pnl?u=pct"');
    const custom = renderToString(await ((await pages.pnl()).default as (p: { searchParams: Promise<Record<string, string>> }) => Promise<React.ReactElement>)({ searchParams: Promise.resolve({ from: "2026-03", to: "2026-05", u: "pct" }) }));
    expect(custom).toMatch(/<th>Mar 26<\/th><th>Apr 26<\/th><th>May 26<\/th><th>Total<\/th>/);
    expect(custom).toContain('href="/pnl?from=2026-03&amp;to=2026-05"');
    const bal = await html("balance");
    expect(bal).toMatch(/<th>Dec 25<\/th><th>Jan 26<\/th>.*<th class="mtd">Dec 26 to date<\/th><th>Change<\/th>/);
    expect(bal).not.toContain("Funding structure");
    expect(bal).not.toContain("Investor-funded share");
    expect(bal).not.toContain("Investor notes fund");
    // Expenses: the catch-all Other is split by QuickBooks account.
    const ex = await html("expenses");
    // Expenses splits every Other account; the P&L only breaks out Education and Training and Default Expense.
    expect(ex).toMatch(/<div>Education and Training(<span|<\/div>)/);
    expect(ex).toContain("Other: Example Gift Expense");
    expect(ex).toContain("Other (unassigned)");
    expect(pnl).toContain('<td class="i">Education and Training</td>');
    expect(pnl).toContain('<td class="i">Other</td>');
    expect(pnl).not.toContain("Default Expense");
    expect(pnl).not.toContain("Example Gift Expense");
    const oc = await html("owner-comp");
    expect(oc).toContain("Alex Sample: ");
    expect(oc).toContain("Partner distributions from");
    expect(oc).toContain("paid in by");
    expect(oc).toContain('href="/owner-comp?o=bea-example"');
    const Page = (await pages["owner-comp"]()).default as (p: { searchParams: Promise<Record<string, string>> }) => Promise<React.ReactElement>;
    const bea = renderToString(await Page({ searchParams: Promise.resolve({ o: "bea-example" }) }));
    expect(bea).toContain("Bea Example: ");
    expect(bea).toMatch(/No capital account named for (<!-- -->)?Bea Example/);
  });
});
