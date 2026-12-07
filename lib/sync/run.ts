// Daily QuickBooks sync (HANDOFF §3.6). Read-only: every call goes through
// lib/qbo/client.ts. Each entity gets its own sync_run; every stored row
// carries that run's id so older snapshots stay queryable.

import { and, desc, eq, inArray, notInArray, sql } from "drizzle-orm";
import { getDb } from "@/lib/db";
import {
  accountMap, agingBucket, companyPref, glLine, openItem, qboAccount, reportFact, reportTotal, syncRun, vendorSpend,
} from "@/lib/db/schema";
import { ENTITIES, type EntityKey } from "@/lib/entities";
import { preferences, query, report, RetryableError } from "@/lib/qbo/client";
import { getConnection } from "@/lib/qbo/tokens";
import {
  parseAging, parseGeneralLedger, parseSummaryReport, parseVendorExpenses, quarterRanges,
  type AgingRow, type QboReport,
} from "@/lib/qbo/parse";
import { checkNetIncome, resolveMaps, type NetIncomeCheck } from "@/lib/accounts";

export type SyncTrigger = "cron" | "manual";

export type SyncOptions = {
  /** Override "today" (tests). */
  today?: string;
  sleep?: (ms: number) => Promise<void>;
  maxAttempts?: number;
  /** How many runs' snapshot rows to keep per entity. */
  keepRuns?: number;
};

export type EntitySyncResult = {
  entity: EntityKey;
  runId: number | null;
  status: "ok" | "failed" | "skipped";
  calls: number;
  rows: number;
  error?: string;
  netIncome?: NetIncomeCheck;
};

/** 24 complete months plus the current partial month. */
export const MONTHS = 25;
const PAGE = 1000;
const CHUNK = 500;
const BASIS = "Accrual";

const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** YYYY-MM-DD in Central time, where the company keeps its books. */
export function centralToday(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

/** First day of the month `months - 1` months before `today`'s month. */
export function windowStart(today: string, months = MONTHS): string {
  const [y, m] = today.split("-").map(Number);
  const idx = y * 12 + (m - 1) - (months - 1);
  return `${Math.floor(idx / 12)}-${String((idx % 12) + 1).padStart(2, "0")}-01`;
}

export async function syncAll(trigger: SyncTrigger, opts: SyncOptions = {}): Promise<EntitySyncResult[]> {
  const out: EntitySyncResult[] = [];
  for (const e of ENTITIES) {
    // Sequential on purpose: QBO allows ~10 concurrent calls per company and the job is small.
    out.push(await syncEntity(e.key, trigger, opts));
  }
  return out;
}

export async function syncEntity(entity: EntityKey, trigger: SyncTrigger, opts: SyncOptions = {}): Promise<EntitySyncResult> {
  const conn = await getConnection(entity);
  if (!conn) return { entity, runId: null, status: "skipped", calls: 0, rows: 0, error: "Not connected" };

  const db = getDb();
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const maxAttempts = opts.maxAttempts ?? 4;
  const today = opts.today ?? centralToday();
  const start = windowStart(today);
  const realmId = conn.realmId;

  const [run] = await db.insert(syncRun).values({ entityKey: entity, trigger }).returning({ id: syncRun.id });
  const runId = run.id;
  const syncedAt = new Date();
  let calls = 0;
  let rows = 0;

  /** One QBO call with backoff on 429 / 5xx. */
  const call = async <T>(fn: () => Promise<T>): Promise<T> => {
    for (let attempt = 1; ; attempt++) {
      calls++;
      try {
        return await fn();
      } catch (e) {
        if (!(e instanceof RetryableError) || attempt >= maxAttempts) throw e;
        await sleep(e.retryAfterMs ?? 1000 * 2 ** (attempt - 1));
      }
    }
  };
  const o = { syncRunId: runId };
  const rpt = (name: string, params: Record<string, string>) => call(() => report<QboReport>(entity, name, params, o));

  /** Paged SELECT. `base` must not already contain STARTPOSITION/MAXRESULTS. */
  const selectAll = async <T>(entityName: string, base: string): Promise<T[]> => {
    const all: T[] = [];
    for (let pos = 1; ; pos += PAGE) {
      const res = await call(() =>
        query<{ QueryResponse: Record<string, T[] | undefined> }>(entity, `${base} STARTPOSITION ${pos} MAXRESULTS ${PAGE}`, o),
      );
      const page = res.QueryResponse[entityName] ?? [];
      all.push(...page);
      if (page.length < PAGE) return all;
    }
  };

  const insert = async <T>(table: Parameters<typeof db.insert>[0], values: T[]) => {
    for (let i = 0; i < values.length; i += CHUNK) {
      await db.insert(table).values(values.slice(i, i + CHUNK) as never);
    }
    rows += values.length;
  };

  try {
    // 1. Chart of accounts, inactive included so historical facts still resolve.
    type Acct = { Id: string; Name: string; FullyQualifiedName?: string; AccountType?: string; AccountSubType?: string; ParentRef?: { value: string }; Active?: boolean; CurrentBalance?: number };
    const accts = await selectAll<Acct>("Account", "SELECT * FROM Account WHERE Active IN (true, false)");
    if (accts.length) {
      await db
        .insert(qboAccount)
        .values(accts.map((a) => ({
          realmId, accountId: a.Id, name: a.Name, fullyQualifiedName: a.FullyQualifiedName ?? null,
          accountType: a.AccountType ?? null, accountSubtype: a.AccountSubType ?? null, parentAccountId: a.ParentRef?.value ?? null,
          active: a.Active ?? true, currentBalance: a.CurrentBalance != null ? String(a.CurrentBalance) : null, syncedAt,
        })))
        .onConflictDoUpdate({
          target: [qboAccount.realmId, qboAccount.accountId],
          set: {
            name: sql`excluded.name`, fullyQualifiedName: sql`excluded.fully_qualified_name`, accountType: sql`excluded.account_type`,
            accountSubtype: sql`excluded.account_subtype`, parentAccountId: sql`excluded.parent_account_id`, active: sql`excluded.active`,
            currentBalance: sql`excluded.current_balance`, syncedAt: sql`excluded.synced_at`,
          },
        });
      rows += accts.length;
    }

    // 2. Summary reports, monthly, 24 months.
    const monthly = { start_date: start, end_date: today, summarize_column_by: "Month", accounting_method: BASIS };
    const summaries: Record<string, ReturnType<typeof parseSummaryReport>> = {};
    for (const name of ["ProfitAndLoss", "BalanceSheet", "CashFlow"] as const) {
      const parsed = parseSummaryReport(await rpt(name, monthly));
      summaries[name] = parsed;
      await insert(reportFact, parsed.facts.map((f) => ({
        syncRunId: runId, realmId, report: name, basis: BASIS, periodStart: f.periodStart, periodEnd: f.periodEnd,
        accountId: f.accountId, section: f.groups[0] ?? null, amount: f.amount.toFixed(2), syncedAt,
      })));
      await insert(reportTotal, parsed.totals.map((t) => ({
        syncRunId: runId, realmId, report: name, section: t.group, periodStart: t.periodStart, periodEnd: t.periodEnd,
        amount: t.amount.toFixed(2), syncedAt,
      })));
    }

    // 3. AR / AP aging as of today.
    const bucketRows = (kind: "AR" | "AP", asOf: string, list: AgingRow[]) =>
      list.flatMap((r) =>
        ([["current", r.current], ["1-30", r.d1_30], ["31-60", r.d31_60], ["61-90", r.d61_90], ["91+", r.d91plus]] as const)
          .filter(([, amt]) => amt !== 0)
          .map(([bucket, amt]) => ({ syncRunId: runId, realmId, kind, asOf, partyId: r.partyId, partyName: r.partyName, bucket, amount: amt.toFixed(2), syncedAt })),
      );
    for (const [kind, name] of [["AR", "AgedReceivables"], ["AP", "AgedPayables"]] as const) {
      const aging = parseAging(await rpt(name, { report_date: today }));
      await insert(agingBucket, bucketRows(kind, aging.asOf || today, aging.rows));
    }

    // 4. General ledger, one call per quarter (report size cap). Parent headings carry names, not IDs.
    const idByPath = new Map(accts.map((a) => [a.FullyQualifiedName ?? a.Name, a.Id]));
    for (const q of quarterRanges(start, today)) {
      const lines = parseGeneralLedger(await rpt("GeneralLedger", { start_date: q.start, end_date: q.end, accounting_method: BASIS }), idByPath);
      await insert(glLine, lines.map((l) => ({ ...l, syncRunId: runId, realmId, amount: l.amount.toFixed(2), syncedAt })));
    }

    // 5. Vendors (1099 flag) and vendor spend for last year and this year to date.
    type Vendor = { Id: string; DisplayName?: string; Vendor1099?: boolean };
    const vendors = await selectAll<Vendor>("Vendor", "SELECT * FROM Vendor");
    const is1099 = new Map(vendors.map((v) => [v.Id, !!v.Vendor1099]));
    const year = Number(today.slice(0, 4));
    for (const [period, s, e] of [[String(year - 1), `${year - 1}-01-01`, `${year - 1}-12-31`], [String(year), `${year}-01-01`, today]] as const) {
      const spend = parseVendorExpenses(await rpt("VendorExpenses", { start_date: s, end_date: e, accounting_method: BASIS }));
      await insert(vendorSpend, spend.map((v) => ({
        syncRunId: runId, realmId, vendorId: v.vendorId, vendorName: v.vendorName, is1099: is1099.get(v.vendorId) ?? false,
        period, amount: v.amount.toFixed(2), txnCount: null, syncedAt,
      })));
    }

    // 6. Open invoices and bills.
    type Inv = { Id: string; DocNumber?: string; CustomerRef?: { name?: string }; DueDate?: string; Balance: number; CustomerMemo?: { value?: string } };
    type Bill = { Id: string; DocNumber?: string; VendorRef?: { name?: string }; DueDate?: string; Balance: number; PrivateNote?: string };
    const invoices = await selectAll<Inv>("Invoice", "SELECT * FROM Invoice WHERE Balance > '0'");
    const bills = await selectAll<Bill>("Bill", "SELECT * FROM Bill WHERE Balance > '0'");
    await insert(openItem, [
      ...invoices.map((i) => ({ syncRunId: runId, realmId, kind: "Invoice", txnId: i.Id, docNumber: i.DocNumber ?? null, party: i.CustomerRef?.name ?? null, dueDate: i.DueDate ?? null, balance: i.Balance.toFixed(2), memo: i.CustomerMemo?.value ?? null, syncedAt })),
      ...bills.map((b) => ({ syncRunId: runId, realmId, kind: "Bill", txnId: b.Id, docNumber: b.DocNumber ?? null, party: b.VendorRef?.name ?? null, dueDate: b.DueDate ?? null, balance: b.Balance.toFixed(2), memo: b.PrivateNote ?? null, syncedAt })),
    ]);

    // 7. Company preferences.
    type Prefs = { Preferences?: { AccountingInfoPrefs?: { FirstMonthOfFiscalYear?: string; BookCloseDate?: string } } };
    const prefs = (await call(() => preferences(entity, o))) as Prefs;
    const ai = prefs.Preferences?.AccountingInfoPrefs;
    await insert(companyPref, [{ syncRunId: runId, realmId, fiscalYearStartMonth: ai?.FirstMonthOfFiscalYear ?? null, bookCloseDate: ai?.BookCloseDate ?? null, syncedAt }]);

    // 8. Net income tie-out: mapped NI must equal QBO NI every month.
    const pl = summaries.ProfitAndLoss;
    const maps = await db.select().from(accountMap).where(eq(accountMap.realmId, realmId));
    const ni = checkNetIncome(
      pl.facts.map((f) => ({ accountId: f.accountId, section: f.groups[0] ?? null, periodStart: f.periodStart, amount: f.amount })),
      new Map(pl.totals.filter((t) => t.group === "NetIncome").map((t) => [t.periodStart, t.amount])),
      resolveMaps(
        accts.map((a) => ({ accountId: a.Id, parentAccountId: a.ParentRef?.value ?? null })),
        new Map(maps.map((m) => [m.accountId, { group: m.dashboardGroup, line: m.dashboardLine, sign: m.sign, isIntercompany: m.isIntercompany }])),
      ),
    );
    if (!ni.ok) {
      const bad = ni.months.filter((m) => Math.abs(m.diff) >= 0.005);
      throw new NetIncomeMismatchError(
        `Net income check failed for ${bad.length} month(s): ` +
          bad.slice(0, 3).map((m) => `${m.periodStart.slice(0, 7)} QBO ${m.qbo.toFixed(2)} vs mapped ${m.mapped.toFixed(2)}`).join("; "),
        ni,
      );
    }

    await db.update(syncRun).set({ status: "ok", finishedAt: new Date(), calls, rows }).where(eq(syncRun.id, runId));
    await pruneSnapshots(entity, realmId, opts.keepRuns ?? 7);
    return { entity, runId, status: "ok", calls, rows, netIncome: ni };
  } catch (e) {
    const error = errMsg(e).slice(0, 1000);
    await db.update(syncRun).set({ status: "failed", finishedAt: new Date(), calls, rows, error }).where(eq(syncRun.id, runId));
    return { entity, runId, status: "failed", calls, rows, error, netIncome: e instanceof NetIncomeMismatchError ? e.check : undefined };
  }
}

export class NetIncomeMismatchError extends Error {
  constructor(msg: string, public check: NetIncomeCheck) {
    super(msg);
    this.name = "NetIncomeMismatchError";
  }
}

const SNAPSHOT_TABLES = [reportFact, reportTotal, agingBucket, glLine, vendorSpend, openItem, companyPref] as const;

/** Keep snapshot rows for the entity's most recent `keep` sync runs; sync_run rows themselves are kept. */
export async function pruneSnapshots(entity: EntityKey, realmId: string, keep: number): Promise<void> {
  const db = getDb();
  const recent = await db
    .select({ id: syncRun.id })
    .from(syncRun)
    .where(and(eq(syncRun.entityKey, entity), inArray(syncRun.trigger, ["cron", "manual"])))
    .orderBy(desc(syncRun.id))
    .limit(keep);
  const ids = recent.map((r) => r.id);
  if (!ids.length) return;
  for (const t of SNAPSHOT_TABLES) {
    await db.delete(t).where(and(eq(t.realmId, realmId), notInArray(t.syncRunId, ids)));
  }
}

/** Latest successful sync run id for an entity, or null. Dashboard reads go through this. */
export async function latestOkRun(entity: EntityKey): Promise<number | null> {
  const [r] = await getDb()
    .select({ id: syncRun.id })
    .from(syncRun)
    .where(and(eq(syncRun.entityKey, entity), eq(syncRun.status, "ok"), inArray(syncRun.trigger, ["cron", "manual"])))
    .orderBy(desc(syncRun.id))
    .limit(1);
  return r?.id ?? null;
}
