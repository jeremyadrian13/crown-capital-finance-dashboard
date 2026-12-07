// Pure parsers for QuickBooks report JSON. No network access here; the
// sync job fetches through lib/qbo/client.ts and hands the JSON in.
//
// Summary reports (ProfitAndLoss, BalanceSheet, CashFlow) are flattened to
// one fact per account ID per period column. Two QBO quirks matter:
//  - A parent account appears as a Section whose Header carries the parent's
//    own direct postings (Summary = header + children). Those header amounts
//    are emitted as facts for the parent's ID so nothing is lost or doubled.
//  - "Net Income" rows inside the Balance Sheet equity section and the Cash
//    Flow operating section have no account ID. They get the synthetic ID
//    NET_INCOME_ID.

export const NET_INCOME_ID = "__net_income";

type Cell = { value?: string; id?: string };
type Row = {
  type?: string;
  group?: string;
  ColData?: Cell[];
  Header?: { ColData?: Cell[] };
  Rows?: { Row?: Row[] };
  Summary?: { ColData?: Cell[] };
};
type Column = {
  ColTitle?: string;
  ColType?: string;
  MetaData?: { Name: string; Value: string }[];
};
export type QboReport = {
  Header?: {
    ReportName?: string;
    ReportBasis?: string;
    StartPeriod?: string;
    EndPeriod?: string;
    Option?: { Name: string; Value: string }[];
  };
  Columns?: { Column?: Column[] };
  Rows?: { Row?: Row[] };
};

export type Period = { index: number; start: string; end: string; title: string };

export type ReportFact = {
  accountId: string;
  accountName: string;
  /** Section group path from the top, e.g. ["Expenses"]. */
  groups: string[];
  periodStart: string;
  periodEnd: string;
  amount: number;
};

export type GroupTotal = {
  group: string;
  periodStart: string;
  periodEnd: string;
  amount: number;
};

export type ParsedSummaryReport = {
  reportName: string;
  basis: string;
  periods: Period[];
  facts: ReportFact[];
  totals: GroupTotal[];
};

export function parseAmount(v: string | undefined): number | null {
  if (v === undefined) return null;
  const s = v.trim();
  if (s === "") return null;
  // QBO returns plain decimals; tolerate commas and (negatives) just in case.
  const neg = /^\(.*\)$/.test(s);
  const n = Number(s.replace(/[(),$]/g, ""));
  if (!Number.isFinite(n)) throw new Error(`Unparseable amount: ${JSON.stringify(v)}`);
  return neg ? -n : n;
}

/** Money columns with a date range. Skips the Account column and the Total column. */
export function reportPeriods(report: QboReport): Period[] {
  const cols = report.Columns?.Column ?? [];
  const out: Period[] = [];
  cols.forEach((c, index) => {
    if (index === 0) return;
    const meta = Object.fromEntries((c.MetaData ?? []).map((m) => [m.Name, m.Value]));
    if (meta.StartDate && meta.EndDate) {
      out.push({ index, start: meta.StartDate, end: meta.EndDate, title: c.ColTitle ?? "" });
    }
  });
  return out;
}

export function parseSummaryReport(report: QboReport): ParsedSummaryReport {
  const periods = reportPeriods(report);
  if (periods.length === 0) throw new Error("Report has no dated columns");
  const facts: ReportFact[] = [];
  const totals: GroupTotal[] = [];

  const emit = (cells: Cell[] | undefined, accountId: string, groups: string[]) => {
    if (!cells) return;
    const name = cells[0]?.value ?? "";
    for (const p of periods) {
      const amt = parseAmount(cells[p.index]?.value);
      if (amt === null || amt === 0) continue;
      facts.push({ accountId, accountName: name, groups, periodStart: p.start, periodEnd: p.end, amount: amt });
    }
  };

  const walk = (rows: Row[], groups: string[]) => {
    for (const row of rows) {
      const isSection = row.type === "Section" || !!row.Rows || !!row.Header || !!row.Summary;
      if (!isSection) {
        const first = row.ColData?.[0];
        if (!first) continue;
        if (first.id) emit(row.ColData, first.id, groups);
        else if (row.group === "NetIncome" || /^net income$/i.test(first.value ?? "")) {
          emit(row.ColData, NET_INCOME_ID, groups);
        } else if (row.ColData?.slice(1).some((c) => (parseAmount(c.value) ?? 0) !== 0)) {
          throw new Error(`Row without an account ID: ${JSON.stringify(first.value)}`);
        }
        continue;
      }
      const path = row.group ? [...groups, row.group] : groups;
      const headerId = row.Header?.ColData?.[0]?.id;
      if (headerId) emit(row.Header?.ColData, headerId, path);
      if (row.Rows?.Row) walk(row.Rows.Row, path);
      if (row.group && row.Summary?.ColData) {
        for (const p of periods) {
          const amt = parseAmount(row.Summary.ColData[p.index]?.value) ?? 0;
          totals.push({ group: row.group, periodStart: p.start, periodEnd: p.end, amount: amt });
        }
      }
    }
  };
  walk(report.Rows?.Row ?? [], []);

  return {
    reportName: report.Header?.ReportName ?? "",
    basis: report.Header?.ReportBasis ?? "Accrual",
    periods,
    facts,
    totals,
  };
}

/** Group total for a period, or null when the report has no such group. */
export function groupTotal(parsed: ParsedSummaryReport, group: string, periodStart: string): number | null {
  const t = parsed.totals.find((x) => x.group === group && x.periodStart === periodStart);
  return t ? t.amount : null;
}

/** Sum of facts per period whose group path contains `group`. Rounded to cents. */
export function sumFacts(facts: ReportFact[], filter: (f: ReportFact) => boolean = () => true): Map<string, number> {
  const out = new Map<string, number>();
  for (const f of facts) {
    if (!filter(f)) continue;
    out.set(f.periodStart, round2((out.get(f.periodStart) ?? 0) + f.amount));
  }
  return out;
}

export function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

// ---- Aging (AgedReceivables / AgedPayables) ----

export type AgingRow = {
  partyId: string;
  partyName: string;
  current: number;
  d1_30: number;
  d31_60: number;
  d61_90: number;
  d91plus: number;
  total: number;
};

const AGING_KEYS: Record<string, keyof Omit<AgingRow, "partyId" | "partyName">> = {
  current: "current",
  "0": "d1_30",
  "1": "d31_60",
  "2": "d61_90",
  "3": "d91plus",
  total: "total",
};

/** One row per customer/vendor (sub-customers rolled into the leaf rows as QBO lists them). */
export function parseAging(report: QboReport): { asOf: string; rows: AgingRow[]; grandTotal: number } {
  const cols = report.Columns?.Column ?? [];
  const keyAt = cols.map((c) => {
    const ck = (c.MetaData ?? []).find((m) => m.Name === "ColKey")?.Value;
    return ck !== undefined ? AGING_KEYS[ck] : undefined;
  });
  const asOf =
    report.Header?.Option?.find((o) => o.Name === "report_date")?.Value ?? report.Header?.EndPeriod ?? "";
  const rows: AgingRow[] = [];
  let grandTotal = 0;
  const walk = (list: Row[]) => {
    for (const row of list) {
      if (row.Rows?.Row) walk(row.Rows.Row);
      if (row.group === "GrandTotal" && row.Summary?.ColData) {
        const i = keyAt.indexOf("total");
        grandTotal = parseAmount(row.Summary.ColData[i]?.value) ?? 0;
      }
      const first = row.ColData?.[0];
      if (!first?.id) continue;
      const r: AgingRow = { partyId: first.id, partyName: first.value ?? "", current: 0, d1_30: 0, d31_60: 0, d61_90: 0, d91plus: 0, total: 0 };
      row.ColData!.forEach((c, i) => {
        const k = keyAt[i];
        if (k) r[k] = parseAmount(c.value) ?? 0;
      });
      rows.push(r);
    }
  };
  walk(report.Rows?.Row ?? []);
  return { asOf, rows, grandTotal };
}

// ---- VendorExpenses ----

export const UNSPECIFIED_VENDOR_ID = "__no_vendor";

export function parseVendorExpenses(report: QboReport): { vendorId: string; vendorName: string; amount: number }[] {
  const out: { vendorId: string; vendorName: string; amount: number }[] = [];
  const cols = report.Columns?.Column ?? [];
  const totalIdx = cols.length - 1;
  const walk = (list: Row[]) => {
    for (const row of list) {
      if (row.Rows?.Row) walk(row.Rows.Row);
      const first = row.ColData?.[0];
      if (!first) continue;
      const amt = parseAmount(row.ColData![totalIdx]?.value) ?? 0;
      // Spend posted without a vendor comes back with a blank name and no ID.
      if (amt !== 0) {
        out.push({ vendorId: first.id ?? UNSPECIFIED_VENDOR_ID, vendorName: first.value || "No vendor", amount: amt });
      }
    }
  };
  walk(report.Rows?.Row ?? []);
  return out;
}
