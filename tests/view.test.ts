import { describe, expect, it } from "vitest";
import { delta, nextEstimateDue } from "@/lib/fin/view";
import { periodIdx } from "@/lib/fin/model";
import { pct } from "@/lib/charts";

describe("view helpers", () => {
  it("finds the next federal estimate due date", () => {
    expect(nextEstimateDue("2026-12-07")).toBe("2027-01-15");
    expect(nextEstimateDue("2026-04-15")).toBe("2026-06-15");
    expect(nextEstimateDue("2026-01-02")).toBe("2026-01-15");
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
