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

export type SuggestInput = { name: string; accountType: string | null; accountSubtype: string | null; fullyQualifiedName?: string | null };

/**
 * Automatic mapping for an account with no mapping of its own, from its QBO
 * account type, detail type (AccountSubType) and full name including parents
 * ("Loans Receivable:123 Example St"). The dashboard uses it until an admin
 * sets a mapping; the mapping screen shows it as "Automatic".
 */
export function suggestMapping(a: SuggestInput): { group: string; line: string } | null {
  const n = (a.fullyQualifiedName || a.name).toLowerCase();
  const st = a.accountSubtype ?? "";
  const has = (re: RegExp) => re.test(n);
  switch (a.accountType) {
    case "Bank":
      return { group: "assets", line: "Cash & equivalents" };
    case "Accounts Receivable":
      return { group: "assets", line: "Accounts receivable" };
    case "Other Current Asset":
    case "Other Asset":
    case "Fixed Asset":
      if (st === "Investment_MortgageRealEstateLoans" || has(/notes? receivable|loans? receivable|mortgage loan/)) return { group: "assets", line: "Notes receivable — loans" };
      if (has(/interest/) && has(/receivable|accrued/)) return { group: "assets", line: "Accrued interest receivable" };
      if (has(/\bnote|\bloan/) && !has(/payable|escrow|reserve/)) return { group: "assets", line: "Notes receivable — loans" };
      return { group: "assets", line: "Other assets" };
    case "Accounts Payable":
      return { group: "liabilities", line: "Accounts payable" };
    case "Credit Card":
    case "Other Current Liability":
    case "Long Term Liability":
      if (st === "LineOfCredit" || has(/line of credit|\bloc\b/)) return { group: "liabilities", line: "Line of credit" };
      if (has(/interest/)) return { group: "liabilities", line: "Accrued interest payable" };
      if (st === "NotesPayable" || has(/\bnotes?\b|investor/)) return { group: "liabilities", line: "Investor notes payable" };
      return { group: "liabilities", line: "Other liabilities" };
    case "Equity":
      return { group: "equity", line: "Members' equity" };
    case "Income":
      if (has(/management fee/)) return { group: "revenue", line: "Other revenue" };
      if (has(/point|origination/)) return { group: "revenue", line: "Origination points" };
      if (has(/extension/)) return { group: "revenue", line: "Extension fees" };
      if (has(/late|default|\bnsf\b/)) return { group: "revenue", line: "Late & default fees" };
      if (has(/insurance|bank interest/)) return { group: "revenue", line: "Other revenue" };
      // QBO puts most income accounts under ServiceFeeIncome by default, so names decide here.
      if (has(/interest/) || st === "InterestEarned") return { group: "revenue", line: "Interest income — loans" };
      if (has(/\bdoc|processing|underwriting|appraisal|draw fee|service fee|wire fee|inspection fee|legal fee|filing|prep/)) return { group: "revenue", line: "Processing & doc fees" };
      return { group: "revenue", line: "Other revenue" };
    case "Cost of Goods Sold":
      if (has(/line of credit|\bloc\b/)) return { group: "cost_of_revenue", line: "Line of credit interest" };
      if (has(/broker|referral|commission/)) return { group: "cost_of_revenue", line: "Broker commissions" };
      return { group: "cost_of_revenue", line: "Investor note interest" };
    case "Expense":
      // Cost of funds and origination costs sit above operating expense for a lender.
      if (has(/commission|broker|referral/)) return { group: "cost_of_revenue", line: "Broker commissions" };
      // Investor-side interest and preferred returns are the cost of investor capital (confirmed Dec 8, 2026);
      // other interest paid is line of credit interest (Resources pays the LOC).
      if (st === "InterestPaid" || has(/interest expense|pref(erred)? return/)) {
        return has(/investor|\bnotes?\b|pref(erred)? return/) ? { group: "cost_of_revenue", line: "Investor note interest" } : { group: "cost_of_revenue", line: "Line of credit interest" };
      }
      if (st === "PayrollExpenses" || has(/payroll|wage|salar|benefit/)) return { group: "opex", line: "Payroll & benefits" };
      if (st === "LegalProfessionalFees" || has(/legal|professional|accounting|filing fee/)) return { group: "opex", line: "Legal & professional" };
      if (has(/software|subscription|\bdata\b/)) return { group: "opex", line: "Software & data" };
      if (st === "AdvertisingPromotional" || has(/advertis|marketing|promotion/)) return { group: "opex", line: "Marketing" };
      if (["RentOrLeaseOfBuildings", "Utilities", "SuppliesMaterials", "OfficeExpenses"].includes(st) || has(/\brent\b|office|utilities|supplies/)) return { group: "opex", line: "Rent & office" };
      if (st === "Insurance" || has(/insurance/)) return { group: "opex", line: "Insurance" };
      if (has(/inspection|servicing/)) return { group: "opex", line: "Servicing & inspections" };
      if (["Travel", "TravelMeals", "EntertainmentMeals", "Entertainment", "Auto"].includes(st) || has(/travel|meal|entertainment|airfare|lodging|hotel|vehicle|mileage/)) return { group: "opex", line: "Travel & meals" };
      if (st === "BankCharges" || has(/bank|wire|charge/)) return { group: "opex", line: "Bank & wire fees" };
      return { group: "opex", line: "Other" };
    case "Other Income":
      if (has(/interest/)) return { group: "other_income", line: "Interest on deposits" };
      return { group: "other_income", line: "Other income" };
    case "Other Expense":
      if (has(/income tax/)) return { group: "other_expense", line: "Income tax" };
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
export type EffectiveMap = OwnMap & {
  inheritedFrom: string | null;
  /** True when no admin mapping applies and the line comes from suggestMapping. */
  auto?: boolean;
  /** Why an automatic mapping is flagged intercompany. */
  icReason?: string;
};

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

/**
 * Fills in an automatic mapping (suggestMapping, sign as in QuickBooks) for every
 * account that has neither its own mapping nor an inherited one. `autoIc` flags
 * automatic mappings as intercompany, with the reason.
 */
export function withAutoMaps(
  accounts: (SuggestInput & { accountId: string })[],
  resolved: Map<string, EffectiveMap>,
  autoIc: Map<string, string> = new Map(),
): Map<string, EffectiveMap> {
  const out = new Map(resolved);
  for (const a of accounts) {
    if (out.has(a.accountId)) continue;
    const s = suggestMapping(a);
    if (!s) continue;
    const ic = autoIc.get(a.accountId);
    out.set(a.accountId, { ...s, sign: 1, isIntercompany: !!ic, inheritedFrom: null, auto: true, ...(ic ? { icReason: ic } : {}) });
  }
  return out;
}
