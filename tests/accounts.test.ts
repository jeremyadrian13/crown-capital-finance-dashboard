import { describe, expect, it } from "vitest";
import { checkNetIncome, DASHBOARD_GROUPS, isValidLine, suggestMapping } from "@/lib/accounts";

const facts = [
  { accountId: "1", section: "Income", periodStart: "2026-11-01", amount: 1000 },
  { accountId: "2", section: "Expenses", periodStart: "2026-11-01", amount: 300 },
  { accountId: "3", section: "OtherExpenses", periodStart: "2026-11-01", amount: 50 },
];
const qbo = new Map([["2026-11-01", 650]]);

describe("checkNetIncome", () => {
  it("ties with no mapping, listing unmapped accounts", () => {
    const r = checkNetIncome(facts, qbo, new Map());
    expect(r.ok).toBe(true);
    expect(r.unmapped).toEqual(["1", "2", "3"]);
  });

  it("ties with a correct mapping", () => {
    const maps = new Map([
      ["1", { group: "revenue", sign: 1 }],
      ["2", { group: "opex", sign: 1 }],
      ["3", { group: "other_expense", sign: 1 }],
    ]);
    const r = checkNetIncome(facts, qbo, maps);
    expect(r).toMatchObject({ ok: true, unmapped: [] });
  });

  it.each([
    ["expense mapped to revenue", "2", { group: "revenue", sign: 1 }, 600],
    ["income mapped to the balance sheet", "1", { group: "assets", sign: 1 }, 1000],
    ["flipped sign", "3", { group: "other_expense", sign: -1 }, 100],
  ])("catches %s", (_label, id, entry, diff) => {
    const r = checkNetIncome(facts, qbo, new Map([[id, entry]]));
    expect(r.ok).toBe(false);
    expect(Math.abs(r.months[0].diff)).toBe(diff);
  });

  it("flags a month QBO reports but no facts explain", () => {
    const r = checkNetIncome([], new Map([["2026-10-01", 12.34]]), new Map());
    expect(r.ok).toBe(false);
  });
});

describe("suggestMapping", () => {
  it("suggests valid lines", () => {
    const cases = [
      { name: "Checking", accountType: "Bank" },
      { name: "Notes Receivable", accountType: "Other Current Asset" },
      { name: "Line of Credit", accountType: "Long Term Liability" },
      { name: "Points Income", accountType: "Income" },
      { name: "Interest Expense - LOC", accountType: "Cost of Goods Sold" },
      { name: "Legal & Professional Fees", accountType: "Expense" },
      { name: "Interest Earned", accountType: "Other Income" },
      { name: "Retained Earnings", accountType: "Equity" },
    ];
    for (const c of cases) {
      const s = suggestMapping({ ...c, accountSubtype: null });
      expect(s, c.name).not.toBeNull();
      expect(isValidLine(s!.group, s!.line), `${c.name} → ${s!.group}/${s!.line}`).toBe(true);
    }
    expect(suggestMapping({ name: "Line of Credit", accountType: "Long Term Liability", accountSubtype: null })?.line).toBe("Line of credit");
    expect(suggestMapping({ name: "x", accountType: null, accountSubtype: null })).toBeNull();
  });

  it("has unique group keys", () => {
    expect(new Set(DASHBOARD_GROUPS.map((g) => g.key)).size).toBe(DASHBOARD_GROUPS.length);
  });
});
