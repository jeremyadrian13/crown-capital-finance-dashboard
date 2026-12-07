"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { eq, sql } from "drizzle-orm";
import { isEntityKey, type EntityKey } from "@/lib/entities";
import { requireAdmin } from "@/lib/session";
import { disconnect, forceExpireAccessToken, getConnection, getValidAccessToken } from "@/lib/qbo/tokens";
import { query } from "@/lib/qbo/client";
import { getDb } from "@/lib/db";
import { qboAccount, syncRun } from "@/lib/db/schema";
import { syncEntity } from "@/lib/sync/run";

const PAGE = "/settings/quickbooks";

function entityFrom(form: FormData): EntityKey {
  const e = form.get("entity");
  if (!isEntityKey(e)) throw new Error("Unknown entity");
  return e;
}

function done(params: Record<string, string>): never {
  revalidatePath(PAGE);
  redirect(`${PAGE}?${new URLSearchParams(params)}`);
}

const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e));

export async function disconnectAction(form: FormData) {
  const user = await requireAdmin();
  const entity = entityFrom(form);
  const { revoked } = await disconnect(entity, user.email);
  done({ entity, notice: revoked ? "Disconnected. Access revoked at Intuit and tokens deleted." : "Tokens deleted. Intuit revoke failed. Also remove the app in QuickBooks under Settings → Apps." });
}

/** Phase 1 acceptance test: force-expire the access token and confirm the refresh recovers. */
export async function forceRefreshAction(form: FormData) {
  const user = await requireAdmin();
  const entity = entityFrom(form);
  let params: Record<string, string>;
  try {
    const before = await getConnection(entity);
    await forceExpireAccessToken(entity, user.email);
    await getValidAccessToken(entity);
    const after = await getConnection(entity);
    const rotated = before && after && before.refreshTokenEnc !== after.refreshTokenEnc;
    params = { entity, notice: `Refresh recovered. New access token valid until ${after?.accessExpiresAt.toLocaleTimeString("en-US", { timeZone: "America/Chicago" })} CT${rotated ? "; new refresh token saved" : ""}.` };
  } catch (e) {
    params = { entity, error: `Refresh failed: ${errMsg(e)}` };
  }
  done(params);
}

/** Smoke test: pull the chart of accounts (read-only SELECT) into qbo_account. */
export async function smokeTestAction(form: FormData) {
  await requireAdmin();
  const entity = entityFrom(form);
  const db = getDb();
  const [run] = await db.insert(syncRun).values({ entityKey: entity, trigger: "smoke_test" }).returning({ id: syncRun.id });
  let params: Record<string, string>;
  try {
    const conn = await getConnection(entity);
    if (!conn) throw new Error("Not connected");
    type Acct = { Id: string; Name: string; FullyQualifiedName?: string; AccountType?: string; AccountSubType?: string; ParentRef?: { value: string }; Active?: boolean; CurrentBalance?: number };
    const res = await query<{ QueryResponse: { Account?: Acct[] } }>(entity, "SELECT * FROM Account MAXRESULTS 1000", { syncRunId: run.id });
    const accts = res.QueryResponse.Account ?? [];
    const now = new Date();
    if (accts.length) {
      await db
        .insert(qboAccount)
        .values(accts.map((a) => ({
          realmId: conn.realmId, accountId: a.Id, name: a.Name, fullyQualifiedName: a.FullyQualifiedName ?? null,
          accountType: a.AccountType ?? null, accountSubtype: a.AccountSubType ?? null, parentAccountId: a.ParentRef?.value ?? null,
          active: a.Active ?? true, currentBalance: a.CurrentBalance != null ? String(a.CurrentBalance) : null, syncedAt: now,
        })))
        .onConflictDoUpdate({
          target: [qboAccount.realmId, qboAccount.accountId],
          set: {
            name: sql`excluded.name`, fullyQualifiedName: sql`excluded.fully_qualified_name`, accountType: sql`excluded.account_type`,
            accountSubtype: sql`excluded.account_subtype`, parentAccountId: sql`excluded.parent_account_id`, active: sql`excluded.active`,
            currentBalance: sql`excluded.current_balance`, syncedAt: sql`excluded.synced_at`,
          },
        });
    }
    await db.update(syncRun).set({ status: "ok", finishedAt: new Date(), calls: 1, rows: accts.length }).where(eq(syncRun.id, run.id));
    params = { entity, notice: `Smoke test passed: ${accts.length} accounts pulled from ${conn.companyName ?? "QuickBooks"} (read-only).` };
  } catch (e) {
    await db.update(syncRun).set({ status: "failed", finishedAt: new Date(), error: errMsg(e).slice(0, 500) }).where(eq(syncRun.id, run.id));
    params = { entity, error: `Smoke test failed: ${errMsg(e)}` };
  }
  done(params);
}

/** Full sync for one entity, same job the daily cron runs. */
export async function syncNowAction(form: FormData) {
  await requireAdmin();
  const entity = entityFrom(form);
  const r = await syncEntity(entity, "manual");
  if (r.status === "ok") {
    const unmapped = r.netIncome?.unmapped.length ?? 0;
    done({ entity, notice: `Sync #${r.runId} finished: ${r.calls} read-only calls, ${r.rows.toLocaleString("en-US")} rows. Net income ties to QuickBooks for all ${r.netIncome?.months.length ?? 0} months${unmapped ? `; ${unmapped} P&L accounts with activity are still unmapped` : ""}.` });
  }
  done({ entity, error: `Sync ${r.runId ? `#${r.runId} ` : ""}failed: ${r.error}` });
}
