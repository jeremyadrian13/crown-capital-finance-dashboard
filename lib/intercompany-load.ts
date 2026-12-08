// Reads every connected entity's latest successful sync for intercompany detection.

import { cache } from "react";
import { and, eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { qboAccount, qboConnection, reportFact } from "@/lib/db/schema";
import { isEntityKey, type EntityKey } from "@/lib/entities";
import { detectIntercompany, subsetIntercompany, type IcEntity } from "@/lib/intercompany";
import { latestOkRun } from "@/lib/sync/run";

/**
 * entity → accountId → reason, for accounts detected as intercompany. Cached per request.
 * `only` ("fund+reit") limits detection to those companies; default is every connected one.
 */
export const loadAutoIntercompany = cache(async (only?: string): Promise<Map<EntityKey, Map<string, string>>> => {
  const db = getDb();
  const keep = only ? new Set(only.split("+") as EntityKey[]) : null;
  const conns = await db.select({ entityKey: qboConnection.entityKey, realmId: qboConnection.realmId }).from(qboConnection);
  const entities = (
    await Promise.all(
      conns.filter((c) => isEntityKey(c.entityKey)).map(async (c): Promise<IcEntity | null> => {
        const entity = c.entityKey as EntityKey;
        const runId = await latestOkRun(entity);
        if (!runId) return null;
        const [accounts, facts] = await Promise.all([
          db.select({ accountId: qboAccount.accountId, name: qboAccount.name, fullyQualifiedName: qboAccount.fullyQualifiedName, accountType: qboAccount.accountType })
            .from(qboAccount).where(eq(qboAccount.realmId, c.realmId)),
          db.select({ report: reportFact.report, accountId: reportFact.accountId, periodStart: reportFact.periodStart, amount: reportFact.amount })
            .from(reportFact).where(and(eq(reportFact.syncRunId, runId), eq(reportFact.realmId, c.realmId))),
        ]);
        const rows = (r: string) => facts.filter((f) => f.report === r).map((f) => ({ accountId: f.accountId, periodStart: f.periodStart, amount: Number(f.amount) }));
        return { entity, accounts, pl: rows("ProfitAndLoss"), bs: rows("BalanceSheet") };
      }),
    )
  ).filter((x): x is IcEntity => !!x);
  return keep ? subsetIntercompany(entities, keep) : detectIntercompany(entities);
});
