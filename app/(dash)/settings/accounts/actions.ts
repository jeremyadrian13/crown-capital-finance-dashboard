"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { and, eq, inArray } from "drizzle-orm";
import { isEntityKey, type EntityKey } from "@/lib/entities";
import { requireAdmin } from "@/lib/session";
import { getConnection } from "@/lib/qbo/tokens";
import { getDb } from "@/lib/db";
import { accountMap, qboAccount } from "@/lib/db/schema";
import { isPlAccountType, parseLineValue, suggestMapping, type OwnMap } from "@/lib/accounts";
import { loadAutoIntercompany } from "@/lib/intercompany-load";

const PAGE = "/settings/accounts";

function entityFrom(form: FormData): EntityKey {
  const e = form.get("entity");
  if (!isEntityKey(e)) throw new Error("Unknown entity");
  return e;
}

function done(entity: EntityKey, show: string, params: Record<string, string>): never {
  revalidatePath(PAGE);
  redirect(`${PAGE}?${new URLSearchParams({ entity, show, ...params })}`);
}

async function realmFor(entity: EntityKey): Promise<string> {
  const conn = await getConnection(entity);
  if (!conn) throw new Error("Not connected");
  return conn.realmId;
}

/** Saves the rows that were on screen. Only changed rows are written, so updated_by/at stay meaningful. */
export async function saveMappingAction(form: FormData) {
  const user = await requireAdmin();
  const entity = entityFrom(form);
  const show = String(form.get("show") ?? "all");
  const realmId = await realmFor(entity);
  const db = getDb();

  const ids = form.getAll("present").map(String);
  const accounts = ids.length
    ? await db.select().from(qboAccount).where(and(eq(qboAccount.realmId, realmId), inArray(qboAccount.accountId, ids)))
    : [];
  const existing = new Map(
    (await db.select().from(accountMap).where(eq(accountMap.realmId, realmId))).map((m) => [m.accountId, m]),
  );

  let changed = 0;
  let removed = 0;
  try {
    for (const a of accounts) {
      const id = a.accountId;
      const target = parseLineValue(String(form.get(`line:${id}`) ?? ""), isPlAccountType(a.accountType));
      const cur = existing.get(id);
      if (!target) {
        if (cur) {
          await db.delete(accountMap).where(and(eq(accountMap.realmId, realmId), eq(accountMap.accountId, id)));
          removed++;
        }
        continue;
      }
      const sign = form.get(`sign:${id}`) === "-1" ? -1 : 1;
      const isIntercompany = form.get(`ic:${id}`) === "on";
      if (cur && cur.dashboardGroup === target.group && cur.dashboardLine === target.line && cur.sign === sign && cur.isIntercompany === isIntercompany) continue;
      const values = { dashboardGroup: target.group, dashboardLine: target.line, sign, isIntercompany, updatedBy: user.email, updatedAt: new Date() };
      await db
        .insert(accountMap)
        .values({ realmId, accountId: id, ...values })
        .onConflictDoUpdate({ target: [accountMap.realmId, accountMap.accountId], set: values });
      changed++;
    }
  } catch (e) {
    done(entity, show, { error: `Not saved: ${e instanceof Error ? e.message : String(e)}` });
  }
  done(entity, show, {
    notice: changed || removed
      ? `Saved: ${changed} mapping${changed === 1 ? "" : "s"} updated${removed ? `, ${removed} cleared` : ""}. The net income check below uses the latest sync.`
      : "No changes to save.",
  });
}

/**
 * Fills in suggested lines for accounts that have no mapping of their own and
 * inherit none. Parents first, so sub-accounts inherit instead of getting their own.
 */
export async function applySuggestionsAction(form: FormData) {
  const user = await requireAdmin();
  const entity = entityFrom(form);
  const show = String(form.get("show") ?? "all");
  const realmId = await realmFor(entity);
  const db = getDb();
  const accounts = await db.select().from(qboAccount).where(eq(qboAccount.realmId, realmId));
  const autoIc = (await loadAutoIntercompany()).get(entity) ?? new Map<string, string>();
  const own = new Map<string, OwnMap>(
    (await db.select().from(accountMap).where(eq(accountMap.realmId, realmId))).map((m) => [
      m.accountId, { group: m.dashboardGroup, line: m.dashboardLine, sign: m.sign, isIntercompany: m.isIntercompany },
    ]),
  );
  const depth = (a: (typeof accounts)[number]) => (a.fullyQualifiedName ?? a.name).split(":").length;
  const parent = new Map(accounts.map((a) => [a.accountId, a.parentAccountId]));
  const hasMap = (id: string) => {
    // Own or inherited mapping, walking up the parent chain.
    for (let cur: string | null = id, n = 0; cur && n < 50; cur = parent.get(cur) ?? null, n++) if (own.has(cur)) return true;
    return false;
  };
  const rows: (typeof accountMap.$inferInsert)[] = [];
  for (const a of [...accounts].sort((x, y) => depth(x) - depth(y))) {
    if (hasMap(a.accountId)) continue;
    const s = suggestMapping(a);
    if (!s) continue;
    const isIntercompany = autoIc.has(a.accountId);
    own.set(a.accountId, { ...s, sign: 1, isIntercompany });
    rows.push({ realmId, accountId: a.accountId, dashboardGroup: s.group, dashboardLine: s.line, sign: 1, isIntercompany, updatedBy: user.email });
  }
  if (rows.length) await db.insert(accountMap).values(rows).onConflictDoNothing();
  const added = rows.length;
  done(entity, show, { notice: added ? `Locked in ${added} automatic mapping${added === 1 ? "" : "s"}. Sub-accounts inherit from their parent.` : "Every account already has a mapping of its own." });
}
