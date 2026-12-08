// Automatic intercompany detection across the three company files. Pure:
// lib/intercompany-load.ts reads each entity's latest successful sync and
// hands the rows in. Used only where an admin hasn't set a mapping.

import { ENTITIES, type EntityKey } from "@/lib/entities";

export type IcAccount = { accountId: string; name: string; fullyQualifiedName?: string | null; accountType: string | null };
export type IcEntity = {
  entity: EntityKey;
  accounts: IcAccount[];
  /** P&L facts: amounts signed as QBO reports them (income and expense both positive). */
  pl: { accountId: string; periodStart: string; amount: number }[];
  /** Balance sheet facts (any periods; the latest period common to all entities is used). */
  bs: { accountId: string; periodStart: string; amount: number }[];
};

/** Account names that point at a sister company. */
const NAME_PATTERNS: Record<EntityKey, RegExp> = {
  resources: /crown capital resources/i,
  fund: /income fund/i,
  reit: /\breit\b/i,
};

const INCOME = new Set(["Income", "Other Income"]);
const EXPENSE = new Set(["Expense", "Other Expense", "Cost of Goods Sold"]);
const ASSET = new Set(["Bank", "Accounts Receivable", "Other Current Asset", "Fixed Asset", "Other Asset"]);
const CLAIM = new Set(["Accounts Payable", "Credit Card", "Other Current Liability", "Long Term Liability", "Equity"]);

/** Smallest amounts worth matching: below these an exact match could be chance. */
export const MIN_PL_MATCH = 1_000;
export const MIN_BS_MATCH = 10_000;

const short = (k: EntityKey) => ENTITIES.find((e) => e.key === k)!.short;
const usd = (v: number) => `$${Math.round(Math.abs(v)).toLocaleString("en-US")}`;

/**
 * Flags an account as intercompany when
 *  - its name (or a parent's) names a sister company (not bank or card accounts, which are
 *    often named for the account holder), or
 *  - its total over the months every entity has synced equals, to the cent, exactly one account
 *    on the opposite side in a sister company (income ↔ expense; asset ↔ liability/equity),
 *    and that account matches only it. Whole-thousand amounts are skipped: they coincide too easily.
 * Returns entity → accountId → reason.
 */
export function detectIntercompany(entities: IcEntity[]): Map<EntityKey, Map<string, string>> {
  const out = new Map<EntityKey, Map<string, string>>(entities.map((e) => [e.entity, new Map()]));
  const flag = (e: EntityKey, id: string, why: string) => {
    const m = out.get(e)!;
    if (!m.has(id)) m.set(id, why);
  };
  const names = new Map<string, string>();
  const keyOf = (e: EntityKey, id: string) => `${e}\u0000${id}`;

  for (const e of entities) {
    for (const a of e.accounts) {
      names.set(keyOf(e.entity, a.accountId), a.name);
      if (a.accountType === "Bank" || a.accountType === "Credit Card") continue;
      const full = a.fullyQualifiedName || a.name;
      for (const other of entities) {
        if (other.entity !== e.entity && NAME_PATTERNS[other.entity].test(full)) flag(e.entity, a.accountId, `Name refers to ${short(other.entity)}`);
      }
    }
  }
  if (entities.length < 2) return out;

  const common = (rows: (e: IcEntity) => { periodStart: string }[]) => {
    const sets = entities.map((e) => new Set(rows(e).map((r) => r.periodStart)));
    return [...sets[0]].filter((p) => sets.every((s) => s.has(p))).sort();
  };
  const plMonths = new Set(common((e) => e.pl));
  const bsLatest = common((e) => e.bs).at(-1);

  type Side = { entity: EntityKey; accountId: string; amount: number };
  const sides = (statement: "pl" | "bs", a: Set<string>, b: Set<string>, min: number) => {
    const left: Side[] = [];
    const right: Side[] = [];
    for (const e of entities) {
      const type = new Map(e.accounts.map((x) => [x.accountId, x.accountType ?? ""]));
      const total = new Map<string, number>();
      for (const f of e[statement]) {
        if (statement === "pl" ? !plMonths.has(f.periodStart) : f.periodStart !== bsLatest) continue;
        total.set(f.accountId, (total.get(f.accountId) ?? 0) + f.amount);
      }
      for (const [id, amt] of total) {
        if (Math.abs(amt) < min || Math.abs(amt) % 1000 < 0.005) continue;
        const t = type.get(id) ?? "";
        if (a.has(t)) left.push({ entity: e.entity, accountId: id, amount: amt });
        else if (b.has(t)) right.push({ entity: e.entity, accountId: id, amount: amt });
      }
    }
    const same = (x: Side, y: Side) => x.entity !== y.entity && Math.abs(x.amount - y.amount) < 0.005;
    for (const l of left) {
      const hits = right.filter((r) => same(l, r));
      if (hits.length !== 1) continue;
      const r = hits[0];
      if (left.filter((x) => same(x, r)).length !== 1) continue;
      flag(l.entity, l.accountId, `Matches ${short(r.entity)} · ${names.get(keyOf(r.entity, r.accountId)) ?? r.accountId} (${usd(r.amount)})`);
      flag(r.entity, r.accountId, `Matches ${short(l.entity)} · ${names.get(keyOf(l.entity, l.accountId)) ?? l.accountId} (${usd(l.amount)})`);
    }
  };
  if (plMonths.size) sides("pl", INCOME, EXPENSE, MIN_PL_MATCH);
  if (bsLatest) sides("bs", ASSET, CLAIM, MIN_BS_MATCH);
  return out;
}

/** The sister company a detection reason points at ("Matches REIT LLC · …", "Name refers to REIT LLC"). */
export function icPartner(reason: string): EntityKey | null {
  const m = /^(?:Name refers to|Matches) (.+?)(?: · |$)/.exec(reason);
  return m ? ENTITIES.find((e) => e.short === m[1])?.key ?? null : null;
}

/**
 * Intercompany among a subset of companies: what detection finds within the subset,
 * plus any match found across every company whose partner is also in the subset
 * (the full set's shorter common window can match where the subset's longer one doesn't).
 */
export function subsetIntercompany(all: IcEntity[], keep: Set<EntityKey>): Map<EntityKey, Map<string, string>> {
  const out = detectIntercompany(all.filter((e) => keep.has(e.entity)));
  for (const [entity, ids] of detectIntercompany(all)) {
    if (!keep.has(entity)) continue;
    for (const [id, why] of ids) {
      const p = icPartner(why);
      if (p && keep.has(p) && !out.get(entity)!.has(id)) out.get(entity)!.set(id, why);
    }
  }
  return out;
}
