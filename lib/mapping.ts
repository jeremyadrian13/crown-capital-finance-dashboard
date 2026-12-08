// Server-side loader for the account mapping screen and Books Health.

import { and, eq, max } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { accountMap, qboAccount, reportFact, reportTotal } from "@/lib/db/schema";
import type { EntityKey } from "@/lib/entities";
import { getConnection } from "@/lib/qbo/tokens";
import { latestOkRun } from "@/lib/sync/run";
import {
  checkNetIncome, isPlAccountType, resolveMaps, suggestMapping, withAutoMaps,
  type EffectiveMap, type NetIncomeCheck, type OwnMap,
} from "@/lib/accounts";
import { loadAutoIntercompany } from "@/lib/intercompany-load";

const TYPE_ORDER = [
  "Bank", "Accounts Receivable", "Other Current Asset", "Fixed Asset", "Other Asset",
  "Accounts Payable", "Credit Card", "Other Current Liability", "Long Term Liability", "Equity",
  "Income", "Cost of Goods Sold", "Expense", "Other Income", "Other Expense",
];

export type MappingRow = {
  accountId: string;
  name: string;
  path: string[];
  depth: number;
  accountType: string | null;
  active: boolean;
  isPl: boolean;
  /** P&L: trailing-12-month total. BS: balance at the latest month end. Null without a sync. */
  activity: number | null;
  hasActivity: boolean;
  own: OwnMap | null;
  effective: EffectiveMap | null;
  suggestion: { group: string; line: string } | null;
  hasChildren: boolean;
};

export type MappingData = {
  realmId: string | null;
  companyName: string | null;
  runId: number | null;
  latestPeriod: string | null;
  rows: MappingRow[];
  netIncome: NetIncomeCheck | null;
  counts: { accounts: number; mapped: number; auto: number; unmappedWithActivity: number; intercompany: number };
};

const cmpPath = (a: string[], b: string[]) => {
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    const c = a[i].localeCompare(b[i], "en", { sensitivity: "base" });
    if (c) return c;
  }
  return a.length - b.length;
};

export async function loadMapping(entity: EntityKey): Promise<MappingData> {
  const conn = await getConnection(entity);
  const empty: MappingData = { realmId: null, companyName: null, runId: null, latestPeriod: null, rows: [], netIncome: null, counts: { accounts: 0, mapped: 0, auto: 0, unmappedWithActivity: 0, intercompany: 0 } };
  if (!conn) return empty;
  const realmId = conn.realmId;
  const db = getDb();

  const [accounts, maps, runId, autoIc] = await Promise.all([
    db.select().from(qboAccount).where(eq(qboAccount.realmId, realmId)),
    db.select().from(accountMap).where(eq(accountMap.realmId, realmId)),
    latestOkRun(entity),
    loadAutoIntercompany(),
  ]);

  const own = new Map<string, OwnMap>(
    maps.map((m) => [m.accountId, { group: m.dashboardGroup, line: m.dashboardLine, sign: m.sign, isIntercompany: m.isIntercompany }]),
  );
  // Same rule as the dashboard: admin mappings first, then automatic ones from the QuickBooks type.
  const effective = withAutoMaps(accounts, resolveMaps(accounts, own), autoIc.get(entity));

  // Activity from the latest successful sync.
  const plFacts: { accountId: string; section: string | null; periodStart: string; amount: number }[] = [];
  const bsLatest = new Map<string, number>();
  let latestPeriod: string | null = null;
  let netIncome: NetIncomeCheck | null = null;
  if (runId) {
    const [pl, bsMax, niRows] = await Promise.all([
      db.select({ accountId: reportFact.accountId, section: reportFact.section, periodStart: reportFact.periodStart, amount: reportFact.amount })
        .from(reportFact).where(and(eq(reportFact.syncRunId, runId), eq(reportFact.realmId, realmId), eq(reportFact.report, "ProfitAndLoss"))),
      db.select({ p: max(reportFact.periodStart) }).from(reportFact)
        .where(and(eq(reportFact.syncRunId, runId), eq(reportFact.realmId, realmId), eq(reportFact.report, "BalanceSheet"))),
      db.select({ periodStart: reportTotal.periodStart, amount: reportTotal.amount }).from(reportTotal)
        .where(and(eq(reportTotal.syncRunId, runId), eq(reportTotal.realmId, realmId), eq(reportTotal.report, "ProfitAndLoss"), eq(reportTotal.section, "NetIncome"))),
    ]);
    for (const f of pl) plFacts.push({ ...f, amount: Number(f.amount) });
    latestPeriod = bsMax[0]?.p ?? null;
    if (latestPeriod) {
      const bs = await db.select({ accountId: reportFact.accountId, amount: reportFact.amount }).from(reportFact)
        .where(and(eq(reportFact.syncRunId, runId), eq(reportFact.realmId, realmId), eq(reportFact.report, "BalanceSheet"), eq(reportFact.periodStart, latestPeriod)));
      for (const b of bs) bsLatest.set(b.accountId, Number(b.amount));
    }
    netIncome = checkNetIncome(
      plFacts,
      new Map(niRows.map((r) => [r.periodStart, Number(r.amount)])),
      new Map([...effective].map(([id, m]) => [id, { group: m.group, sign: m.sign }])),
    );
  }

  const periods = [...new Set(plFacts.map((f) => f.periodStart))].sort();
  const ttmStart = periods[Math.max(0, periods.length - 12)];
  const plTtm = new Map<string, number>();
  const plAny = new Set<string>();
  for (const f of plFacts) {
    plAny.add(f.accountId);
    if (ttmStart && f.periodStart >= ttmStart) plTtm.set(f.accountId, (plTtm.get(f.accountId) ?? 0) + f.amount);
  }
  const parents = new Set(accounts.map((a) => a.parentAccountId).filter(Boolean));

  const rows: MappingRow[] = accounts.map((a) => {
    const path = (a.fullyQualifiedName ?? a.name).split(":");
    const isPl = isPlAccountType(a.accountType);
    const activity = runId ? (isPl ? Math.round((plTtm.get(a.accountId) ?? 0) * 100) / 100 : bsLatest.get(a.accountId) ?? 0) : null;
    return {
      accountId: a.accountId,
      name: a.name,
      path,
      depth: path.length - 1,
      accountType: a.accountType,
      active: a.active,
      isPl,
      activity,
      hasActivity: isPl ? plAny.has(a.accountId) : bsLatest.has(a.accountId),
      own: own.get(a.accountId) ?? null,
      effective: effective.get(a.accountId) ?? null,
      suggestion: suggestMapping(a),
      hasChildren: parents.has(a.accountId),
    };
  });
  // Sort by the root account's type so children stay under their parent.
  const rootType = new Map(rows.filter((r) => r.depth === 0).map((r) => [r.path[0], r.accountType ?? ""]));
  const rank = (r: MappingRow) => {
    const i = TYPE_ORDER.indexOf(rootType.get(r.path[0]) ?? r.accountType ?? "");
    return i < 0 ? 99 : i;
  };
  rows.sort((x, y) => rank(x) - rank(y) || cmpPath(x.path, y.path));

  return {
    realmId,
    companyName: conn.companyName,
    runId,
    latestPeriod,
    rows,
    netIncome,
    counts: {
      accounts: rows.length,
      mapped: rows.filter((r) => r.effective && !r.effective.auto).length,
      auto: rows.filter((r) => r.effective?.auto).length,
      unmappedWithActivity: rows.filter((r) => !r.effective && r.hasActivity).length,
      intercompany: rows.filter((r) => r.effective?.isIntercompany).length,
    },
  };
}
