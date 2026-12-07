import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { eq } from "drizzle-orm";
import { setTestEnv, freshDb, tokenSet, json } from "./helpers";
import {
  saveConnection, getValidAccessToken, forceExpireAccessToken, disconnect, getConnection, RealmInUseError,
} from "@/lib/qbo/tokens";
import { ConnectionLapsedError } from "@/lib/qbo/oauth";
import { qboConnection, connectionEvent } from "@/lib/db/schema";
import { decrypt } from "@/lib/crypto";

let db: Awaited<ReturnType<typeof freshDb>>;
let fetchMock: ReturnType<typeof vi.fn>;
let issued = 1;

beforeEach(async () => {
  setTestEnv();
  db = await freshDb();
  issued = 1;
  // Fake Intuit token endpoint: each refresh issues a NEW access + refresh token.
  fetchMock = vi.fn(async (url: string | URL, init?: RequestInit) => {
    const u = String(url);
    if (u.includes("/tokens/bearer")) {
      const body = new URLSearchParams(String(init?.body));
      if (body.get("refresh_token") !== `refresh-${issued}`) return json({ error: "invalid_grant" }, 400);
      issued += 1;
      await new Promise((r) => setTimeout(r, 20)); // widen any race window
      return json(tokenSet(issued));
    }
    if (u.includes("/tokens/revoke")) return new Response(null, { status: 200 });
    throw new Error(`unexpected fetch ${u}`);
  });
  vi.stubGlobal("fetch", fetchMock);
  await saveConnection({ entityKey: "resources", realmId: "111", tokens: tokenSet(1), connectedBy: "jeremy@crowncapital.test" });
});
afterEach(() => vi.unstubAllGlobals());

describe("stored connections", () => {
  it("encrypts tokens at rest", async () => {
    const [row] = await db.select().from(qboConnection);
    expect(row.accessTokenEnc).not.toContain("access-1");
    expect(row.refreshTokenEnc).not.toContain("refresh-1");
    expect(decrypt(row.refreshTokenEnc)).toBe("refresh-1");
    expect(row.environment).toBe("sandbox");
  });

  it("won't connect the same QuickBooks company to two entities", async () => {
    await expect(
      saveConnection({ entityKey: "fund", realmId: "111", tokens: tokenSet(9), connectedBy: "jeremy@crowncapital.test" }),
    ).rejects.toBeInstanceOf(RealmInUseError);
  });

  it("keeps the three entities independent", async () => {
    await saveConnection({ entityKey: "fund", realmId: "222", tokens: tokenSet(50), connectedBy: "j" });
    await saveConnection({ entityKey: "reit", realmId: "333", tokens: tokenSet(60), connectedBy: "j" });
    expect((await getValidAccessToken("fund")).token).toBe("access-50");
    expect((await getValidAccessToken("reit")).realmId).toBe("333");
    expect((await getValidAccessToken("resources")).token).toBe("access-1");
  });
});

describe("getValidAccessToken", () => {
  it("uses the stored token while it's fresh (no Intuit call)", async () => {
    expect(await getValidAccessToken("resources")).toEqual({ token: "access-1", realmId: "111" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("refreshes when under 5 minutes remain and saves the NEW refresh token", async () => {
    const in56min = () => Date.now() + 56 * 60 * 1000;
    const r = await getValidAccessToken("resources", { now: in56min });
    expect(r.token).toBe("access-2");
    const row = (await getConnection("resources"))!;
    expect(decrypt(row.refreshTokenEnc)).toBe("refresh-2");
    expect(row.lastRefreshedAt).not.toBeNull();
  });

  it("force-expire → recovers on the next call (Phase 1 acceptance test)", async () => {
    await forceExpireAccessToken("resources", "jeremy@crowncapital.test");
    expect((await getValidAccessToken("resources")).token).toBe("access-2");
    // and again: the rotated refresh token keeps working
    await forceExpireAccessToken("resources", "jeremy@crowncapital.test");
    expect((await getValidAccessToken("resources")).token).toBe("access-3");
    const events = (await db.select().from(connectionEvent)).map((e) => e.event);
    expect(events).toEqual(["connected", "force_expired", "refreshed", "force_expired", "refreshed"]);
  });

  it("two overlapping runs refresh only once (row lock), so no refresh token is lost", async () => {
    await forceExpireAccessToken("resources", "test");
    const [a, b] = await Promise.all([getValidAccessToken("resources"), getValidAccessToken("resources")]);
    expect(a.token).toBe("access-2");
    expect(b.token).toBe("access-2");
    expect(fetchMock.mock.calls.filter(([u]) => String(u).includes("/tokens/bearer"))).toHaveLength(1);
    expect((await getValidAccessToken("resources")).token).toBe("access-2");
  });

  it("marks the connection lapsed when Intuit rejects the refresh token", async () => {
    issued = 99; // Intuit no longer recognizes refresh-1
    await forceExpireAccessToken("resources", "test");
    await expect(getValidAccessToken("resources")).rejects.toBeInstanceOf(ConnectionLapsedError);
    const row = (await getConnection("resources"))!;
    expect(row.status).toBe("lapsed");
    await expect(getValidAccessToken("resources")).rejects.toBeInstanceOf(ConnectionLapsedError);
  });
});

describe("disconnect", () => {
  it("revokes at Intuit and deletes the stored tokens", async () => {
    const r = await disconnect("resources", "jeremy@crowncapital.test");
    expect(r.revoked).toBe(true);
    const revokeCall = fetchMock.mock.calls.find(([u]) => String(u).includes("/revoke"))!;
    expect(JSON.parse(String((revokeCall[1] as RequestInit).body))).toEqual({ token: "refresh-1" });
    expect(await db.select().from(qboConnection).where(eq(qboConnection.entityKey, "resources"))).toHaveLength(0);
  });

  it("still deletes tokens if Intuit's revoke fails", async () => {
    fetchMock.mockImplementationOnce(async () => new Response(null, { status: 500 }));
    const r = await disconnect("resources", "jeremy@crowncapital.test");
    expect(r.revoked).toBe(false);
    expect(await getConnection("resources")).toBeNull();
  });
});
