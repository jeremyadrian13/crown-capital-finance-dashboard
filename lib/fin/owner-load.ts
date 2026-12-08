// Loads what the Owner Comp tab needs: Resources' latest successful sync (net income, wages,
// reimbursements and partner distributions from the general ledger), each owner's capital
// accounts in the Income Fund, and the owner names from Settings → Inputs.

import { cache } from "react";
import { and, eq, sql, type SQL } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { glLine, qboAccount, qboConnection } from "@/lib/db/schema";
import type { EntityKey } from "@/lib/entities";
import { loadOwnerNames, loadSplit } from "@/lib/inputs";
import { loadFin } from "@/lib/fin/load";
import { fundCapital, namesOwner, ownerComp, partnerDistributions, type GlRow } from "@/lib/fin/owner";

export const OWNER_ENTITY = "resources" as const;
export const INVESTOR_ENTITY = "fund" as const;

async function glRows(entity: EntityKey, runId: number, where: SQL): Promise<GlRow[]> {
  const db = getDb();
  const [conn] = await db.select({ realmId: qboConnection.realmId }).from(qboConnection).where(eq(qboConnection.entityKey, entity));
  if (!conn) return [];
  const raw = await db
    .select({ txnType: glLine.txnType, txnId: glLine.txnId, date: glLine.txnDate, account: qboAccount.fullyQualifiedName, name: qboAccount.name, accountType: qboAccount.accountType, party: glLine.party, memo: glLine.memo, amount: glLine.amount })
    .from(glLine)
    .innerJoin(qboAccount, and(eq(qboAccount.realmId, glLine.realmId), eq(qboAccount.accountId, glLine.accountId)))
    .where(and(eq(glLine.syncRunId, runId), eq(glLine.realmId, conn.realmId), where));
  return raw.map((r) => ({
    txn: `${r.txnType ?? ""}:${r.txnId ?? r.date}`, txnType: r.txnType, date: String(r.date), account: r.account ?? r.name,
    accountType: r.accountType, party: r.party, memo: r.memo, amount: Number(r.amount),
  }));
}

const NAME = sql`coalesce(${qboAccount.fullyQualifiedName}, ${qboAccount.name})`;

export const loadOwnerComp = cache(async () => {
  const f = await loadFin(OWNER_ENTITY);
  if (!f) return null;
  const [owners, split] = await Promise.all([loadOwnerNames(OWNER_ENTITY), loadSplit(OWNER_ENTITY)]);
  const rows = await glRows(OWNER_ENTITY, f.entities[0].runId,
    sql`(${qboAccount.accountType} in ('Expense', 'Other Expense', 'Cost of Goods Sold') or (${qboAccount.accountType} = 'Equity' and ${NAME} ~* '(distribution|draw)'))`);
  const comp = ownerComp(f.months, f.s.ni, rows, owners, split);
  const dists = partnerDistributions(rows, owners);

  // The Fund: each owner's capital accounts (equity accounts named for them) and month-end balances.
  const fund = owners.length ? await loadFin(INVESTOR_ENTITY) : null;
  const fe = fund?.entities[0];
  const capital = fe ? fundCapital(await glRows(INVESTOR_ENTITY, fe.runId, sql`${qboAccount.accountType} = 'Equity'`), owners) : [];
  const balances = fund
    ? owners.map((o) => fund.series.filter((a) => a.st === "BS" && a.type === "Equity" && namesOwner(o, a.path.split(":").at(-1))))
    : owners.map(() => []);
  return { f, owners, split, comp, dists, fund, capital, balances };
});
