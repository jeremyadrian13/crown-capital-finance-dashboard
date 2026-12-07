import { describe, expect, it } from "vitest";
import { parseMoney, parsePercent, parseSignedMoney, withPlaceholders, PLACEHOLDERS } from "@/lib/inputs";

describe("manual input parsers", () => {
  it.each([
    ["", null], ["4,000,000", 4_000_000], ["$750,000", 750_000], ["750k", 750_000], ["1.25M", 1_250_000], ["12.345", 12.35],
  ])("parseMoney(%j) = %j", (raw, want) => expect(parseMoney(raw)).toBe(want));

  it.each(["lots", "-5", "1e6", "4m5"])("parseMoney rejects %j", (raw) => expect(() => parseMoney(raw)).toThrow());

  it("parses signed budget cells", () => {
    expect(parseSignedMoney("(5,000)")).toBe(-5000);
    expect(parseSignedMoney("-1.2k")).toBe(-1200);
    expect(parseSignedMoney("")).toBeNull();
  });

  it("reads percentages as fractions", () => {
    expect(parsePercent("21")).toBe(0.21);
    expect(parsePercent("8.25%")).toBe(0.0825);
    expect(parsePercent("")).toBeNull();
    expect(() => parsePercent("150")).toThrow();
    expect(() => parsePercent("abc")).toThrow();
  });

  it("falls back to labeled placeholders", () => {
    const base = { loc_rate: null, tax_treatment: null, tax_rate: null, budget: null, meta: {} };
    expect(withPlaceholders({ ...base, loc_limit: null, min_cash: 500_000 })).toEqual({
      locLimit: PLACEHOLDERS.loc_limit, locLimitIsPlaceholder: true, minCash: 500_000, minCashIsPlaceholder: false,
    });
  });
});
