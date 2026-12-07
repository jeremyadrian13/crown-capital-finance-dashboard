/**
 * THE ONLY MODULE ALLOWED TO CALL THE QUICKBOOKS ACCOUNTING API.
 *
 * Read-only by construction:
 *  - every request is a hard-coded GET; there is no way to pass a method or body
 *  - query() only accepts a single SELECT statement
 *  - scripts/check-qbo-readonly.mjs fails CI if any other file talks to Intuit's
 *    accounting hosts, or if this file ever contains a write verb
 *
 * Intuit's accounting scope technically allows writes. We don't.
 */
import { getDb } from "@/lib/db";
import { qboApiCall } from "@/lib/db/schema";
import { qboEnv } from "@/lib/env";
import type { EntityKey } from "@/lib/entities";
import { getValidAccessToken } from "./tokens";

const BASE = {
  sandbox: "https://sandbox-quickbooks.api.intuit.com",
  production: "https://quickbooks.api.intuit.com",
} as const;

const MINOR_VERSION = "75"; // Intuit retired minor versions below 75 in 2025

export class RetryableError extends Error {
  constructor(msg: string, public retryAfterMs?: number) {
    super(msg);
    this.name = "RetryableError";
  }
}

export class ReadOnlyViolationError extends Error {
  constructor(msg: string) {
    super(msg);
    this.name = "ReadOnlyViolationError";
  }
}

/** Throws unless `sql` is a single QuickBooks SELECT statement. */
export function assertSelectOnly(sql: string): string {
  const s = sql.trim();
  if (!/^select\s/i.test(s)) throw new ReadOnlyViolationError("QuickBooks queries must start with SELECT");
  if (s.includes(";")) throw new ReadOnlyViolationError("Only one QuickBooks statement per query");
  return s;
}

/** Paths are relative to /v3/company/{realmId}/ and may not escape it. */
function assertSafePath(path: string): string {
  if (!/^[A-Za-z0-9/_-]+$/.test(path) || path.includes("..")) {
    throw new ReadOnlyViolationError(`Unsafe QuickBooks path: ${path}`);
  }
  return path;
}

export type QboGetOptions = { syncRunId?: number };

export async function qboGet<T = unknown>(
  entityKey: EntityKey,
  path: string,
  params: Record<string, string> = {},
  opts: QboGetOptions = {},
): Promise<T> {
  const { token, realmId } = await getValidAccessToken(entityKey);
  const url = new URL(`${BASE[qboEnv()]}/v3/company/${encodeURIComponent(realmId)}/${assertSafePath(path)}`);
  url.search = new URLSearchParams({ ...params, minorversion: MINOR_VERSION }).toString();

  const started = Date.now();
  let status: number | null = null;
  let tid: string | null = null;
  try {
    const r = await fetch(url, {
      method: "GET",
      headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
      cache: "no-store",
    });
    status = r.status;
    tid = r.headers.get("intuit_tid");
    if (r.status === 429) {
      const ra = Number(r.headers.get("retry-after"));
      throw new RetryableError("QuickBooks rate limit (429)", Number.isFinite(ra) ? ra * 1000 : undefined);
    }
    if (r.status >= 500) throw new RetryableError(`QuickBooks ${r.status} on ${path}`);
    if (!r.ok) throw new Error(`QuickBooks ${r.status} on ${path}: ${(await r.text()).slice(0, 500)}`);
    return (await r.json()) as T;
  } finally {
    // Audit every call. Never log the token or full response.
    try {
      await getDb().insert(qboApiCall).values({
        syncRunId: opts.syncRunId ?? null,
        entityKey,
        realmId,
        path,
        status,
        durationMs: Date.now() - started,
        intuitTid: tid,
      });
    } catch {
      /* audit logging must never mask the real result */
    }
  }
}

export const report = <T = unknown>(entityKey: EntityKey, name: string, params: Record<string, string>, opts?: QboGetOptions) =>
  qboGet<T>(entityKey, `reports/${name}`, params, opts);

export const query = async <T = unknown>(entityKey: EntityKey, sql: string, opts?: QboGetOptions): Promise<T> =>
  qboGet<T>(entityKey, "query", { query: assertSelectOnly(sql) }, opts);

export const companyInfo = (entityKey: EntityKey, realmId: string, opts?: QboGetOptions) =>
  qboGet<{ CompanyInfo: { CompanyName: string; LegalName?: string } }>(entityKey, `companyinfo/${realmId}`, {}, opts);

export const preferences = (entityKey: EntityKey, opts?: QboGetOptions) => qboGet(entityKey, "preferences", {}, opts);
