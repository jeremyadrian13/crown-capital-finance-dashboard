// Loads what the dashboard tabs need from each entity's latest successful sync.
// Never reads a failed or running sync's rows.

import { cache } from "react";
import { cookies } from "next/headers";
import { and, desc, eq, inArray } from "drizzle-orm";
import { getDb, isDbConfigured } from "@/lib/db";
import {
  accountMap, agingBucket, companyPref, glLine, openItem, qboAccount, qboConnection, reportFact, reportTotal, syncRun, vendorSpend,
} from "@/lib/db/schema";
import { defaultEntity, ENTITIES, isEntityKey, type EntityKey } from "@/lib/entities";
import { resolveMaps, withAutoMaps, type OwnMap } from "@/lib/accounts";
import { loadAutoIntercompany } from "@/lib/intercompany-load";
import { loadInputs, type InputValues } from "@/lib/inputs";
import { centralToday, latestOkRun } from "@/lib/sync/run";
import { buildLedger, combineLedgers, derive, key, lastCompleteMonth, type Ledger, type Series } from "@/lib/fin/model";

/** One company, all of them ("all", consolidated), or a combination joined with "+" ("fund+reit"). */
export type Scope = EntityKey | "all" | `${EntityKey}+${string}`;
export const SCOPE_COOKIE = "ccr_entity";
/** Data older than this shows the stale banner (HANDOFF: 24h; +2h slack for the daily cron's start jitter). */
export const STALE_MS = 26 * 3600_000;

/** The companies a scope covers, in ENTITIES order. */
export function scopeKeys(s: Scope): EntityKey[] {
  if (s === "all") return ENTITIES.map((e) => e.key);
  const parts = new Set(s.split("+"));
  return ENTITIES.map((e) => e.key).filter((k) => parts.has(k));
}

/** Builds the scope for a set of companies: one key, "all" for every company, else "a+b". */
export function scopeOf(list: string[]): Scope | null {
  const keys = ENTITIES.map((e) => e.key).filter((k) => list.includes(k));
  if (!keys.length) return null;
  if (keys.length === 1) return keys[0];
  if (keys.length === ENTITIES.length) return "all";
  return keys.join("+") as Scope;
}

export const isScope = (v: unknown): v is Scope =>
  typeof v === "string" && (v === "all" || isEntityKey(v) || (v.includes("+") && scopeOf(v.split("+")) === v));

/** More than one company: amounts are combined and intercompany is removed. */
export const isCombined = (s: Scope) => scopeKeys(s).length > 1;

/** The entity selector's current value (cookie), defaulting to the default entity. */
export const currentScope = cache(async (): Promise<Scope> => {
  const v = (await cookies()).get(SCOPE_COOKIE)?.value;
  return isScope(v) ? v : defaultEntity().key;
});

export const scopeLabel = (s: Scope) =>
  s === "all" ? "Consolidated" : scopeKeys(s).map((k) => ENTITIES.find((e) => e.key === k)!.short).join(" + ");

export type BankAccount = { accountId: string; name: string; balance: number; entity: EntityKey };
export type AgingRow = { entity: EntityKey; kind: string; partyName: string | null; bucket: string; amount: number };
export type OpenItemRow = { entity: EntityKey; kind: string; txnId: string; docNumber: string | null; party: string | null; dueDate: string | null; balance: number; memo: string | null };
export type VendorRow = { entity: EntityKey; vendorId: string; vendorName: string; is1099: boolean; period: string; amount: number };
export type AccountRow = { entity: EntityKey; accountId: string; name: string; accountType: string | null; active: boolean; currentBalance: number | null };

/** One account's monthly amounts (P&L: activity; BS: month-end balance), aligned to FinData.months. */
export type AcctSeries = {
  entity: EntityKey;
  accountId: string;
  name: string;
  /** Full QuickBooks name with parents, "Parent:Child". */
  path: string;
  type: string | null;
  subtype: string | null;
  st: "PL" | "BS";
  /** Effective dashboard mapping (admin, inherited or automatic). */
  group: string | null;
  line: string | null;
  ic: boolean;
  v: number[];
};

export type EntityData = {
  entity: EntityKey;
  realmId: string;
  companyName: string | null;
  runId: number;
  syncedAt: Date;
  ledger: Ledger;
  ledgerNoIc: Ledger;
  qboNi: Map<string, number>;
  bsTotals: { section: string; periodStart: string; amount: number }[];
  accounts: AccountRow[];
  unmappedWithActivity: number;
  mappedNiOk: boolean;
  aging: AgingRow[];
  openItems: OpenItemRow[];
  vendors: VendorRow[];
  bookCloseDate: string | null;
  inputs: InputValues;
  /** P&L amount per account for this calendar year's complete months (uncategorized checks). */
  plYtd: Map<string, number>;
  /** Per-account monthly series for accounts with any activity or balance, on this entity's months. */
  series: AcctSeries[];
};

export type FinData = {
  scope: Scope;
  label: string;
  today: string;
  months: string[];
  asOf: number;
  ledger: Ledger;
  s: Series;
  entities: EntityData[];
  /** Entities in scope that are connected but have no successful sync yet. */
  missing: EntityKey[];
  lastSync: { at: Date; status: string } | null;
  stale: boolean;
  /** Per-account series for every entity in scope, aligned to `months`. */
  series: AcctSeries[];
};

const num = (v: string | number | null) => (v === null ? null : Number(v));

/**
 * `autoIc`: accounts detected as intercompany among the companies in scope.
 * `partial`: a combination short of all companies. Then an account the admin flagged
 * intercompany is only removed when detection also ties it to a company in scope;
 * a fee paid to a company outside the selection is a real cost of the selection.
 */
async function loadEntity(entity: EntityKey, year: number, autoIc?: Map<string, string>, partial = false): Promise<EntityData | null> {
  const db = getDb();
  const [conn] = await db.select().from(qboConnection).where(eq(qboConnection.entityKey, entity));
  if (!conn) return null;
  const runId = await latestOkRun(entity);
  if (!runId) return null;
  const realmId = conn.realmId;
  const [run] = await db.select().from(syncRun).where(eq(syncRun.id, runId));

  const [facts, totals, accts, maps, aging, items, vendors, prefs, inputs] = await Promise.all([
    db.select({ report: reportFact.report, accountId: reportFact.accountId, periodStart: reportFact.periodStart, amount: reportFact.amount, section: reportFact.section })
      .from(reportFact).where(and(eq(reportFact.syncRunId, runId), eq(reportFact.realmId, realmId))),
    db.select().from(reportTotal).where(and(eq(reportTotal.syncRunId, runId), eq(reportTotal.realmId, realmId))),
    db.select().from(qboAccount).where(eq(qboAccount.realmId, realmId)),
    db.select().from(accountMap).where(eq(accountMap.realmId, realmId)),
    db.select().from(agingBucket).where(and(eq(agingBucket.syncRunId, runId), eq(agingBucket.realmId, realmId))),
    db.select().from(openItem).where(and(eq(openItem.syncRunId, runId), eq(openItem.realmId, realmId))),
    db.select().from(vendorSpend).where(and(eq(vendorSpend.syncRunId, runId), eq(vendorSpend.realmId, realmId))),
    db.select().from(companyPref).where(and(eq(companyPref.syncRunId, runId), eq(companyPref.realmId, realmId))).orderBy(desc(companyPref.id)).limit(1),
    loadInputs(entity, year),
  ]);

  const own = new Map<string, OwnMap>(maps.map((m) => [m.accountId, { group: m.dashboardGroup, line: m.dashboardLine, sign: m.sign, isIntercompany: m.isIntercompany }]));
  const accounts = accts.map((a) => ({ accountId: a.accountId, name: a.name, accountType: a.accountType, accountSubtype: a.accountSubtype, fullyQualifiedName: a.fullyQualifiedName, parentAccountId: a.parentAccountId }));
  // Admin mappings (own or inherited) first; everything else maps automatically from its QuickBooks type.
  const resolved = withAutoMaps(accounts, resolveMaps(accounts, own), autoIc);
  if (partial) for (const [id, m] of resolved) if (m.isIntercompany && !autoIc?.has(id)) resolved.set(id, { ...m, isIntercompany: false });
  const nrIds = [...resolved].filter(([, m]) => key(m.group, m.line) === key("assets", "Notes receivable — loans")).map(([id]) => id);
  const gl = nrIds.length
    ? await db.select({ accountId: glLine.accountId, txnDate: glLine.txnDate, amount: glLine.amount }).from(glLine)
        .where(and(eq(glLine.syncRunId, runId), eq(glLine.realmId, realmId), inArray(glLine.accountId, nrIds)))
    : [];

  const plTotals = totals.filter((t) => t.report === "ProfitAndLoss");
  const months = [...new Set(plTotals.map((t) => t.periodStart))].sort();
  const toFact = (f: (typeof facts)[number]) => ({ accountId: f.accountId, periodStart: f.periodStart, amount: Number(f.amount), section: f.section });
  const input = {
    months,
    pl: facts.filter((f) => f.report === "ProfitAndLoss").map(toFact),
    bs: facts.filter((f) => f.report === "BalanceSheet").map(toFact),
    cfTotals: totals.filter((t) => t.report === "CashFlow").map((t) => ({ section: t.section, periodStart: t.periodStart, amount: Number(t.amount) })),
    accounts,
    maps: resolved,
    gl: gl.map((g) => ({ ...g, amount: Number(g.amount) })),
  };
  const ledger = buildLedger(input);
  const qboNi = new Map(plTotals.filter((t) => t.section === "NetIncome").map((t) => [t.periodStart, Number(t.amount)]));
  const s = derive(ledger);
  const mappedNiOk = months.every((m, i) => Math.abs(s.ni[i] - (qboNi.get(m) ?? 0)) < 0.005);
  const cut = lastCompleteMonth(months, centralToday());
  const yStart = `${months[cut].slice(0, 4)}-01-01`;
  const plYtd = new Map<string, number>();
  for (const x of input.pl) if (x.periodStart >= yStart && x.periodStart <= months[cut]) plYtd.set(x.accountId, (plYtd.get(x.accountId) ?? 0) + x.amount);
  const active = new Set(input.pl.concat(input.bs).map((f) => f.accountId));
  const mIdx = new Map(months.map((m, i) => [m, i]));
  const byAcct = new Map<string, AcctSeries>();
  const acctById = new Map(accts.map((y) => [y.accountId, y]));
  for (const [facts, st] of [[input.pl, "PL"], [input.bs, "BS"]] as const) {
    for (const x of facts) {
      const i = mIdx.get(x.periodStart);
      const a = acctById.get(x.accountId);
      if (i === undefined || !a || !x.amount) continue;
      const k = `${st}:${x.accountId}`;
      let r = byAcct.get(k);
      if (!r) {
        const mp = resolved.get(x.accountId);
        r = { entity, accountId: a.accountId, name: a.name, path: a.fullyQualifiedName ?? a.name, type: a.accountType, subtype: a.accountSubtype, st,
          group: mp?.group ?? null, line: mp?.line ?? null, ic: !!mp?.isIntercompany, v: months.map(() => 0) };
        byAcct.set(k, r);
      }
      r.v[i] += x.amount;
    }
  }
  const series = [...byAcct.values()];
  const unmappedWithActivity = accounts.filter((a) => active.has(a.accountId) && !resolved.has(a.accountId)).length;

  return {
    entity, realmId, companyName: conn.companyName, runId, syncedAt: run.finishedAt ?? run.startedAt,
    ledger, ledgerNoIc: buildLedger(input, { excludeIntercompany: true }), qboNi,
    bsTotals: totals.filter((t) => t.report === "BalanceSheet").map((t) => ({ section: t.section, periodStart: t.periodStart, amount: Number(t.amount) })),
    accounts: accts.map((a) => ({ entity, accountId: a.accountId, name: a.name, accountType: a.accountType, active: a.active, currentBalance: num(a.currentBalance) })),
    unmappedWithActivity, mappedNiOk,
    aging: aging.map((a) => ({ entity, kind: a.kind, partyName: a.partyName, bucket: a.bucket, amount: Number(a.amount) })),
    openItems: items.map((o) => ({ entity, kind: o.kind, txnId: o.txnId, docNumber: o.docNumber, party: o.party, dueDate: o.dueDate, balance: Number(o.balance), memo: o.memo })),
    vendors: vendors.map((v) => ({ entity, vendorId: v.vendorId, vendorName: v.vendorName, is1099: v.is1099, period: v.period, amount: Number(v.amount) })),
    bookCloseDate: prefs[0]?.bookCloseDate ?? null,
    inputs, plYtd, series,
  };
}

export const loadFin = cache(async (scope: Scope): Promise<FinData | null> => {
  if (!isDbConfigured()) return null;
  const today = centralToday();
  const year = Number(today.slice(0, 4));
  const keys = scopeKeys(scope);
  const combined = keys.length > 1;
  // Intercompany only matters when entities are combined, and only between the ones selected.
  const autoIc = combined ? await loadAutoIntercompany(scope === "all" ? undefined : keys.join("+")) : null;
  const loaded = await Promise.all(keys.map((k) => loadEntity(k, year, autoIc?.get(k), combined && scope !== "all")));
  const entities = loaded.filter((x): x is EntityData => !!x);
  const conns = await getDb().select({ entityKey: qboConnection.entityKey }).from(qboConnection);
  const connected = new Set(conns.map((c) => c.entityKey));
  const missing = keys.filter((k) => connected.has(k) && !entities.some((e) => e.entity === k));

  const [last] = await getDb().select().from(syncRun).where(inArray(syncRun.trigger, ["cron", "manual"])).orderBy(desc(syncRun.id)).limit(1);
  const lastSync = last ? { at: last.finishedAt ?? last.startedAt, status: last.status } : null;
  if (!entities.length) return null;

  // Align on the newest entity's window; older snapshots simply contribute fewer months.
  const months = entities.map((e) => e.ledger.months).sort((a, b) => (a.at(-1)! < b.at(-1)! ? 1 : -1))[0];
  const ledger = combined
    ? combineLedgers(entities.map((e) => realign(e.ledgerNoIc, months)))!
    : realign(entities[0].ledger, months);
  const oldest = Math.min(...entities.map((e) => e.syncedAt.getTime()));
  return {
    scope, label: scopeLabel(scope), today, months, asOf: lastCompleteMonth(months, today), ledger, s: derive(ledger), entities, missing, lastSync,
    series: entities.flatMap((e) => e.series.map((r) => ({ ...r, v: alignTo(r.v, e.ledger.months, months) }))),
    stale: Date.now() - oldest > STALE_MS || lastSync?.status === "failed",
  };
});

/** Re-indexes one series from `from` months onto `to` months (missing months become 0). */
function alignTo(v: number[], from: string[], to: string[]): number[] {
  if (from.join() === to.join()) return v;
  return to.map((m) => { const p = from.indexOf(m); return p < 0 ? 0 : v[p]; });
}

/** Re-indexes a ledger onto `months` (missing months become 0). */
function realign(l: Ledger, months: string[]): Ledger {
  if (l.months.join() === months.join()) return l;
  const pos = months.map((m) => l.months.indexOf(m));
  const pick = (a: number[]) => pos.map((p) => (p < 0 ? 0 : a[p]));
  const map = (o: Record<string, number[]>) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, pick(v)]));
  return { months, pl: map(l.pl), bs: map(l.bs), cf: map(l.cf), funded: pick(l.funded), repaid: pick(l.repaid), distributions: pick(l.distributions), members: l.members };
}

/** Cheap freshness check for the layout banner (no report rows loaded). */
export const freshness = cache(async (scope: Scope): Promise<{ stale: boolean; failed: boolean; oldest: Date | null; lastAt: Date | null } | null> => {
  if (!isDbConfigured()) return null;
  try {
    const keys = scopeKeys(scope);
    const db = getDb();
    const conns = await db.select({ entityKey: qboConnection.entityKey }).from(qboConnection);
    const inScope = keys.filter((k) => conns.some((c) => c.entityKey === k));
    if (!inScope.length) return null;
    const times: number[] = [];
    for (const k of inScope) {
      const id = await latestOkRun(k);
      if (!id) continue;
      const [r] = await db.select().from(syncRun).where(eq(syncRun.id, id));
      times.push((r.finishedAt ?? r.startedAt).getTime());
    }
    const [last] = await db.select().from(syncRun).where(inArray(syncRun.trigger, ["cron", "manual"])).orderBy(desc(syncRun.id)).limit(1);
    const failed = last?.status === "failed";
    const oldest = times.length ? new Date(Math.min(...times)) : null;
    return { failed, oldest, lastAt: last ? last.finishedAt ?? last.startedAt : null, stale: failed || !oldest || Date.now() - oldest.getTime() > STALE_MS };
  } catch {
    return null;
  }
});
