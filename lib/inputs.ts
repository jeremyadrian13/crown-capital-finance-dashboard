// Values QuickBooks doesn't hold, entered per entity on /settings/inputs and
// stored in manual_input (decisions.md Pending #2–#4). Pure helpers here;
// the loader below reads the database.

import { and, eq, inArray } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { manualInput } from "@/lib/db/schema";
import type { EntityKey } from "@/lib/entities";

export const TAX_TREATMENTS = [
  { key: "pass_through", label: "Pass-through (partnership / LLC)" },
  { key: "c_corp", label: "C corporation" },
  { key: "reit", label: "REIT (taxed on undistributed income)" },
] as const;
export type TaxTreatment = (typeof TAX_TREATMENTS)[number]["key"];

export const BUDGET_LINES = [
  { key: "revenue", label: "Revenue" },
  { key: "opex", label: "Operating expense" },
  { key: "net_income", label: "Net income" },
  { key: "points", label: "Origination points" },
] as const;
export type BudgetLine = (typeof BUDGET_LINES)[number]["key"];
export type Budget = Record<BudgetLine, (number | null)[]>; // 12 months, Jan..Dec

/** Prototype placeholders, shown with a "placeholder" label until real values are entered. */
export const PLACEHOLDERS = { loc_limit: 4_000_000, min_cash: 750_000 } as const;

export const budgetKey = (year: number) => `budget_${year}`;
export const SCALAR_KEYS = ["loc_limit", "loc_rate", "min_cash", "tax_treatment", "tax_rate"] as const;

/** "$4,000,000", "4m", "750k", "1.25M" → number. "" → null. Throws on junk or negatives. */
export function parseMoney(raw: string): number | null {
  const s = raw.trim().replace(/[$,\s]/g, "").toLowerCase();
  if (!s) return null;
  const m = /^(\d+(?:\.\d+)?)([km])?$/.exec(s);
  if (!m) throw new Error(`"${raw}" isn't a dollar amount`);
  const n = Number(m[1]) * (m[2] === "m" ? 1_000_000 : m[2] === "k" ? 1_000 : 1);
  return Math.round(n * 100) / 100;
}

/** Signed money for budget cells (net income can be negative): "(1,200)" or "-1200". */
export function parseSignedMoney(raw: string): number | null {
  const t = raw.trim();
  const neg = /^\(.*\)$/.test(t) || t.startsWith("-");
  const v = parseMoney(t.replace(/^[(-]|\)$/g, ""));
  return v === null ? null : neg ? -v : v;
}

/** "21" or "21%" → 0.21 (always read as a percent). "" → null. */
export function parsePercent(raw: string): number | null {
  const s = raw.trim().replace(/[%\s]/g, "");
  if (!s) return null;
  if (!/^\d+(\.\d+)?$/.test(s)) throw new Error(`"${raw}" isn't a percentage`);
  const n = Number(s);
  if (n > 100) throw new Error(`${raw} is over 100%`);
  return Math.round(n * 1000) / 100000; // keep 3 decimals of a percent
}

export type InputValues = {
  loc_limit: number | null;
  loc_rate: number | null;
  min_cash: number | null;
  tax_treatment: TaxTreatment | null;
  tax_rate: number | null;
  budget: Budget | null;
  meta: Record<string, { updatedBy: string; updatedAt: Date }>;
};

export const emptyBudget = (): Budget =>
  Object.fromEntries(BUDGET_LINES.map((l) => [l.key, Array.from({ length: 12 }, () => null)])) as Budget;

export async function loadInputs(entity: EntityKey, year: number): Promise<InputValues> {
  const keys = [...SCALAR_KEYS, budgetKey(year), "owner_names", "reimbursement_split"];
  const rows = await getDb()
    .select()
    .from(manualInput)
    .where(and(eq(manualInput.entityKey, entity), inArray(manualInput.key, keys)));
  const get = (k: string) => rows.find((r) => r.key === k)?.value;
  const num = (k: string) => (typeof get(k) === "number" ? (get(k) as number) : null);
  const treatment = get("tax_treatment");
  return {
    loc_limit: num("loc_limit"),
    loc_rate: num("loc_rate"),
    min_cash: num("min_cash"),
    tax_treatment: TAX_TREATMENTS.some((t) => t.key === treatment) ? (treatment as TaxTreatment) : null,
    tax_rate: num("tax_rate"),
    budget: (get(budgetKey(year)) as Budget | undefined) ?? null,
    meta: Object.fromEntries(rows.map((r) => [r.key === budgetKey(year) ? "budget" : r.key, { updatedBy: r.updatedBy, updatedAt: r.updatedAt }])),
  };
}

/** Effective values for metrics: entered value, else the labeled placeholder. */
export function withPlaceholders(v: InputValues) {
  return {
    locLimit: v.loc_limit ?? PLACEHOLDERS.loc_limit,
    locLimitIsPlaceholder: v.loc_limit === null,
    minCash: v.min_cash ?? PLACEHOLDERS.min_cash,
    minCashIsPlaceholder: v.min_cash === null,
  };
}

/** Owners as named on payroll checks (Owner Comp tab), stored per entity. */
export const OWNER_NAMES_KEY = "owner_names";
export async function loadOwnerNames(entity: EntityKey): Promise<string[]> {
  const [row] = await getDb().select().from(manualInput).where(and(eq(manualInput.entityKey, entity), eq(manualInput.key, OWNER_NAMES_KEY)));
  return Array.isArray(row?.value) ? (row.value as unknown[]).filter((x): x is string => typeof x === "string") : [];
}

/** The personal expense reimbursement split (Owner Comp tab), stored per entity. */
export const SPLIT_KEY = "reimbursement_split";
export async function loadSplit(entity: EntityKey): Promise<{ account: string; amount: number }[]> {
  const [row] = await getDb().select().from(manualInput).where(and(eq(manualInput.entityKey, entity), eq(manualInput.key, SPLIT_KEY)));
  return Array.isArray(row?.value)
    ? (row.value as unknown[]).filter((x): x is { account: string; amount: number } => !!x && typeof (x as { account?: unknown }).account === "string" && typeof (x as { amount?: unknown }).amount === "number")
    : [];
}

/** Per-property amounts for the REO tab, stored per entity until Lendr is connected:
 *  anticipated sale prices, and fees/payments uncollected at foreclosure (Lendr payoff date). */
export const SALE_PRICES_KEY = "reo_sale_prices";
export const UNCOLLECTED_KEY = "reo_uncollected";
export type SalePrice = { address: string; price: number | null; note?: string };
export type Uncollected = { address: string; amount: number; payoff: string | null };
async function loadList(entity: EntityKey, key: string): Promise<Record<string, unknown>[]> {
  const [row] = await getDb().select().from(manualInput).where(and(eq(manualInput.entityKey, entity), eq(manualInput.key, key)));
  return Array.isArray(row?.value) ? (row.value as unknown[]).filter((x): x is Record<string, unknown> => !!x && typeof x === "object" && typeof (x as { address?: unknown }).address === "string") : [];
}
export async function loadSalePrices(entity: EntityKey): Promise<SalePrice[]> {
  // A note alone (no price yet), e.g. "Rented until the lease ends", is kept too.
  const note = (x: Record<string, unknown>) => (typeof x.note === "string" && x.note ? x.note : null);
  return (await loadList(entity, SALE_PRICES_KEY)).filter((x) => typeof x.price === "number" || note(x))
    .map((x) => ({ address: x.address as string, price: typeof x.price === "number" ? x.price : null, ...(note(x) ? { note: note(x)! } : {}) }));
}
export async function loadUncollected(entity: EntityKey): Promise<Uncollected[]> {
  return (await loadList(entity, UNCOLLECTED_KEY)).filter((x) => typeof x.amount === "number").map((x) => ({ address: x.address as string, amount: x.amount as number, payoff: typeof x.payoff === "string" ? x.payoff : null }));
}
