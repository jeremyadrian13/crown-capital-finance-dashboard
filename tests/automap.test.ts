import { describe, expect, it } from "vitest";
import { resolveMaps, suggestMapping, withAutoMaps } from "@/lib/accounts";
import { detectIntercompany, type IcEntity } from "@/lib/intercompany";

const s = (name: string, accountType: string, accountSubtype: string | null = null, fullyQualifiedName?: string) =>
  suggestMapping({ name, accountType, accountSubtype, fullyQualifiedName });

describe("suggestMapping uses detail types and parent names", () => {
  it("maps mortgage-loan sub-accounts named by address to notes receivable", () => {
    expect(s("123 Example St", "Other Current Asset", "Investment_MortgageRealEstateLoans", "Loans Receivable:123 Example St")?.line).toBe("Notes receivable — loans");
    expect(s("Investment in Example Borrower LLC", "Other Current Asset", "OtherCurrentAssets", "Notes Receivable:Investment in Example Borrower LLC")?.line).toBe("Notes receivable — loans");
  });
  it("leaves REO and investments in other assets", () => {
    expect(s("456 Sample Ave", "Fixed Asset", "Buildings", "Real Estate Owned:456 Sample Ave")?.line).toBe("Other assets");
    expect(s("Investment in Sub REIT", "Other Asset", "OtherLongTermAssets")?.line).toBe("Other assets");
  });
  it("puts interest paid and preferred returns in cost of revenue", () => {
    expect(s("Interest Expense", "Expense", "InterestPaid")).toEqual({ group: "cost_of_revenue", line: "Line of credit interest" });
    expect(s("Investor Note Interest", "Expense", "InterestPaid")?.line).toBe("Investor note interest");
    expect(s("Pref Return - CASH OUT", "Expense", "InterestPaid", "Preferred Return Distributions:Pref Return - CASH OUT")?.group).toBe("cost_of_revenue");
    expect(s("LOC Interest", "Expense", "InterestPaid")?.line).toBe("Line of credit interest");
    expect(s("Commissions & Fees", "Expense", "OfficeGeneralAdministrativeExpenses")?.line).toBe("Broker commissions");
  });
  it("reads expense detail types", () => {
    expect(s("Airfare", "Expense", "Travel", "Travel:Airfare")?.line).toBe("Travel & meals");
    expect(s("Vehicle", "Expense", "Auto")?.line).toBe("Travel & meals");
    expect(s("County Filing Fees", "Expense", "LegalProfessionalFees")?.line).toBe("Legal & professional");
    expect(s("Officer salary", "Expense", "PayrollExpenses", "Payroll expenses:Officer salary")?.line).toBe("Payroll & benefits");
    expect(s("Supplies", "Expense", "SuppliesMaterials")?.line).toBe("Rent & office");
    expect(s("Default Expense", "Expense", "OtherBusinessExpenses")?.line).toBe("Other");
  });
  it("sorts lender fee income", () => {
    expect(s("Draw Fee", "Income", "ServiceFeeIncome")?.line).toBe("Processing & doc fees");
    expect(s("NSF Fee", "Income", "ServiceFeeIncome")?.line).toBe("Late & default fees");
    expect(s("Management Fee", "Income", "ServiceFeeIncome")?.line).toBe("Other revenue");
    expect(s("Extension Fee", "Income", "ServiceFeeIncome")?.line).toBe("Extension fees");
    expect(s("Interest Revenue", "Income", "ServiceFeeIncome")?.line).toBe("Interest income — loans");
    expect(s("Default Interest", "Income", "ServiceFeeIncome")?.line).toBe("Late & default fees");
    expect(s("Services", "Income", "ServiceFeeIncome")?.line).toBe("Other revenue");
    expect(s("Bank Interest Income", "Income", "ServiceFeeIncome")?.line).toBe("Other revenue");
  });
  it("only calls income tax income tax", () => {
    expect(s("Income tax", "Other Expense", null)?.line).toBe("Income tax");
    expect(s("Property tax", "Other Expense", null)?.line).toBe("Other expense");
  });
});

describe("withAutoMaps", () => {
  const accounts = [
    { accountId: "1", name: "Loans Receivable", accountType: "Other Current Asset", accountSubtype: null, parentAccountId: null },
    { accountId: "2", name: "123 Example St", accountType: "Other Current Asset", accountSubtype: "Investment_MortgageRealEstateLoans", parentAccountId: "1" },
    { accountId: "3", name: "Management Fee", accountType: "Expense", accountSubtype: null, parentAccountId: null },
  ];
  it("fills in only accounts without an own or inherited mapping", () => {
    const own = new Map([["1", { group: "assets", line: "Other assets", sign: 1, isIntercompany: false }]]);
    const out = withAutoMaps(accounts, resolveMaps(accounts, own), new Map([["3", "Matches REIT"]]));
    expect(out.get("2")).toMatchObject({ line: "Other assets", inheritedFrom: "1" });
    expect(out.get("2")?.auto).toBeUndefined();
    expect(out.get("3")).toMatchObject({ line: "Other", auto: true, isIntercompany: true, icReason: "Matches REIT", sign: 1 });
  });
});

describe("detectIntercompany", () => {
  const acct = (accountId: string, name: string, accountType: string) => ({ accountId, name, accountType });
  const months = ["2026-10-01", "2026-11-01"];
  const pl = (accountId: string, ...v: number[]) => v.map((amount, i) => ({ accountId, periodStart: months[i], amount }));
  const bs = (accountId: string, amount: number) => [{ accountId, periodStart: "2026-11-01", amount }];

  const fund: IcEntity = {
    entity: "fund",
    accounts: [acct("f1", "REIT Management Fee", "Income"), acct("f2", "Management Fees", "Expense"), acct("f3", "Investment in Sub REIT", "Other Asset"), acct("f4", "Office", "Expense")],
    pl: [...pl("f1", 501_234, 501_234), ...pl("f2", 250_123, 250_123), ...pl("f4", 5_000, 5_000)],
    bs: bs("f3", 12_345_678),
  };
  const reit: IcEntity = {
    entity: "reit",
    accounts: [acct("r1", "Management Fee", "Expense"), acct("r2", "Owners Equity", "Equity"), acct("r3", "Rent", "Expense")],
    pl: [...pl("r1", 501_234, 501_234), ...pl("r3", 5_000, 5_000)],
    bs: bs("r2", 12_345_678),
  };
  const resources: IcEntity = {
    entity: "resources",
    accounts: [acct("c1", "Management Fee", "Income"), acct("c2", "Investment in Crown Capital Income Fund, LP", "Other Current Asset"), acct("c3", "Consulting", "Income")],
    pl: [...pl("c1", 250_123, 250_123), ...pl("c3", 5_000, 5_000)],
    bs: bs("c2", 1_234_567),
  };

  it("pairs exact opposite-side matches and names of sister companies", () => {
    const out = detectIntercompany([fund, reit, resources]);
    expect([...out.get("fund")!.keys()].sort()).toEqual(["f1", "f2", "f3"]);
    expect([...out.get("reit")!.keys()].sort()).toEqual(["r1", "r2"]);
    expect([...out.get("resources")!.keys()].sort()).toEqual(["c1", "c2"]);
    expect(out.get("reit")!.get("r1")).toBe("Matches Income Fund LP · REIT Management Fee ($1,002,468)");
    expect(out.get("resources")!.get("c2")).toBe("Name refers to Income Fund LP");
  });

  it("ignores small amounts and ambiguous matches", () => {
    // $10,000 office, rent and consulting totals match each other three ways, so none is flagged.
    const out = detectIntercompany([fund, reit, resources]);
    expect(out.get("fund")!.has("f4")).toBe(false);
    expect(out.get("reit")!.has("r3")).toBe(false);
    expect(out.get("resources")!.has("c3")).toBe(false);
    const tiny: IcEntity = { entity: "reit", accounts: [acct("t", "Fee", "Expense")], pl: pl("t", 400, 400), bs: [] };
    const tinyIn: IcEntity = { entity: "fund", accounts: [acct("u", "Fee income", "Income")], pl: pl("u", 400, 400), bs: [] };
    expect(detectIntercompany([tiny, tinyIn]).get("reit")!.size).toBe(0);
  });

  it("skips bank accounts named for a sister company and whole-thousand matches", () => {
    const f: IcEntity = { entity: "fund", accounts: [acct("b", "Crown Capital Resources LLC (0000)", "Bank"), acct("e", "Investor capital", "Equity")], pl: [], bs: bs("e", 2_000_000) };
    const r: IcEntity = { entity: "reit", accounts: [acct("l", "789 Test Rd", "Other Current Asset")], pl: [], bs: bs("l", 2_000_000) };
    const c: IcEntity = { entity: "resources", accounts: [], pl: [], bs: bs("x", 0) };
    const out = detectIntercompany([f, r, c]);
    expect(out.get("fund")!.size).toBe(0);
    expect(out.get("reit")!.size).toBe(0);
  });

  it("only compares months every entity has", () => {
    const a: IcEntity = { entity: "fund", accounts: [acct("a", "Fee income", "Income")], pl: pl("a", 2_017, 3_045), bs: [] };
    const b: IcEntity = { entity: "reit", accounts: [acct("b", "Fee", "Expense")], pl: [{ accountId: "b", periodStart: "2026-11-01", amount: 3_045 }], bs: [] };
    expect(detectIntercompany([a, b]).get("fund")!.get("a")).toMatch(/^Matches REIT LLC/);
  });
});
