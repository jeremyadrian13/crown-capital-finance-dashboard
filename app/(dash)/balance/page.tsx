import { Fig } from "@/components/Fig";
import { NoData } from "@/components/NoData";
import { RangePicker } from "@/components/RangePicker";
import { Card, Kpi, Legend, n0, PageHeader } from "@/components/ui";
import { C, money as m, pct as pc } from "@/lib/charts";
import { currentScope, loadFin } from "@/lib/fin/load";
import { monthEndLabel, monthLabel, ratio } from "@/lib/fin/model";
import { groupLines, isPartial, nonZero, pickRange } from "@/lib/fin/view";

export const dynamic = "force-dynamic";
const CRUMB = "Finance · Balance sheet";

type Row = { kind: "h" | "" | "t" | "gt"; name: string; v?: number[] };
const x2 = (v: number | null) => (v === null || !Number.isFinite(v) ? "—" : `${v.toFixed(2)}×`);

export default async function Balance({ searchParams }: { searchParams: Promise<{ p?: string; from?: string; to?: string }> }) {
  const q = await searchParams;
  const f = await loadFin(await currentScope());
  if (!f) return <NoData crumb={CRUMB} title="Balance sheet" />;
  const { s, months, ledger } = f;
  // Month-end balances across the range (default: this year through the current month), opening with the month before it.
  const r = pickRange(f, q);
  const i = r.to, open = r.from > 0 ? r.from - 1 : null, j = Math.max(0, i - 1);
  const cols = [...(open !== null ? [open] : []), ...r.ix];
  const base = open ?? r.from;
  const head = (k: number) => (isPartial(f, k) ? `${monthLabel(months[k])} to date` : monthLabel(months[k]));
  const lines = (g: string) => nonZero(groupLines(ledger, g, "bs"), cols).map((x) => ({ kind: "" as const, name: x.line, v: x.v }));
  const liabEq = s.totalLiab.map((x, k) => x + s.equity[k]);
  const rows: Row[] = [
    { kind: "h", name: "Assets" }, ...lines("assets"), { kind: "t", name: "Total assets", v: s.totalAssets },
    { kind: "h", name: "Liabilities" }, ...lines("liabilities"), { kind: "t", name: "Total liabilities", v: s.totalLiab },
    { kind: "h", name: "Equity" }, ...lines("equity"), { kind: "t", name: "Total equity", v: s.equity },
    { kind: "gt", name: "Total liabilities & equity", v: liabEq },
  ];
  const check = s.totalAssets[i] - liabEq[i];
  const debt = s.invNotes.map((x, k) => x + s.loc[k]);
  const de = ratio(debt[i], s.equity[i]), dep = ratio(debt[j], s.equity[j]);
  const ea = ratio(s.equity[i], s.totalAssets[i]);
  const liq = ratio(s.cash[i], s.accruedInt[i] + s.ap[i]);
  const ser = (fn: (k: number) => number) => r.ix.map(fn);
  const eqCh = s.equity[base] ? s.equity[i] / s.equity[base] - 1 : null;
  const since = open !== null ? (r.preset === "year" ? "since year end" : `since ${monthEndLabel(months[open])}`) : `since ${monthLabel(months[base])}`;
  const labels = r.ix.map((k) => monthLabel(months[k]));
  const asAt = isPartial(f, i) ? `${monthLabel(months[i])} to date` : monthEndLabel(months[i]);

  return (
    <>
      <PageHeader crumb={CRUMB}
        title={`Equity of ${m(s.equity[i])}` + (eqCh !== null && s.equity[base] > 0 && base !== i ? `, ${eqCh >= 0 ? "up" : "down"} ${pc(Math.abs(eqCh))} ${since}` : ` at ${asAt}`)}
        caption={<>Total assets of {m(s.totalAssets[i])}{s.notesRec[i] > 0 ? `; ${pc(s.notesRec[i] / s.totalAssets[i], 0)} is the loan book.` : "."}{isPartial(f, i) ? ` ${monthLabel(months[i])} balances are as of the last sync.` : ""}</>}>
        <RangePicker path="/balance" f={f} r={r} />
      </PageHeader>
      <div className="grid k6">
        <Kpi l="Debt to equity" v={x2(de)} d={`Investor notes + LOC ÷ equity · ${x2(dep)} the month before`} spark={ser((k) => ratio(debt[k], s.equity[k]) ?? 0)} />
        <Kpi l="Equity to assets" v={ea === null ? "—" : pc(ea)} d="Capital cushion under the loan book" spark={ser((k) => ratio(s.equity[k], s.totalAssets[k]) ?? 0)} />
        <Kpi l="Liquidity ratio" v={liq === null ? "—" : `${liq.toFixed(1)}×`} d="Cash ÷ (accrued interest + AP)" spark={ser((k) => ratio(s.cash[k], s.accruedInt[k] + s.ap[k]) ?? 0)} />
      </div>
      <Card title="Condensed balance sheet" meta={`${r.label} · month-end balances, opening with ${monthEndLabel(months[base])}`} source={<code>BalanceSheet?summarize_column_by=Month</code>}>
        <div className="scroll">
          <table>
            <thead><tr><th style={{ textAlign: "left" }}>Account</th>{cols.map((k) => <th key={k} className={isPartial(f, k) ? "mtd" : undefined}>{head(k)}</th>)}<th>Change</th></tr></thead>
            <tbody>
              {rows.map((row, k) => row.kind === "h"
                ? <tr key={k} className="h"><td colSpan={cols.length + 2} style={{ textAlign: "left" }}>{row.name}</td></tr>
                : (
                  <tr key={k} className={row.kind || undefined}>
                    <td className={row.kind ? undefined : "i"} style={{ textAlign: "left" }}>{row.name}</td>
                    {cols.map((c) => <td key={c} className={isPartial(f, c) ? "mtd" : undefined}>{n0(row.v![c])}</td>)}
                    <td><b>{n0(row.v![i] - row.v![base])}</b></td>
                  </tr>
                ))}
              <tr><td colSpan={cols.length + 2} style={{ textAlign: "left", color: "var(--muted)", fontSize: 11.5 }}>Check at {asAt}: assets − liabilities − equity = {n0(check)} {Math.abs(check) < 0.5 ? "✓" : "✗"} · Change = last column − first column</td></tr>
            </tbody>
          </table>
        </div>
      </Card>
      <div style={{ marginTop: 18 }}>
        <Card title="Loan book, investor notes and equity" meta={`${labels.length} month${labels.length === 1 ? "" : "s"}`} source={<code>BalanceSheet?summarize_column_by=Month</code>}>
          <Fig label="Loan book, investor notes and equity" spec={{ kind: "combo", labels, bars: [{ n: "Notes receivable", v: r.ix.map((k) => s.notesRec[k]), c: C[0] }, { n: "Investor notes", v: r.ix.map((k) => s.invNotes[k]), c: C[3] }], lines: [{ n: "Equity", v: r.ix.map((k) => s.equity[k]), c: C[1], r: true }] }} />
          <Legend items={[["Notes receivable", C[0]], ["Investor notes payable", C[3]], ["Members' equity (right axis)", C[1], true]]} />
        </Card>
      </div>
    </>
  );
}
