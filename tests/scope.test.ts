import { describe, expect, it, vi } from "vitest";

vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }) }));
const { isCombined, isScope, scopeKeys, scopeLabel, scopeOf } = await import("@/lib/fin/load");
const { detectIntercompany } = await import("@/lib/intercompany");

describe("company selection", () => {
  it("reads one company, all three, or a combination", () => {
    expect(scopeKeys("fund")).toEqual(["fund"]);
    expect(scopeKeys("all")).toEqual(["resources", "fund", "reit"]);
    expect(scopeKeys("fund+reit")).toEqual(["fund", "reit"]);
    expect(isCombined("fund")).toBe(false);
    expect(isCombined("resources+reit")).toBe(true);
  });
  it("builds a canonical scope from checkboxes", () => {
    expect(scopeOf(["reit", "fund"])).toBe("fund+reit");
    expect(scopeOf(["reit"])).toBe("reit");
    expect(scopeOf(["reit", "fund", "resources"])).toBe("all");
    expect(scopeOf(["nope"])).toBeNull();
  });
  it("accepts only canonical scopes from the cookie", () => {
    expect(isScope("fund+reit")).toBe(true);
    expect(isScope("reit+fund")).toBe(false);
    expect(isScope("fund+fund")).toBe(false);
    expect(isScope("fund+x")).toBe(false);
    expect(isScope("resources+fund+reit")).toBe(false);
    expect(isScope("all")).toBe(true);
  });
  it("labels combinations by company", () => {
    expect(scopeLabel("all")).toBe("Consolidated");
    expect(scopeLabel("fund+reit")).toBe("Income Fund LP + REIT LLC");
  });
  it("only finds intercompany between the companies selected", () => {
    const co = (entity: "resources" | "fund" | "reit", rows: [string, string, number][]) => ({
      entity,
      accounts: rows.map(([id, type]) => ({ accountId: id, name: `Fee ${id}`, accountType: type })),
      pl: rows.map(([id, , v]) => ({ accountId: id, periodStart: "2026-01-01", amount: v })),
      bs: [],
    });
    const reit = co("reit", [["r1", "Expense", 12_345.67]]);
    const fund = co("fund", [["f1", "Income", 12_345.67], ["f2", "Expense", 7_654.32]]);
    const res = co("resources", [["s1", "Income", 7_654.32]]);
    const all = detectIntercompany([reit, fund, res]);
    expect([...all.get("fund")!.keys()].sort()).toEqual(["f1", "f2"]);
    const two = detectIntercompany([reit, fund]);
    expect([...two.get("fund")!.keys()]).toEqual(["f1"]);
    expect([...two.get("reit")!.keys()]).toEqual(["r1"]);
  });
  it("keeps a match found across all companies when both sides are selected", async () => {
    const { subsetIntercompany, icPartner } = await import("@/lib/intercompany");
    const co = (entity: "resources" | "fund" | "reit", rows: [string, string, string, number][]) => ({
      entity,
      accounts: [...new Set(rows.map((r) => r[0]))].map((id) => ({ accountId: id, name: `Fee ${id}`, accountType: rows.find((r) => r[0] === id)![1] })),
      pl: rows.map(([id, , m, v]) => ({ accountId: id, periodStart: m, amount: v })),
      bs: [],
    });
    // The REIT only has 2026, so all three compare 2026; the pair alone would compare 2025 too.
    const reit = co("reit", [["r1", "Income", "2026-01-01", 1_111.11]]);
    const fund = co("fund", [["f2", "Expense", "2026-01-01", 7_654.32]]);
    const res = co("resources", [["s1", "Income", "2025-12-01", 333.33], ["s1", "Income", "2026-01-01", 7_654.32]]);
    fund.pl.push({ accountId: "f2", periodStart: "2025-12-01", amount: 0 });
    const out = subsetIntercompany([reit, fund, res], new Set(["resources", "fund"] as const));
    expect([...out.get("resources")!.keys()]).toEqual(["s1"]);
    expect(icPartner(out.get("resources")!.get("s1")!)).toBe("fund");
    expect(out.has("reit")).toBe(false);
  });
});
