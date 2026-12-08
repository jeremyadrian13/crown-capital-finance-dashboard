import { Fig } from "@/components/Fig";
import { NoData } from "@/components/NoData";
import { Card, Kpi, Legend, n0, PageHeader } from "@/components/ui";
import { C, money as m, pct as pc } from "@/lib/charts";
import { getEntity } from "@/lib/entities";
import { capitalFlows, equityClasses, prefExpense, rolling } from "@/lib/fin/cfo";
import { currentScope, loadFin } from "@/lib/fin/load";
import { monthLabel, periodIdx, total } from "@/lib/fin/model";
import { axis } from "@/lib/fin/view";

export const dynamic = "force-dynamic";
const CRUMB = "Finance · Capital";

export default async function Capital() {
  const f = await loadFin(await currentScope());
  if (!f) return <NoData crumb={CRUMB} title="Capital" />;
  const { s, asOf, months } = f;
  const { all, labels, last12 } = axis(f);
  const n = months.length;
  const classes = equityClasses(f.series);
  const investorClasses = classes.filter((c) => c.investors.length);
  const otherEquity = classes.filter((c) => !c.investors.length);
  const live = (v: number[], i: number) => v[i] >= 0.5;
  const investors = investorClasses.flatMap((c) => c.investors.filter((a) => live(a.v, asOf)).map((a) => ({ ...a, cls: c.name, rate: c.rate, classBal: c.v[asOf] })));
  const invCap = investorClasses.reduce((a, c) => a + c.v[asOf], 0);
  const rated = investorClasses.filter((c) => c.rate !== null);
  const prefOwed = rated.reduce((a, c) => a + c.v[asOf] * c.rate!, 0);
  const wRate = rated.length ? prefOwed / rated.reduce((a, c) => a + c.v[asOf], 0) : null;

  const pref = prefExpense(f.series, n);
  const beforePref = s.ni.map((x, i) => x + pref[i]);
  const prefT = total(last12, pref), beforeT = total(last12, beforePref);
  const coverage = prefT > 0 ? beforeT / prefT : null;
  const rollPref = rolling(pref), rollBefore = rolling(beforePref);
  const covRoll = all.map((i) => (rollPref[i] && rollPref[i]! > 0 ? rollBefore[i]! / rollPref[i]! : null));

  const flows = capitalFlows(investorClasses);
  const ytd = periodIdx(months, asOf, "YTD");
  const raisedY = total(ytd, flows.raised), returnedY = -total(ytd, flows.returned);
  const debt = s.loc[asOf] + s.invNotes[asOf];
  const leverage = s.equity[asOf] > 0 ? debt / s.equity[asOf] : null;
  const otherLiab = s.totalLiab.map((x, i) => x - s.loc[i] - s.invNotes[i]);
  const otherEq = all.map((i) => otherEquity.reduce((a, c) => a + c.v[i], 0));
  const multi = new Set(investors.map((x) => x.entity)).size > 1;
  const ser = (v: number[]) => last12.map((i) => v[i]);

  if (!investorClasses.length && !debt) {
    return <PageHeader crumb={CRUMB} title="No investor capital in this company" caption="Investor classes show here when equity accounts sit under a class (for example “Class A-1 Equity (10% Pref)”). Pick the Income Fund or Consolidated in the top bar." />;
  }

  const title = investorClasses.length
    ? `${m(invCap)} of investor capital from ${investors.length} investors${wRate !== null ? ` at a ${pc(wRate, 2)} average preferred return` : ""}`
    : `${m(debt)} of debt funding`;
  const caption = coverage !== null
    ? `Over the last 12 months, income before preferred returns covered them ${coverage.toFixed(2)}×. ${m(raisedY)} raised and ${m(returnedY)} returned this year.`
    : `Leverage is ${leverage === null ? "—" : `${leverage.toFixed(2)}×`} debt to equity.`;

  return (
    <>
      <PageHeader crumb={CRUMB} title={title} caption={caption} />
      <div className="grid k6">
        <Kpi l="Investor capital" v={m(invCap)} d={`${investors.length} investors in ${investorClasses.length} class${investorClasses.length === 1 ? "" : "es"}`} spark={ser(all.map((i) => investorClasses.reduce((a, c) => a + c.v[i], 0)))} />
        <Kpi l="Average preferred return" v={wRate === null ? "—" : pc(wRate, 2)} d={rated.map((c) => `${c.name.replace(/\s*equity/i, "")}`).join(" · ") || "No preferred classes"} />
        <Kpi l="Preferred return owed per year" v={m(prefOwed)} d="Class balances × stated rate" />
        <Kpi l="Preferred return coverage · TTM" v={coverage === null ? "—" : `${coverage.toFixed(2)}×`} d={<>{m(beforeT)} income before pref ÷ {m(prefT)} paid</>} spark={ser(covRoll.map((x) => x ?? 0))} />
        <Kpi l={`Capital raised · ${months[asOf].slice(0, 4)} YTD`} v={m(raisedY)} d={`${m(returnedY)} returned · net ${m(raisedY - returnedY)}`} spark={ser(flows.raised)} />
        <Kpi l="Debt to equity" v={leverage === null ? "—" : `${leverage.toFixed(2)}×`} d={`${m(debt)} LOC + investor notes`} spark={ser(all.map((i) => (s.equity[i] > 0 ? (s.loc[i] + s.invNotes[i]) / s.equity[i] : 0)))} />
      </div>

      <div className="grid g2e">
        <Card title="Capital stack" meta="month end" source={<><code>BalanceSheet</code> equity by investor class, line of credit, investor notes</>}>
          <Fig label="Capital stack over time" spec={{ kind: "combo", labels, stack: true, bars: [
            ...investorClasses.map((c, k) => ({ n: c.name, v: all.map((i) => c.v[i]), c: C[k % C.length] })),
            { n: "Other equity", v: otherEq, c: "var(--line)" },
            { n: "Investor notes", v: all.map((i) => s.invNotes[i]), c: C[3] },
            { n: "Line of credit", v: all.map((i) => s.loc[i]), c: C[4] },
            { n: "Other liabilities", v: all.map((i) => otherLiab[i]), c: C[5] },
          ].filter((b) => b.v.some((x) => Math.abs(x) >= 0.5)) }} />
          <Legend items={[...investorClasses.map((c, k) => [c.name, C[k % C.length]] as [string, string]), ["Other equity", "var(--line)"], ["Investor notes", C[3]], ["Line of credit", C[4]], ["Other liabilities", C[5]]]} />
        </Card>
        <Card title="Preferred return coverage" meta="monthly, with trailing-12 coverage" source={<><code>ProfitAndLoss</code> preferred return accounts + net income</>}>
          {prefT > 0 ? (
            <>
              <Fig label="Preferred return coverage" spec={{ kind: "combo", labels, f2: "x2", bars: [{ n: "Income before pref", v: all.map((i) => beforePref[i]), c: C[2] }, { n: "Preferred returns", v: all.map((i) => pref[i]), c: C[4] }], lines: [{ n: "Coverage, trailing 12", v: all.map((i) => covRoll[i] ?? 0), c: C[0], r: true }] }} />
              <Legend items={[["Income before preferred returns", C[2]], ["Preferred returns paid", C[4]], ["Coverage, trailing 12 months (right axis)", C[0], true]]} />
            </>
          ) : <p className="muted empty">No preferred return expense in this company.</p>}
        </Card>
      </div>

      <div className="grid g2">
        <Card title="Capital raised and returned" meta="investor accounts, monthly" source="month-over-month changes in investor equity accounts">
          <Fig label="Capital raised and returned" spec={{ kind: "combo", labels, bars: [{ n: "Raised", v: all.map((i) => flows.raised[i]), c: C[2] }, { n: "Returned", v: all.map((i) => flows.returned[i]), c: C[4] }], lines: [{ n: "Net", v: all.map((i) => flows.raised[i] + flows.returned[i]), c: "var(--ink)" }] }} />
          <Legend items={[["Raised", C[2]], ["Returned", C[4]], ["Net", "var(--ink)", true]]} />
          <p className="note" style={{ marginTop: 8 }}>Includes reinvested preferred returns credited to investor accounts.</p>
        </Card>
        <Card title="Investor capital by class" meta={monthLabel(months[asOf])} source="BalanceSheet investor accounts">
          <Fig size="s" label="Investor capital by class" spec={{ kind: "donut", center: m(invCap), sub: `${investors.length} investors`, items: investorClasses.map((c, k) => ({ n: c.name, v: c.v[asOf], c: C[k % C.length] })) }} />
          <table className="stack" style={{ marginTop: 8 }}>
            <thead><tr><th>Class</th><th>Rate</th><th>Investors</th><th>Balance</th></tr></thead>
            <tbody>{investorClasses.map((c) => <tr key={c.name}><td>{c.name}</td><td>{c.rate === null ? "—" : pc(c.rate, 1)}</td><td>{c.investors.filter((a) => live(a.v, asOf)).length}</td><td>{n0(c.v[asOf])}</td></tr>)}</tbody>
          </table>
        </Card>
      </div>

      {investors.length ? (
        <Card title="Largest investors" meta={`top 15 of ${investors.length}`} source={<><code>BalanceSheet</code> investor accounts at {monthLabel(months[asOf])} month end</>}>
          <table className="stack">
            <thead><tr><th>Investor</th>{multi ? <th style={{ textAlign: "left" }}>Company</th> : null}<th style={{ textAlign: "left" }}>Class</th><th>Balance</th><th style={{ textAlign: "left" }}>Share of investor capital</th><th>Change, 12 months</th></tr></thead>
            <tbody>
              {[...investors].sort((a, b) => b.v[asOf] - a.v[asOf]).slice(0, 15).map((x, k, arr) => {
                const chg = x.v[asOf] - x.v[last12[0] > 0 ? last12[0] - 1 : 0];
                return (
                  <tr key={`${x.entity}-${x.accountId}`}>
                    <td>{x.name}</td>
                    {multi ? <td style={{ textAlign: "left" }}>{getEntity(x.entity).short}</td> : null}
                    <td style={{ textAlign: "left" }}>{x.cls}</td>
                    <td>{n0(x.v[asOf])}</td>
                    <td className="bar-cell" style={{ textAlign: "left" }}><i style={{ width: `${(x.v[asOf] / arr[0].v[asOf]) * 100}%` }} /><span>{pc(x.v[asOf] / invCap)}</span></td>
                    <td style={{ color: chg >= 0 ? "var(--forest)" : "var(--red)" }}>{chg >= 0 ? "+" : "−"}{m(Math.abs(chg))}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Card>
      ) : null}
    </>
  );
}
