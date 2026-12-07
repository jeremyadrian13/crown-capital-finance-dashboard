import { Fig } from "@/components/Fig";
import { NoData } from "@/components/NoData";
import { Card, Kpi, Legend, n0, PageHeader } from "@/components/ui";
import { C, money as m, pct as pc } from "@/lib/charts";
import { currentScope, loadFin } from "@/lib/fin/load";
import { monthEndLabel, ratio } from "@/lib/fin/model";
import { axis, groupLines, nonZero, priorYearEnd } from "@/lib/fin/view";

export const dynamic = "force-dynamic";
const CRUMB = "Finance · Balance sheet";

type Row = { kind: "h" | "" | "t" | "gt"; name: string; v?: number[] };
const x2 = (v: number | null) => (v === null || !Number.isFinite(v) ? "—" : `${v.toFixed(2)}×`);

export default async function Balance() {
  const f = await loadFin(await currentScope());
  if (!f) return <NoData crumb={CRUMB} title="Balance sheet" />;
  const { s, asOf, months, ledger } = f;
  const { all, labels, last12 } = axis(f);
  const i = asOf, j = Math.max(0, asOf - 1), ye = priorYearEnd(f);
  const cols = [i, j, ye];
  const lines = (g: string) => nonZero(groupLines(ledger, g, "bs"), cols).map((r) => ({ kind: "" as const, name: r.line, v: r.v }));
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
  const invShare = ratio(s.invNotes[i], s.notesRec[i]);
  const ser = (fn: (k: number) => number) => last12.map(fn);
  const eqCh = s.equity[ye] ? s.equity[i] / s.equity[ye] - 1 : null;
  const other = s.totalAssets[i] - s.notesRec[i];

  return (
    <>
      <PageHeader crumb={CRUMB}
        title={`Equity of ${m(s.equity[i])}` + (eqCh !== null && s.equity[ye] > 0 ? `, ${eqCh >= 0 ? "up" : "down"} ${pc(Math.abs(eqCh))} since year end` : ` at ${monthEndLabel(months[i])}`)}
        caption={`Total assets of ${m(s.totalAssets[i])}` + (s.notesRec[i] > 0 ? `; ${pc(s.notesRec[i] / s.totalAssets[i], 0)} is the loan book.` : ".") + (invShare !== null && s.invNotes[i] > 0 ? ` Investor notes fund ${pc(invShare, 0)} of it.` : "")} />
      <div className="grid k6">
        <Kpi l="Debt to equity" v={x2(de)} d={`Investor notes + LOC ÷ equity · ${x2(dep)} last month`} spark={ser((k) => ratio(debt[k], s.equity[k]) ?? 0)} />
        <Kpi l="Equity to assets" v={ea === null ? "—" : pc(ea)} d="Capital cushion under the loan book" spark={ser((k) => ratio(s.equity[k], s.totalAssets[k]) ?? 0)} />
        <Kpi l="Liquidity ratio" v={liq === null ? "—" : `${liq.toFixed(1)}×`} d="Cash ÷ (accrued interest + AP)" spark={ser((k) => ratio(s.cash[k], s.accruedInt[k] + s.ap[k]) ?? 0)} />
        <Kpi l="Investor-funded share" v={invShare === null ? "—" : pc(invShare, 0)} d="Investor notes ÷ notes receivable" />
      </div>
      <div className="grid g2">
        <Card title="Condensed balance sheet" meta="with month and year-to-date change" source={<code>BalanceSheet?summarize_column_by=Month</code>}>
          <div className="scroll">
            <table>
              <thead><tr><th style={{ textAlign: "left" }}>Account</th>{cols.map((k, n) => <th key={n}>{monthEndLabel(months[k])}</th>)}<th>Δ month</th><th>Δ YTD</th></tr></thead>
              <tbody>
                {rows.map((r, k) => r.kind === "h"
                  ? <tr key={k} className="h"><td colSpan={6} style={{ textAlign: "left" }}>{r.name}</td></tr>
                  : (
                    <tr key={k} className={r.kind || undefined}>
                      <td className={r.kind ? undefined : "i"} style={{ textAlign: "left" }}>{r.name}</td>
                      {cols.map((c, n) => <td key={n}>{n0(r.v![c])}</td>)}
                      <td>{n0(r.v![i] - r.v![j])}</td><td>{n0(r.v![i] - r.v![ye])}</td>
                    </tr>
                  ))}
                <tr><td colSpan={6} style={{ textAlign: "left", color: "var(--muted)", fontSize: 11.5 }}>Check: assets − liabilities − equity = {n0(check)} {Math.abs(check) < 0.5 ? "✓" : "✗"}</td></tr>
              </tbody>
            </table>
          </div>
        </Card>
        <Card title="Funding structure" meta={monthEndLabel(months[i])} source={<code>BalanceSheet</code>}>
          <Fig label="Funding structure" spec={{
            kind: "combo", labels: ["Assets", "Liabilities + equity"], stack: true, bars: [
              { n: "Notes receivable", v: [s.notesRec[i], 0], c: C[0] }, { n: "Cash & other", v: [other, 0], c: C[5] },
              { n: "Investor notes", v: [0, s.invNotes[i]], c: C[3] }, { n: "LOC + payables", v: [0, s.totalLiab[i] - s.invNotes[i]], c: C[4] },
              { n: "Equity", v: [0, s.equity[i]], c: C[1] },
            ],
          }} />
          <Legend items={[["Notes receivable", C[0]], ["Cash & other", C[5]], ["Investor notes", C[3]], ["LOC + payables", C[4]], ["Equity", C[1]]]} />
        </Card>
      </div>
      <Card title="Loan book, investor notes and equity" meta={`${labels.length} months`} source={<code>BalanceSheet?summarize_column_by=Month</code>}>
        <Fig label="Loan book, investor notes and equity" spec={{ kind: "combo", labels, bars: [{ n: "Notes receivable", v: all.map((k) => s.notesRec[k]), c: C[0] }, { n: "Investor notes", v: all.map((k) => s.invNotes[k]), c: C[3] }], lines: [{ n: "Equity", v: all.map((k) => s.equity[k]), c: C[1], r: true }] }} />
        <Legend items={[["Notes receivable", C[0]], ["Investor notes payable", C[3]], ["Members' equity (right axis)", C[1], true]]} />
      </Card>
    </>
  );
}
