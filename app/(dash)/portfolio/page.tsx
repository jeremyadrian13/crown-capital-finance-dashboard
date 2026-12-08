import { Fig } from "@/components/Fig";
import { NoData } from "@/components/NoData";
import { Card, Kpi, Legend, n0, PageHeader } from "@/components/ui";
import { C, money as m, pct as pc } from "@/lib/charts";
import { getEntity } from "@/lib/entities";
import { histogram, portfolio } from "@/lib/fin/cfo";
import { currentScope, loadFin } from "@/lib/fin/load";
import { monthLabel, monthName, periodIdx, total } from "@/lib/fin/model";
import { axis } from "@/lib/fin/view";

export const dynamic = "force-dynamic";
const CRUMB = "Finance · Portfolio";

const SIZE_EDGES = [250_000, 500_000, 1_000_000, 2_000_000];
const SIZE_LABELS = ["Under $250K", "$250K–500K", "$500K–1M", "$1M–2M", "$2M+"];
const AGE_EDGES = [4, 7, 10, 13];
const AGE_LABELS = ["0–3 mo", "4–6 mo", "7–9 mo", "10–12 mo", "13+ mo"];

export default async function Portfolio() {
  const f = await loadFin(await currentScope());
  if (!f) return <NoData crumb={CRUMB} title="Portfolio" />;
  const { asOf, months } = f;
  const { all, labels, last12 } = axis(f);
  const p = portfolio(f.series, asOf);
  if (!p.loans.length) {
    return (
      <>
        <PageHeader crumb={CRUMB} title="No loan book in this company" caption="Loans show here when QuickBooks has loan accounts (usually sub-accounts of Loans or Notes Receivable). Pick the REIT or Consolidated in the top bar." />
      </>
    );
  }
  const ytd = periodIdx(months, asOf, "YTD");
  const largest = p.loans[0];
  const multi = new Set(p.loans.map((l) => l.entity)).size > 1;
  const reshuffle = p.reshuffles.filter((k) => k <= asOf).map((k) => monthName(months[k]) + " " + months[k].slice(0, 4));
  const sizes = histogram(p.loans, (l) => l.bal, SIZE_EDGES);
  const sizeBal = SIZE_LABELS.map((_, b) => p.loans.filter((l) => { const k = SIZE_EDGES.findIndex((e) => l.bal < e); return (k < 0 ? SIZE_EDGES.length : k) === b; }).reduce((a, l) => a + l.bal, 0));
  const ages = histogram(p.loans, (l) => l.ageMonths, AGE_EDGES);
  const ser = (v: number[]) => last12.map((i) => v[i]);
  const others = p.book - p.loans.slice(0, 10).reduce((a, l) => a + l.bal, 0);

  return (
    <>
      <PageHeader crumb={CRUMB} title={`${p.loans.length} loans, ${m(p.book)} on the book`}
        caption={`Average loan ${m(p.avg)}. The 10 largest are ${pc(p.top10, 0)} of the book and the largest is ${pc(largest.share)}; for concentration it behaves like ${p.effectiveN.toFixed(0)} equal-sized loans. Rates, maturities and LTV come with the Lendr link (Phase 4).`} />
      <div className="grid k6">
        <Kpi l="Loans outstanding" v={String(p.loans.length)} d={`at ${monthLabel(months[asOf])} month end`} spark={ser(p.count)} />
        <Kpi l="Loan book" v={m(p.book)} d="Loan sub-account balances" spark={ser(p.balance)} />
        <Kpi l="Average loan" v={m(p.avg)} d={`Median ${m(p.loans[Math.floor(p.loans.length / 2)].bal)}`} spark={ser(p.avgSize)} />
        <Kpi l="Top 10 loans" v={pc(p.top10, 0)} d={`Largest ${pc(largest.share)}: ${largest.name}`} />
        <Kpi l="Diversification" v={`${p.effectiveN.toFixed(0)} loans`} d="Equal-sized loans with the same concentration (1 ÷ HHI)" />
        <Kpi l={`New loans · ${months[asOf].slice(0, 4)} YTD`} v={String(total(ytd, p.newLoans))} d={`${total(ytd, p.payoffs)} paid off`} spark={ser(p.newLoans)} />
      </div>

      <div className="grid g2e">
        <Card title="Loan book and loan count" meta="month end" source={<><code>BalanceSheet</code> per loan sub-account mapped to Notes receivable</>}>
          <Fig label="Loan book and number of loans" spec={{ kind: "combo", labels, f2: "n0", bars: [{ n: "Loan book", v: all.map((i) => p.balance[i]), c: C[0] }], lines: [{ n: "Loans", v: all.map((i) => p.count[i]), c: C[1], r: true }] }} />
          <Legend items={[["Loan book", C[0]], ["Number of loans (right axis)", C[1], true]]} />
        </Card>
        <Card title="New loans and payoffs" meta="count per month" source="loan sub-account balances starting or going to zero">
          <Fig label="New loans and payoffs" spec={{ kind: "combo", labels, f: "n0", bars: [{ n: "New loans", v: all.map((i) => p.newLoans[i]), c: C[2] }, { n: "Payoffs", v: all.map((i) => -p.payoffs[i]), c: C[4] }] }} />
          <Legend items={[["New loans", C[2]], ["Payoffs", C[4]]]} />
          {reshuffle.length ? <p className="note" style={{ marginTop: 8 }}>{reshuffle.join(", ")}: loan accounts were re-created in QuickBooks (most loans closed and reopened the same month), so that month is left out and loan ages restart there.</p> : null}
        </Card>
      </div>

      <div className="grid g3">
        <Card title="Concentration" meta={`${m(p.book)} book`} source="BalanceSheet loan balances">
          <Fig size="s" label="Loan book concentration" spec={{ kind: "donut", center: pc(p.top10, 0), sub: "in top 10", items: [
            { n: `Largest: ${largest.name}`, v: largest.bal, c: C[0] },
            { n: "Loans 2–10", v: p.loans.slice(1, 10).reduce((a, l) => a + l.bal, 0), c: C[1] },
            { n: `Other ${Math.max(0, p.loans.length - 10)} loans`, v: others, c: C[2] },
          ] }} />
          <Legend items={[["Largest loan", C[0]], ["Loans 2–10", C[1]], ["All others", C[2]]]} />
        </Card>
        <Card title="Loan size" meta="number of loans and balance" source="BalanceSheet loan balances">
          <Fig size="s" label="Loans by size" spec={{ kind: "combo", labels: SIZE_LABELS, f: "n0", f2: "money", bars: [{ n: "Loans", v: sizes, c: C[0] }], lines: [{ n: "Balance", v: sizeBal, c: C[3], r: true }] }} />
          <Legend items={[["Number of loans", C[0]], ["Balance (right axis)", C[3], true]]} />
        </Card>
        <Card title="Months on book" meta="since the balance started" source="BalanceSheet loan balances, monthly">
          <Fig size="s" label="Loans by months on book" spec={{ kind: "combo", labels: AGE_LABELS, f: "n0", bars: [{ n: "Loans", v: ages, c: C[1] }] }} />
          <p className="note">Counted from when each loan account first carried a balance{reshuffle.length ? `, or from the ${reshuffle.at(-1)} re-creation` : ""}; Lendr will add true funding and maturity dates.</p>
        </Card>
      </div>

      <Card title="Largest loans" meta={`top 15 of ${p.loans.length}`} source={<><code>BalanceSheet</code> loan sub-accounts at {monthLabel(months[asOf])} month end</>}>
        <table className="stack">
          <thead><tr><th>Loan account</th>{multi ? <th style={{ textAlign: "left" }}>Company</th> : null}<th>Balance</th><th style={{ textAlign: "left" }}>Share of book</th><th>Months on book</th><th style={{ textAlign: "left" }}>Last 12 months</th></tr></thead>
          <tbody>
            {p.loans.slice(0, 15).map((l) => (
              <tr key={`${l.entity}-${l.accountId}`}>
                <td>{l.name}</td>
                {multi ? <td style={{ textAlign: "left" }}>{getEntity(l.entity).short}</td> : null}
                <td>{n0(l.bal)}</td>
                <td className="bar-cell" style={{ textAlign: "left" }}><i style={{ width: `${Math.min(100, (l.share / largest.share) * 100)}%` }} /><span>{pc(l.share)}</span></td>
                <td>{l.ageMonths}{l.agePlus ? "+" : ""}</td>
                <td style={{ width: 120 }}><svg viewBox="0 0 100 24" preserveAspectRatio="none" width="110" height="22" aria-hidden="true"><polyline fill="none" stroke="var(--gold)" strokeWidth="1.6" vectorEffect="non-scaling-stroke" points={last12.map((i, k) => `${(k / 11) * 100},${22 - (l.v[i] / (Math.max(...last12.map((x) => l.v[x])) || 1)) * 20}`).join(" ")} /></svg></td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </>
  );
}
