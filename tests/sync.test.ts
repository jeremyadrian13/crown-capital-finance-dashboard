import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { and, eq, sql } from "drizzle-orm";
import { freshDb, json, setTestEnv, tokenSet } from "./helpers";
import { saveConnection } from "@/lib/qbo/tokens";
import { centralToday, latestOkRun, syncAll, syncEntity, windowStart } from "@/lib/sync/run";
import {
  accountMap, agingBucket, companyPref, glLine, openItem, qboAccount, qboApiCall, reportFact, reportTotal, syncRun, vendorSpend,
} from "@/lib/db/schema";
import { GET as cronGet } from "@/app/api/cron/sync/route";

const fixture = (name: string) => JSON.parse(readFileSync(join(__dirname, "fixtures/qbo", `${name}.json`), "utf8"));

/** Fake Intuit: serves the sandbox fixtures by path / query entity. Records every request. */
function fakeIntuit(overrides: { status429Once?: boolean } = {}) {
  let throttled = false;
  return vi.fn(async (url: URL, init: RequestInit) => {
    if (init.method !== "GET") throw new Error(`Non-GET request: ${init.method}`);
    const path = url.pathname.replace(/^\/v3\/company\/[^/]+\//, "");
    if (overrides.status429Once && !throttled && path === "reports/ProfitAndLoss") {
      throttled = true;
      return json({ Fault: {} }, 429, { "retry-after": "1" });
    }
    if (path.startsWith("reports/")) return json(fixture(path.slice("reports/".length)));
    if (path === "preferences") return json(fixture("Preferences"));
    if (path === "query") {
      const q = url.searchParams.get("query") ?? "";
      const entity = /FROM (\w+)/i.exec(q)?.[1] ?? "";
      const start = Number(/STARTPOSITION (\d+)/i.exec(q)?.[1] ?? 1);
      return json(start === 1 ? fixture(entity) : { QueryResponse: {} });
    }
    return json({ Fault: { Error: [{ Message: `unexpected ${path}` }] } }, 400);
  });
}

describe("sync window helpers", () => {
  it("covers 24 complete months plus the current one", () => {
    expect(windowStart("2026-12-07")).toBe("2024-12-01");
    expect(windowStart("2026-01-31")).toBe("2024-01-01");
  });
  it("uses Central time for today", () => {
    expect(centralToday(new Date("2026-12-08T03:00:00Z"))).toBe("2026-12-07");
  });
});

describe("syncEntity", () => {
  let db: Awaited<ReturnType<typeof freshDb>>;
  let fetchMock: ReturnType<typeof fakeIntuit>;
  const sleep = vi.fn(async () => {});

  beforeEach(async () => {
    setTestEnv();
    db = await freshDb();
    await saveConnection({ entityKey: "resources", realmId: "9341", tokens: tokenSet(1), connectedBy: "jeremy@test" });
    fetchMock = fakeIntuit();
    vi.stubGlobal("fetch", fetchMock);
    sleep.mockClear();
  });
  afterEach(() => vi.unstubAllGlobals());

  it("pulls every dataset with GETs only and stores a tagged snapshot", async () => {
    const res = await syncEntity("resources", "manual", { today: "2026-12-07", sleep });
    expect(res.error).toBeUndefined();
    expect(res.status).toBe("ok");
    expect(res.netIncome?.ok).toBe(true);

    const paths = fetchMock.mock.calls.map(([u]) => (u as URL).pathname.split("/").slice(4).join("/"));
    expect(paths.filter((p) => p === "reports/GeneralLedger")).toHaveLength(9); // Dec 2024 + 8 full quarters
    for (const r of ["ProfitAndLoss", "BalanceSheet", "CashFlow", "AgedReceivables", "AgedPayables", "VendorExpenses"]) {
      expect(paths).toContain(`reports/${r}`);
    }
    expect(paths).not.toContain("reports/BudgetVsActuals");
    expect(fetchMock.mock.calls.every(([, init]) => (init as RequestInit).method === "GET")).toBe(true);
    expect(res.calls).toBe(fetchMock.mock.calls.length);

    const [run] = await db.select().from(syncRun).where(eq(syncRun.id, res.runId!));
    expect(run).toMatchObject({ status: "ok", entityKey: "resources", trigger: "manual", calls: res.calls });
    expect((await db.select().from(qboApiCall)).every((c) => c.syncRunId === res.runId)).toBe(true);

    type Snap = typeof reportFact | typeof reportTotal | typeof agingBucket | typeof vendorSpend | typeof openItem | typeof companyPref | typeof glLine;
    const count = async (t: Snap) =>
      (await db.select({ n: sql<number>`count(*)::int` }).from(t as typeof reportFact).where(eq(t.syncRunId, res.runId!)))[0].n;
    expect(await count(reportFact)).toBeGreaterThan(100);
    expect(await count(reportTotal)).toBeGreaterThan(100);
    expect(await count(agingBucket)).toBeGreaterThan(0);
    expect(await count(vendorSpend)).toBeGreaterThan(0);
    expect(await count(openItem)).toBe(25);
    expect(await count(companyPref)).toBe(1);
    expect(await count(glLine)).toBeGreaterThan(400); // the fake serves the same quarter 9 times
    expect((await db.select().from(qboAccount)).length).toBe(89);

    const pl = await db.select().from(reportFact).where(and(eq(reportFact.report, "ProfitAndLoss"), eq(reportFact.accountId, "45")));
    expect(pl.length).toBeGreaterThan(0);
    expect(pl[0].section).toBe("Income");
    expect(await latestOkRun("resources")).toBe(res.runId);
  });

  it("backs off and retries on 429", async () => {
    fetchMock = fakeIntuit({ status429Once: true });
    vi.stubGlobal("fetch", fetchMock);
    const res = await syncEntity("resources", "manual", { today: "2026-12-07", sleep });
    expect(res.status).toBe("ok");
    expect(sleep).toHaveBeenCalledWith(1000);
  });

  it("fails the run when mapped net income doesn't tie", async () => {
    // Map an income account to a balance-sheet line: its income drops out of mapped NI.
    await db.insert(accountMap).values({ realmId: "9341", accountId: "45", dashboardGroup: "assets", dashboardLine: "Other assets", sign: 1 });
    const res = await syncEntity("resources", "manual", { today: "2026-12-07", sleep });
    expect(res.status).toBe("failed");
    expect(res.error).toMatch(/Net income check failed/);
    expect(res.netIncome?.ok).toBe(false);
    expect(await latestOkRun("resources")).toBeNull();
  });

  it("passes with a correct mapping and lists unmapped P&L accounts", async () => {
    await db.insert(accountMap).values({ realmId: "9341", accountId: "45", dashboardGroup: "revenue", dashboardLine: "Other revenue", sign: 1 });
    const res = await syncEntity("resources", "manual", { today: "2026-12-07", sleep });
    expect(res.status).toBe("ok");
    expect(res.netIncome?.unmapped).not.toContain("45");
    expect(res.netIncome?.unmapped.length).toBeGreaterThan(0);
  });

  it("keeps only the most recent runs' snapshot rows", async () => {
    const a = await syncEntity("resources", "manual", { today: "2026-12-07", sleep, keepRuns: 1 });
    const b = await syncEntity("resources", "manual", { today: "2026-12-07", sleep, keepRuns: 1 });
    const runs = await db.selectDistinct({ id: reportFact.syncRunId }).from(reportFact);
    expect(runs.map((r) => r.id)).toEqual([b.runId]);
    expect((await db.select().from(syncRun)).map((r) => r.id)).toContain(a.runId);
  });

  it("skips entities that aren't connected", async () => {
    const res = await syncAll("manual", { today: "2026-12-07", sleep });
    expect(res.map((r) => [r.entity, r.status])).toEqual([["resources", "ok"], ["fund", "skipped"], ["reit", "skipped"]]);
  });
});

describe("/api/cron/sync", () => {
  beforeEach(async () => {
    setTestEnv();
    await freshDb();
    vi.stubGlobal("fetch", fakeIntuit());
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    delete process.env.CRON_SECRET;
  });

  it("refuses without CRON_SECRET configured", async () => {
    const r = await cronGet(new Request("http://x/api/cron/sync", { headers: { authorization: "Bearer " } }));
    expect(r.status).toBe(500);
  });

  it("refuses a wrong bearer token", async () => {
    process.env.CRON_SECRET = "s3cret-value";
    const r = await cronGet(new Request("http://x/api/cron/sync", { headers: { authorization: "Bearer wrong" } }));
    expect(r.status).toBe(401);
  });

  it("runs with the right bearer token", async () => {
    process.env.CRON_SECRET = "s3cret-value";
    const r = await cronGet(new Request("http://x/api/cron/sync", { headers: { authorization: "Bearer s3cret-value" } }));
    expect(r.status).toBe(200);
    const body = await r.json();
    expect(body.results.map((x: { status: string }) => x.status)).toEqual(["skipped", "skipped", "skipped"]);
  });
});
