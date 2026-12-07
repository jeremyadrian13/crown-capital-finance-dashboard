// Dashboard line catalogue (HANDOFF §5) and the net income tie-out.
// Pure module: no database or network access.

export type Statement = "PL" | "BS";

export type DashboardGroup = {
  key: string;
  label: string;
  statement: Statement;
  /** P&L only: +1 adds to net income, -1 subtracts. */
  direction: 1 | -1;
  lines: string[];
};

export const DASHBOARD_GROUPS: DashboardGroup[] = [
  {
    key: "revenue", label: "Revenue", statement: "PL", direction: 1,
    lines: ["Interest income — loans", "Origination points", "Extension fees", "Late & default fees", "Processing & doc fees", "Other revenue"],
  },
  {
    key: "cost_of_revenue", label: "Cost of revenue", statement: "PL", direction: -1,
    lines: ["Investor note interest", "Line of credit interest", "Broker commissions"],
  },
  {
    key: "opex", label: "Operating expense", statement: "PL", direction: -1,
    lines: ["Payroll & benefits", "Legal & professional", "Software & data", "Marketing", "Rent & office", "Insurance", "Servicing & inspections", "Travel & meals", "Bank & wire fees", "Other"],
  },
  { key: "other_income", label: "Other income", statement: "PL", direction: 1, lines: ["Interest on deposits", "Other income"] },
  { key: "other_expense", label: "Other expense", statement: "PL", direction: -1, lines: ["Other expense", "Income tax"] },
  {
    key: "assets", label: "Assets", statement: "BS", direction: 1,
    lines: ["Cash & equivalents", "Notes receivable — loans", "Accrued interest receivable", "Accounts receivable", "Other assets"],
  },
  {
    key: "liabilities", label: "Liabilities", statement: "BS", direction: 1,
    lines: ["Investor notes payable", "Line of credit", "Accrued interest payable", "Accounts payable", "Other liabilities"],
  },
  { key: "equity", label: "Equity", statement: "BS", direction: 1, lines: ["Members' equity"] },
];

export const groupByKey = (key: string) => DASHBOARD_GROUPS.find((g) => g.key === key);

export function isValidLine(group: string, line: string): boolean {
  return !!groupByKey(group)?.lines.includes(line);
}

/** Parses a "group|line" form value; "" means no mapping of its own. Throws on unknown or wrong-statement lines. */
export function parseLineValue(v: string, isPl: boolean): { group: string; line: string } | null {
  if (!v) return null;
  const i = v.indexOf("|");
  const group = v.slice(0, i);
  const line = v.slice(i + 1);
  if (i < 0 || !isValidLine(group, line)) throw new Error(`Unknown dashboard line: ${v}`);
  if ((groupByKey(group)!.statement === "PL") !== isPl) throw new Error(`"${line}" belongs on the other statement for this account`);
  return { group, line };
}

const PL_TYPES = new Set(["Income", "Other Income", "Cost of Goods Sold", "Expense", "Other Expense"]);
export const isPlAccountType = (t: string | null | undefined) => !!t && PL_TYPES.has(t);

/** Net-income direction of a top-level P&L section as QBO names it. */
export function sectionDirection(section: string | null | undefined): 1 | -1 | 0 {
  switch (section) {
    case "Income":
    case "OtherIncome":
      return 1;
    case "COGS":
    case "Expenses":
    case "OtherExpenses":
      return -1;
    default:
      return 0;
  }
}

/** Suggested mapping for an unmapped account, from its QBO type and name. Admin confirms it. */
export function suggestMapping(a: { name: string; accountType: string | null; accountSubtype: string | null }): { group: string; line: string } | null {
  const n = a.name.toLowerCase();
  switch (a.accountType) {
    case "Bank":
      return { group: "assets", line: "Cash & equivalents" };
    case "Accounts Receivable":
      return { group: "assets", line: "Accounts receivable" };
    case "Other Current Asset":
    case "Other Asset":
    case "Fixed Asset":
      if (/note|loan/.test(n)) return { group: "assets", line: "Notes receivable — loans" };
      if (/interest/.test(n)) return { group: "assets", line: "Accrued interest receivable" };
      return { group: "assets", line: "Other assets" };
    case "Accounts Payable":
      return { group: "liabilities", line: "Accounts payable" };
    case "Credit Card":
    case "Other Current Liability":
    case "Long Term Liability":
      if (/line of credit|\bloc\b/.test(n)) return { group: "liabilities", line: "Line of credit" };
      if (/interest/.test(n)) return { group: "liabilities", line: "Accrued interest payable" };
      if (/note|investor/.test(n)) return { group: "liabilities", line: "Investor notes payable" };
      return { group: "liabilities", line: "Other liabilities" };
    case "Equity":
      return { group: "equity", line: "Members' equity" };
    case "Income":
      if (/point|origination/.test(n)) return { group: "revenue", line: "Origination points" };
      if (/extension/.test(n)) return { group: "revenue", line: "Extension fees" };
      if (/late|default/.test(n)) return { group: "revenue", line: "Late & default fees" };
      if (/doc|processing|underwriting/.test(n)) return { group: "revenue", line: "Processing & doc fees" };
      if (/interest/.test(n)) return { group: "revenue", line: "Interest income — loans" };
      return { group: "revenue", line: "Other revenue" };
    case "Cost of Goods Sold":
      if (/line of credit|\bloc\b/.test(n)) return { group: "cost_of_revenue", line: "Line of credit interest" };
      if (/broker|referral/.test(n)) return { group: "cost_of_revenue", line: "Broker commissions" };
      return { group: "cost_of_revenue", line: "Investor note interest" };
    case "Expense":
      if (/payroll|wage|salar|benefit/.test(n)) return { group: "opex", line: "Payroll & benefits" };
      if (/legal|professional|accounting/.test(n)) return { group: "opex", line: "Legal & professional" };
      if (/software|subscription|data/.test(n)) return { group: "opex", line: "Software & data" };
      if (/advertis|marketing|promotion/.test(n)) return { group: "opex", line: "Marketing" };
      if (/rent|office|utilities/.test(n)) return { group: "opex", line: "Rent & office" };
      if (/insurance/.test(n)) return { group: "opex", line: "Insurance" };
      if (/inspection|servic/.test(n)) return { group: "opex", line: "Servicing & inspections" };
      if (/travel|meal|entertainment/.test(n)) return { group: "opex", line: "Travel & meals" };
      if (/bank|wire|charge/.test(n)) return { group: "opex", line: "Bank & wire fees" };
      return { group: "opex", line: "Other" };
    case "Other Income":
      if (/interest/.test(n)) return { group: "other_income", line: "Interest on deposits" };
      return { group: "other_income", line: "Other income" };
    case "Other Expense":
      if (/tax/.test(n)) return { group: "other_expense", line: "Income tax" };
      return { group: "other_expense", line: "Other expense" };
    default:
      return null;
  }
}

// ---- Net income tie-out ----

export type PlFact = { accountId: string; section: string | null; periodStart: string; amount: number };
export type MapEntry = { group: string; sign: number };

export type NetIncomeCheck = {
  ok: boolean;
  months: { periodStart: string; qbo: number; mapped: number; diff: number }[];
  /** P&L accounts with activity in the window and no mapping. */
  unmapped: string[];
};

const r2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Mapped net income per month = Σ amount × map.sign × group direction.
 * Unmapped accounts fall back to their QBO section's direction (and are listed);
 * an account mapped to a balance-sheet group contributes nothing, so a wrong
 * mapping shows up as a mismatch. Mismatch tolerance is half a cent.
 */
export function checkNetIncome(facts: PlFact[], qboNetIncome: Map<string, number>, maps: Map<string, MapEntry>): NetIncomeCheck {
  const mapped = new Map<string, number>();
  const unmapped = new Set<string>();
  for (const f of facts) {
    const m = maps.get(f.accountId);
    let factor: number;
    if (m) {
      const g = groupByKey(m.group);
      factor = g && g.statement === "PL" ? g.direction * m.sign : 0;
    } else {
      factor = sectionDirection(f.section);
      if (f.amount !== 0) unmapped.add(f.accountId);
    }
    mapped.set(f.periodStart, (mapped.get(f.periodStart) ?? 0) + f.amount * factor);
  }
  const periods = new Set([...qboNetIncome.keys(), ...mapped.keys()]);
  const months = [...periods].sort().map((p) => {
    const qbo = r2(qboNetIncome.get(p) ?? 0);
    const m = r2(mapped.get(p) ?? 0);
    return { periodStart: p, qbo, mapped: m, diff: r2(m - qbo) };
  });
  return { ok: months.every((x) => Math.abs(x.diff) < 0.005), months, unmapped: [...unmapped].sort() };
}

// ---- Parent roll-up ----

export type OwnMap = MapEntry & { line: string; isIntercompany: boolean };
export type EffectiveMap = OwnMap & { inheritedFrom: string | null };

/**
 * An account without its own mapping inherits the nearest mapped ancestor's
 * (loan sub-accounts roll up to "Notes receivable — loans" via the parent).
 */
export function resolveMaps(
  accounts: { accountId: string; parentAccountId: string | null }[],
  own: Map<string, OwnMap>,
): Map<string, EffectiveMap> {
  const parent = new Map(accounts.map((a) => [a.accountId, a.parentAccountId]));
  const out = new Map<string, EffectiveMap>();
  for (const a of accounts) {
    const seen = new Set<string>();
    let cur: string | null = a.accountId;
    while (cur && !seen.has(cur)) {
      seen.add(cur);
      const m = own.get(cur);
      if (m) {
        out.set(a.accountId, { ...m, inheritedFrom: cur === a.accountId ? null : cur });
        break;
      }
      cur = parent.get(cur) ?? null;
    }
  }
  return out;
}
