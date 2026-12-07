import { describe, it, expect, beforeEach, vi, afterEach } from "vitest";
import { setTestEnv, freshDb, tokenSet, json } from "./helpers";
import { assertSelectOnly, query, report, qboGet, ReadOnlyViolationError, RetryableError } from "@/lib/qbo/client";
import { saveConnection } from "@/lib/qbo/tokens";
import { qboApiCall } from "@/lib/db/schema";

describe("assertSelectOnly", () => {
  it("allows a single SELECT", () => {
    expect(assertSelectOnly("  SELECT * FROM Account MAXRESULTS 1000 ")).toBe("SELECT * FROM Account MAXRESULTS 1000");
    expect(assertSelectOnly("select * from Invoice where Balance > '0'")).toMatch(/^select/);
  });
  it.each([
    "INSERT INTO Account (Name) VALUES ('x')",
    "UPDATE Account SET Name='x'",
    "DELETE FROM Invoice",
    "SELECT * FROM Account; DELETE FROM Invoice",
    "selectx * from Account",
    "",
  ])("rejects %j", (sql) => {
    expect(() => assertSelectOnly(sql)).toThrow(ReadOnlyViolationError);
  });
});

describe("qboGet: read-only client", () => {
  let fetchMock: ReturnType<typeof vi.fn>;
  let db: Awaited<ReturnType<typeof freshDb>>;

  beforeEach(async () => {
    setTestEnv();
    db = await freshDb();
    await saveConnection({ entityKey: "resources", realmId: "9341", tokens: tokenSet(1), connectedBy: "jeremy@test" });
    fetchMock = vi.fn(async () => json({ QueryResponse: { Account: [] } }, 200, { intuit_tid: "tid-1" }));
    vi.stubGlobal("fetch", fetchMock);
  });
  afterEach(() => vi.unstubAllGlobals());

  it("sends GET to the sandbox host with the bearer token and minorversion", async () => {
    await query("resources", "SELECT * FROM Account");
    const [url, init] = fetchMock.mock.calls[0] as [URL, RequestInit];
    expect(init.method).toBe("GET");
    expect(init.body).toBeUndefined();
    expect(String(url)).toMatch(/^https:\/\/sandbox-quickbooks\.api\.intuit\.com\/v3\/company\/9341\/query\?/);
    expect(url.searchParams.get("minorversion")).toBe("75");
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer access-1");
  });

  it("never sends a write query to Intuit", async () => {
    await expect(query("resources", "DELETE FROM Invoice")).rejects.toThrow(ReadOnlyViolationError);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects path traversal", async () => {
    await expect(qboGet("resources", "../../other")).rejects.toThrow(ReadOnlyViolationError);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("logs every call to qbo_api_call without the token", async () => {
    await report("resources", "ProfitAndLoss", { summarize_column_by: "Month" });
    const rows = await db.select().from(qboApiCall);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ method: "GET", path: "reports/ProfitAndLoss", status: 200, intuitTid: "tid-1" });
    expect(JSON.stringify(rows)).not.toContain("access-1");
  });

  it("treats 429 as retryable", async () => {
    fetchMock.mockResolvedValueOnce(json({}, 429, { "retry-after": "2" }));
    await expect(query("resources", "SELECT * FROM Account")).rejects.toBeInstanceOf(RetryableError);
  });

  it("refuses to use sandbox tokens when QBO_ENV is production", async () => {
    process.env.QBO_ENV = "production";
    await expect(query("resources", "SELECT * FROM Account")).rejects.toThrow(/sandbox but QBO_ENV is production/);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
