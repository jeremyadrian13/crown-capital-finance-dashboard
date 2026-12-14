import { describe, expect, it } from "vitest";
import { delta, pickRange } from "@/lib/fin/view";
import { periodIdx } from "@/lib/fin/model";
import { pct } from "@/lib/charts";

describe("view helpers", () => {
  it("picks a month range, defaulting to this year through the current month", () => {
    // Dec 2024 .. Dec 2026; Nov 2026 is the last complete month.
    const months = Array.from({ length: 25 }, (_, i) => new Date(Date.UTC(2024, 11 + i, 1)).toISOString().slice(0, 10));
    const f = { months, asOf: 23 };
    const y = pickRange(f, {});
    expect([y.preset, months[y.from], months[y.to], y.ix.length]).toEqual(["year", "2026-01-01", "2026-12-01", 12]);
    expect(y.label).toBe("Jan 26 – Dec 26 to date");
    const ly = pickRange(f, { p: "last-year" });
    expect([months[ly.from], months[ly.to]]).toEqual(["2025-01-01", "2025-12-01"]);
    expect(pickRange(f, { p: "ttm" }).ix.length).toBe(12);
    const c = pickRange(f, { from: "2026-06", to: "2026-03" });
    expect([c.preset, months[c.from], months[c.to]]).toEqual(["custom", "2026-03-01", "2026-06-01"]);
    expect(months[pickRange(f, { from: "2020-01", to: "2026-02" }).from]).toBe("2024-12-01");
    expect(pickRange(f, { from: "junk" }).preset).toBe("year");
  });
  it("computes monthly balance changes", () => {
    expect(delta([10, 15, 12])).toEqual([0, 5, -3]);
  });
  it("formats negative percentages with a real minus sign", () => {
    expect(pct(-0.153)).toBe("−15.3%");
    expect(pct(0.5, 0)).toBe("50%");
  });
  it("builds period windows from the last complete month", () => {
    const months = Array.from({ length: 24 }, (_, i) => new Date(Date.UTC(2025, i, 1)).toISOString().slice(0, 10));
    const asOf = months.indexOf("2026-11-01");
    expect(periodIdx(months, asOf, "QTD").map((i) => months[i])).toEqual(["2026-10-01", "2026-11-01"]);
    expect(periodIdx(months, asOf, "YTD")).toHaveLength(11);
  });
});

import { wrap2 } from "@/lib/charts";
describe("wrap2", () => {
  it("wraps chart labels onto two lines and cuts the rest", () => {
    expect(wrap2("Other operating expense", 12)).toEqual(["Other", "operating e…"]);
    expect(wrap2("Other operating expense", 16)).toEqual(["Other operating", "expense"]);
    expect(wrap2("Net income", 20)).toEqual(["Net income", ""]);
  });
});
