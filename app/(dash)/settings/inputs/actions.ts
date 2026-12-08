"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { and, eq } from "drizzle-orm";
import { isEntityKey, type EntityKey } from "@/lib/entities";
import { requireAdmin } from "@/lib/session";
import { getDb } from "@/lib/db";
import { manualInput } from "@/lib/db/schema";
import { parseOwnerNames, parseSplit } from "@/lib/fin/owner";
import {
  BUDGET_LINES, budgetKey, OWNER_NAMES_KEY, SPLIT_KEY, emptyBudget, parseMoney, parsePercent, parseSignedMoney, TAX_TREATMENTS, type Budget,
} from "@/lib/inputs";

const PAGE = "/settings/inputs";

function done(entity: EntityKey, params: Record<string, string>): never {
  revalidatePath(PAGE);
  revalidatePath("/", "layout");
  redirect(`${PAGE}?${new URLSearchParams({ entity, ...params })}`);
}

export async function saveInputsAction(form: FormData) {
  const user = await requireAdmin();
  const e = form.get("entity");
  if (!isEntityKey(e)) throw new Error("Unknown entity");
  const entity = e;
  const year = Number(form.get("year"));
  if (!Number.isInteger(year) || year < 2020 || year > 2100) throw new Error("Bad budget year");

  const str = (k: string) => String(form.get(k) ?? "");
  let values: Record<string, unknown>;
  try {
    const treatment = str("tax_treatment");
    if (treatment && !TAX_TREATMENTS.some((t) => t.key === treatment)) throw new Error("Unknown tax treatment");
    const budget: Budget = emptyBudget();
    let anyBudget = false;
    for (const l of BUDGET_LINES) {
      for (let m = 0; m < 12; m++) {
        const v = parseSignedMoney(str(`b:${l.key}:${m}`));
        if (v !== null && l.key !== "net_income" && v < 0) throw new Error(`${l.label} budget can't be negative`);
        budget[l.key][m] = v;
        if (v !== null) anyBudget = true;
      }
    }
    values = {
      loc_limit: parseMoney(str("loc_limit")),
      loc_rate: parsePercent(str("loc_rate")),
      min_cash: parseMoney(str("min_cash")),
      tax_treatment: treatment || null,
      tax_rate: parsePercent(str("tax_rate")),
      [budgetKey(year)]: anyBudget ? budget : null,
    };
    if (form.has("owner_names")) {
      const owners = parseOwnerNames(str("owner_names"));
      values[OWNER_NAMES_KEY] = owners.length ? owners : null;
    }
    if (form.has("reimbursement_split")) {
      const split = parseSplit(str("reimbursement_split"));
      values[SPLIT_KEY] = split.length ? split : null;
    }
  } catch (err) {
    done(entity, { error: `Not saved: ${err instanceof Error ? err.message : String(err)}` });
  }

  const db = getDb();
  const existing = new Map(
    (await db.select().from(manualInput).where(eq(manualInput.entityKey, entity))).map((r) => [r.key, r.value]),
  );
  let changed = 0;
  for (const [key, value] of Object.entries(values)) {
    const cur = existing.get(key);
    if (value === null) {
      if (cur !== undefined) {
        await db.delete(manualInput).where(and(eq(manualInput.entityKey, entity), eq(manualInput.key, key)));
        changed++;
      }
      continue;
    }
    if (JSON.stringify(cur) === JSON.stringify(value)) continue;
    await db
      .insert(manualInput)
      .values({ entityKey: entity, key, value, updatedBy: user.email })
      .onConflictDoUpdate({ target: [manualInput.entityKey, manualInput.key], set: { value, updatedBy: user.email, updatedAt: new Date() } });
    changed++;
  }
  done(entity, { notice: changed ? `Saved ${changed} change${changed === 1 ? "" : "s"}.` : "No changes to save." });
}
