/**
 * Data model: HANDOFF.md §4, adjusted for decisions.md
 *  - three QuickBooks company files → one connection row per entity
 *  - loans recorded as sub-accounts/classes → parent_account_id + class_id kept
 *  - intercompany flag on account_map for later consolidation
 *  - manual_input is per entity (LOC limit, min cash, tax rate, budget)
 * Snapshots are never overwritten: every synced row carries sync_run_id + synced_at.
 */
import {
  pgTable, text, timestamp, boolean, integer, numeric, date, serial, smallint, jsonb,
  primaryKey, index, uniqueIndex,
} from "drizzle-orm/pg-core";

const ts = (name: string) => timestamp(name, { withTimezone: true });

/** One row per connected QuickBooks company file. Tokens are AES-256-GCM encrypted. */
export const qboConnection = pgTable(
  "qbo_connection",
  {
    entityKey: text("entity_key").primaryKey(), // resources | fund | reit
    realmId: text("realm_id").notNull(),
    environment: text("environment").notNull(), // sandbox | production: tokens never cross environments
    companyName: text("company_name"),
    accessTokenEnc: text("access_token_enc").notNull(),
    refreshTokenEnc: text("refresh_token_enc").notNull(),
    accessExpiresAt: ts("access_expires_at").notNull(),
    refreshExpiresAt: ts("refresh_expires_at").notNull(),
    connectedBy: text("connected_by").notNull(),
    connectedAt: ts("connected_at").notNull().defaultNow(),
    lastRefreshedAt: ts("last_refreshed_at"),
    status: text("status").notNull().default("connected"), // connected | lapsed | error
    lastError: text("last_error"),
  },
  (t) => [uniqueIndex("qbo_connection_realm_env_uq").on(t.realmId, t.environment)],
);

/** Audit trail of connection lifecycle events (never contains tokens). */
export const connectionEvent = pgTable("connection_event", {
  id: serial("id").primaryKey(),
  entityKey: text("entity_key").notNull(),
  realmId: text("realm_id"),
  event: text("event").notNull(), // connected | refreshed | refresh_failed | force_expired | disconnected | revoke_failed
  actor: text("actor").notNull(), // email, or "system"
  detail: text("detail"),
  at: ts("at").notNull().defaultNow(),
});

/** Every QuickBooks API call the app makes. Method is always GET (enforced in lib/qbo/client.ts). */
export const qboApiCall = pgTable(
  "qbo_api_call",
  {
    id: serial("id").primaryKey(),
    syncRunId: integer("sync_run_id"),
    entityKey: text("entity_key").notNull(),
    realmId: text("realm_id").notNull(),
    method: text("method").notNull().default("GET"),
    path: text("path").notNull(),
    status: integer("status"),
    durationMs: integer("duration_ms"),
    intuitTid: text("intuit_tid"), // Intuit's request id, useful for support tickets
    at: ts("at").notNull().defaultNow(),
  },
  (t) => [index("qbo_api_call_at_idx").on(t.at)],
);

export const qboAccount = pgTable(
  "qbo_account",
  {
    realmId: text("realm_id").notNull(),
    accountId: text("account_id").notNull(),
    name: text("name").notNull(),
    fullyQualifiedName: text("fully_qualified_name"),
    accountType: text("account_type"),
    accountSubtype: text("account_subtype"),
    parentAccountId: text("parent_account_id"), // loan sub-accounts roll up to Notes Receivable
    active: boolean("active").notNull().default(true),
    currentBalance: numeric("current_balance", { precision: 18, scale: 2 }),
    syncedAt: ts("synced_at").notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.realmId, t.accountId] })],
);

export const accountMap = pgTable(
  "account_map",
  {
    realmId: text("realm_id").notNull(),
    accountId: text("account_id").notNull(),
    dashboardGroup: text("dashboard_group").notNull(),
    dashboardLine: text("dashboard_line").notNull(),
    sign: smallint("sign").notNull().default(1),
    sort: integer("sort").notNull().default(0),
    isIntercompany: boolean("is_intercompany").notNull().default(false),
    updatedBy: text("updated_by"),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.realmId, t.accountId] })],
);

export const syncRun = pgTable("sync_run", {
  id: serial("id").primaryKey(),
  entityKey: text("entity_key"), // null = all entities
  trigger: text("trigger").notNull(), // cron | manual | smoke_test
  startedAt: ts("started_at").notNull().defaultNow(),
  finishedAt: ts("finished_at"),
  status: text("status").notNull().default("running"), // running | ok | failed
  calls: integer("calls").notNull().default(0),
  rows: integer("rows").notNull().default(0),
  error: text("error"),
});

/** Flattened P&L / Balance Sheet / Cash Flow rows, keyed by account ID (never name). */
export const reportFact = pgTable(
  "report_fact",
  {
    id: serial("id").primaryKey(),
    syncRunId: integer("sync_run_id").notNull(),
    realmId: text("realm_id").notNull(),
    report: text("report").notNull(), // ProfitAndLoss | BalanceSheet | CashFlow
    basis: text("basis").notNull().default("Accrual"),
    periodStart: date("period_start").notNull(),
    periodEnd: date("period_end").notNull(),
    accountId: text("account_id").notNull(),
    section: text("section"), // top-level report group: Income, COGS, Expenses, ... (P&L sign fallback)
    classId: text("class_id"),
    amount: numeric("amount", { precision: 18, scale: 2 }).notNull(),
    syncedAt: ts("synced_at").notNull().defaultNow(),
  },
  (t) => [index("report_fact_lookup_idx").on(t.realmId, t.report, t.periodEnd, t.syncRunId)],
);

export const agingBucket = pgTable("aging_bucket", {
  id: serial("id").primaryKey(),
  syncRunId: integer("sync_run_id").notNull(),
  realmId: text("realm_id").notNull(),
  kind: text("kind").notNull(), // AR | AP
  asOf: date("as_of").notNull(),
  partyId: text("party_id"),
  partyName: text("party_name"),
  bucket: text("bucket").notNull(),
  amount: numeric("amount", { precision: 18, scale: 2 }).notNull(),
  syncedAt: ts("synced_at").notNull().defaultNow(),
});

export const openItem = pgTable("open_item", {
  id: serial("id").primaryKey(),
  syncRunId: integer("sync_run_id").notNull(),
  realmId: text("realm_id").notNull(),
  kind: text("kind").notNull(), // Invoice | Bill
  txnId: text("txn_id").notNull(),
  docNumber: text("doc_number"),
  party: text("party"),
  dueDate: date("due_date"),
  balance: numeric("balance", { precision: 18, scale: 2 }).notNull(),
  memo: text("memo"),
  syncedAt: ts("synced_at").notNull().defaultNow(),
});

export const vendorSpend = pgTable("vendor_spend", {
  id: serial("id").primaryKey(),
  syncRunId: integer("sync_run_id").notNull(),
  realmId: text("realm_id").notNull(),
  vendorId: text("vendor_id").notNull(),
  vendorName: text("vendor_name").notNull(),
  is1099: boolean("is_1099").notNull().default(false),
  period: text("period").notNull(),
  amount: numeric("amount", { precision: 18, scale: 2 }).notNull(),
  txnCount: integer("txn_count"),
  syncedAt: ts("synced_at").notNull().defaultNow(),
});

/** Section totals from summary reports (e.g. NetIncome per month), for tie-out checks. */
export const reportTotal = pgTable(
  "report_total",
  {
    id: serial("id").primaryKey(),
    syncRunId: integer("sync_run_id").notNull(),
    realmId: text("realm_id").notNull(),
    report: text("report").notNull(),
    section: text("section").notNull(), // QBO row group: NetIncome, TotalAssets, ...
    periodStart: date("period_start").notNull(),
    periodEnd: date("period_end").notNull(),
    amount: numeric("amount", { precision: 18, scale: 2 }).notNull(),
    syncedAt: ts("synced_at").notNull().defaultNow(),
  },
  (t) => [index("report_total_lookup_idx").on(t.realmId, t.report, t.section, t.syncRunId)],
);

/** GeneralLedger transaction lines (Notes Receivable / Payable activity, cash bridge). */
export const glLine = pgTable(
  "gl_line",
  {
    id: serial("id").primaryKey(),
    syncRunId: integer("sync_run_id").notNull(),
    realmId: text("realm_id").notNull(),
    accountId: text("account_id").notNull(),
    txnDate: date("txn_date").notNull(),
    txnType: text("txn_type"),
    txnId: text("txn_id"),
    docNumber: text("doc_number"),
    party: text("party"),
    memo: text("memo"),
    splitAccountId: text("split_account_id"),
    amount: numeric("amount", { precision: 18, scale: 2 }).notNull(),
    syncedAt: ts("synced_at").notNull().defaultNow(),
  },
  (t) => [index("gl_line_lookup_idx").on(t.realmId, t.accountId, t.syncRunId)],
);

/** Company preferences that Books Health needs (closing date, fiscal year start). */
export const companyPref = pgTable("company_pref", {
  id: serial("id").primaryKey(),
  syncRunId: integer("sync_run_id").notNull(),
  realmId: text("realm_id").notNull(),
  fiscalYearStartMonth: text("fiscal_year_start_month"),
  bookCloseDate: date("book_close_date"),
  syncedAt: ts("synced_at").notNull().defaultNow(),
});

/**
 * Values QuickBooks doesn't hold. entity_key = "all" for company-wide values.
 * Keys: loc_limit, min_cash, tax_rate, budget_2026 …  (decisions.md Pending #2–#4)
 */
export const manualInput = pgTable(
  "manual_input",
  {
    entityKey: text("entity_key").notNull(),
    key: text("key").notNull(),
    value: jsonb("value").notNull(),
    updatedBy: text("updated_by").notNull(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.entityKey, t.key] })],
);
