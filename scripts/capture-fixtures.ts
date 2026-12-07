/**
 * Dev tool: capture real QuickBooks sandbox responses as parser test fixtures.
 * Every call goes through lib/qbo/client.ts (GET only). Sandbox data only:
 * refuses to run unless QBO_ENV=sandbox.
 *
 *   npx tsx --env-file=.env.local scripts/capture-fixtures.ts [entity]
 */
import fs from "node:fs";
import path from "node:path";
import { report, query, preferences } from "@/lib/qbo/client";
import { isEntityKey } from "@/lib/entities";

if (process.env.QBO_ENV !== "sandbox") throw new Error("capture-fixtures only runs against the sandbox");
const entity = process.argv[2] ?? "resources";
if (!isEntityKey(entity)) throw new Error(`Unknown entity ${entity}`);

const out = path.resolve("tests/fixtures/qbo");
fs.mkdirSync(out, { recursive: true });
// The repo is public: drop Intuit user IDs (LastModifiedByRef) before writing.
const scrub = (k: string, v: unknown) => (k === "LastModifiedByRef" ? { value: "0" } : v);
const save = (name: string, data: unknown) =>
  fs.writeFileSync(path.join(out, `${name}.json`), JSON.stringify(data, scrub, 2) + "\n");

const end = new Date().toISOString().slice(0, 10);
const startD = new Date();
startD.setUTCMonth(startD.getUTCMonth() - 23, 1);
const start = startD.toISOString().slice(0, 10);
const monthly = { start_date: start, end_date: end, summarize_column_by: "Month", accounting_method: "Accrual" };
const q = new Date();
q.setUTCMonth(q.getUTCMonth() - 3);

const jobs: [string, () => Promise<unknown>][] = [
  ["ProfitAndLoss", () => report(entity, "ProfitAndLoss", monthly)],
  ["BalanceSheet", () => report(entity, "BalanceSheet", monthly)],
  ["CashFlow", () => report(entity, "CashFlow", { start_date: start, end_date: end, summarize_column_by: "Month" })],
  ["AgedReceivables", () => report(entity, "AgedReceivables", { report_date: end })],
  ["AgedPayables", () => report(entity, "AgedPayables", { report_date: end })],
  ["GeneralLedger", () => report(entity, "GeneralLedger", { start_date: q.toISOString().slice(0, 10), end_date: end, accounting_method: "Accrual" })],
  ["VendorExpenses", () => report(entity, "VendorExpenses", { start_date: start, end_date: end, accounting_method: "Accrual" })],
  ["Account", () => query(entity, "SELECT * FROM Account MAXRESULTS 1000")],
  ["Invoice", () => query(entity, "SELECT * FROM Invoice WHERE Balance > '0' MAXRESULTS 1000")],
  ["Bill", () => query(entity, "SELECT * FROM Bill WHERE Balance > '0' MAXRESULTS 1000")],
  ["Vendor", () => query(entity, "SELECT * FROM Vendor MAXRESULTS 1000")],
  ["Preferences", () => preferences(entity)],
];

for (const [name, fn] of jobs) {
  try {
    save(name, await fn());
    console.log(`✓ ${name}`);
  } catch (e) {
    console.log(`✗ ${name}: ${e instanceof Error ? e.message : e}`);
  }
}
process.exit(0);
