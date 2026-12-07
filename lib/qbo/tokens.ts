/**
 * Stored QuickBooks connections: encrypt, refresh (row-locked), force-expire, disconnect.
 */
import { eq, and, ne } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { qboConnection, connectionEvent } from "@/lib/db/schema";
import { encrypt, decrypt } from "@/lib/crypto";
import { qboEnv } from "@/lib/env";
import type { EntityKey } from "@/lib/entities";
import { refreshTokens, revokeToken, ConnectionLapsedError, type TokenSet } from "./oauth";

/** Refresh when less than this much life is left on the access token. */
export const REFRESH_MARGIN_MS = 5 * 60 * 1000;

export class RealmInUseError extends Error {
  constructor(public otherEntity: string) {
    super(`That QuickBooks company is already connected as "${otherEntity}". Each entity needs its own company file.`);
    this.name = "RealmInUseError";
  }
}

export class NotConnectedError extends Error {
  constructor(entity: string) {
    super(`No QuickBooks connection for "${entity}".`);
    this.name = "NotConnectedError";
  }
}

const expiry = (now: number, seconds: number) => new Date(now + seconds * 1000);

async function logEvent(entityKey: string, realmId: string | null, event: string, actor: string, detail?: string) {
  await getDb().insert(connectionEvent).values({ entityKey, realmId, event, actor, detail: detail ?? null });
}

export async function saveConnection(args: {
  entityKey: EntityKey;
  realmId: string;
  tokens: TokenSet;
  connectedBy: string;
  now?: number;
}): Promise<void> {
  const { entityKey, realmId, tokens, connectedBy } = args;
  const now = args.now ?? Date.now();
  const environment = qboEnv();
  const db = getDb();

  const clash = await db
    .select({ entityKey: qboConnection.entityKey })
    .from(qboConnection)
    .where(and(eq(qboConnection.realmId, realmId), eq(qboConnection.environment, environment), ne(qboConnection.entityKey, entityKey)));
  if (clash.length) throw new RealmInUseError(clash[0].entityKey);

  const row = {
    entityKey,
    realmId,
    environment,
    companyName: null,
    accessTokenEnc: encrypt(tokens.access_token),
    refreshTokenEnc: encrypt(tokens.refresh_token),
    accessExpiresAt: expiry(now, tokens.expires_in),
    refreshExpiresAt: expiry(now, tokens.x_refresh_token_expires_in),
    connectedBy,
    connectedAt: new Date(now),
    lastRefreshedAt: null,
    status: "connected",
    lastError: null,
  };
  await db.insert(qboConnection).values(row).onConflictDoUpdate({ target: qboConnection.entityKey, set: row });
  await logEvent(entityKey, realmId, "connected", connectedBy, environment);
}

export async function setCompanyName(entityKey: EntityKey, companyName: string): Promise<void> {
  await getDb().update(qboConnection).set({ companyName }).where(eq(qboConnection.entityKey, entityKey));
}

export async function getConnection(entityKey: EntityKey) {
  const rows = await getDb().select().from(qboConnection).where(eq(qboConnection.entityKey, entityKey));
  return rows[0] ?? null;
}

/**
 * Returns a usable access token, refreshing first if it expires within 5 minutes.
 *
 * The whole check-and-refresh runs inside one transaction holding a row lock
 * (SELECT … FOR UPDATE). If two runs overlap, the second waits, then sees the
 * freshly saved token and does not refresh again, so a rotated refresh token
 * is never lost.
 */
export async function getValidAccessToken(entityKey: EntityKey, opts: { now?: () => number } = {}): Promise<{ token: string; realmId: string }> {
  const now = opts.now ?? Date.now;
  const db = getDb();
  let lapsed = false;

  const result = await db.transaction(async (tx) => {
    const [c] = await tx.select().from(qboConnection).where(eq(qboConnection.entityKey, entityKey)).for("update");
    if (!c) throw new NotConnectedError(entityKey);
    if (c.environment !== qboEnv()) {
      throw new Error(`Stored connection for "${entityKey}" is ${c.environment} but QBO_ENV is ${qboEnv()}. Reconnect in this environment.`);
    }
    if (c.status === "lapsed") throw new ConnectionLapsedError();

    if (c.accessExpiresAt.getTime() - now() > REFRESH_MARGIN_MS) {
      return { token: decrypt(c.accessTokenEnc), realmId: c.realmId };
    }

    let t: TokenSet;
    try {
      t = await refreshTokens(decrypt(c.refreshTokenEnc));
    } catch (e) {
      if (e instanceof ConnectionLapsedError) {
        lapsed = true;
        return null; // mark lapsed outside the failed path, below
      }
      throw e;
    }
    const at = now();
    await tx
      .update(qboConnection)
      .set({
        accessTokenEnc: encrypt(t.access_token),
        refreshTokenEnc: encrypt(t.refresh_token), // always persist the newest refresh token
        accessExpiresAt: expiry(at, t.expires_in),
        refreshExpiresAt: expiry(at, t.x_refresh_token_expires_in),
        lastRefreshedAt: new Date(at),
        status: "connected",
        lastError: null,
      })
      .where(eq(qboConnection.entityKey, entityKey));
    await tx.insert(connectionEvent).values({ entityKey, realmId: c.realmId, event: "refreshed", actor: "system" });
    return { token: t.access_token, realmId: c.realmId };
  });

  if (lapsed || !result) {
    await db
      .update(qboConnection)
      .set({ status: "lapsed", lastError: "Refresh token rejected by Intuit (invalid_grant). Reconnect required." })
      .where(eq(qboConnection.entityKey, entityKey));
    await logEvent(entityKey, null, "refresh_failed", "system", "invalid_grant");
    throw new ConnectionLapsedError();
  }
  return result;
}

/** Admin test: mark the access token expired so the next call must refresh. */
export async function forceExpireAccessToken(entityKey: EntityKey, actor: string): Promise<void> {
  const c = await getConnection(entityKey);
  if (!c) throw new NotConnectedError(entityKey);
  await getDb()
    .update(qboConnection)
    .set({ accessExpiresAt: new Date(Date.now() - 60_000) })
    .where(eq(qboConnection.entityKey, entityKey));
  await logEvent(entityKey, c.realmId, "force_expired", actor);
}

/** Revoke at Intuit, then delete the stored tokens. Tokens are deleted even if revoke fails. */
export async function disconnect(entityKey: EntityKey, actor: string): Promise<{ revoked: boolean }> {
  const c = await getConnection(entityKey);
  if (!c) return { revoked: false };
  let revoked = true;
  try {
    await revokeToken(decrypt(c.refreshTokenEnc));
  } catch (e) {
    revoked = false;
    await logEvent(entityKey, c.realmId, "revoke_failed", actor, e instanceof Error ? e.message : String(e));
  }
  await getDb().delete(qboConnection).where(eq(qboConnection.entityKey, entityKey));
  await logEvent(entityKey, c.realmId, "disconnected", actor, revoked ? "revoked at Intuit" : "tokens deleted; revoke at Intuit failed");
  return { revoked };
}
