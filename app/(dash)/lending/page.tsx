import { Fig } from "@/components/Fig";
import { NoData } from "@/components/NoData";
import { Card, Dl, Dpt, Kpi, Legend, PageHeader } from "@/components/ui";
import { C, money as m, pct as pc } from "@/lib/charts";
import { currentScope, loadFin } from "@/lib/fin/load";
import { periodIdx, priorYear, ratio, spread, total } from "@/lib/fin/model";
import { axis, groupLines, nonZero } from "@/lib/fin/view";

export const dynamic = "force-dynamic";
const CRUMB = "Finance · Lending economics";

export default async function Lending() {
  const f = await loadFin(await currentScope());
  if (!f) return <NoData crumb={CRUMB} title="Lending economics" />;
  const { s, asOf, months } = f;
  const { all, labels, last12 } = axis(f);
  const ttm = last12, pttm = priorYear(ttm);
  const ytd = periodIdx(months, asOf, "YTD"), pytd = priorYear(ytd);
  const t = spread(s, ttm), tp = pttm.length ? spread(s, pttm) : null;
  const monthly = all.map((i) => spread(s, [i]));
  const fees = nonZero(groupLines(f.ledger, "revenue").filter((r) => r.line !== "Interest income — loans"), all);
  const rev = total(ttm, s.rev), gp = total(ttm, s.gp);
  const feeShare = ratio(rev - total(ttm, s.interest), rev);
  const funded = total(ytd, s.funded), pfunded = pytd.length ? total(pytd, s.funded) : null;
  const avgBook = total(ttm, s.bookAvg) / ttm.length;
  const rpm = avgBook ? (rev / avgBook) * 1e6 : null;
  const ser = (v: number[]) => last12.map((i) => v[i]);
  const intPaid = all.map((i) => s.investorInt[i] + s.locInt[i]);
  const hasBook = s.notesRec.some((x) => x > 0);

  const title = t.spread !== null
    ? `The book earns ${pc(t.yield!, 2)} and costs ${pc(t.cost!, 2)} to fund: a ${pc(t.spread, 2)} spread`
    : hasBook ? `Loan book of ${m(s.notesRec[asOf])}; no funding cost mapped yet` : "No loan book mapped yet";

  return (
    <>
      <PageHeader crumb={CRUMB} title={title}
        caption="What the loan book earns once investor and line-of-credit interest are paid. Loan-level detail (pipeline, defaults, LTV) stays in Lendr; this view is the accounting truth." />
      <div className="grid k6">
        <Kpi l="Yield on loan book · TTM" v={t.yield === null ? "—" : pc(t.yield, 2)} d={<><Dpt c={t.yield} p={tp?.yield ?? null} /> vs prior TTM</>} spark={ser(monthly.map((x) => x.yield ?? 0))} />
        <Kpi l="Cost of funds · TTM" v={t.cost === null ? "—" : pc(t.cost, 2)} d={<>Investor notes + LOC · <Dpt c={t.cost} p={tp?.cost ?? null} inv /></>} spark={ser(monthly.map((x) => x.cost ?? 0))} />
        <Kpi l="Net lending income · TTM" v={m(gp)} d={<><Dl c={gp} p={pttm.length ? total(pttm, s.gp) : null} /> vs prior TTM</>} spark={ser(s.gp)} />
        <Kpi l="Fee income share" v={feeShare === null ? "—" : pc(feeShare)} d="Points, extensions, late & doc fees ÷ revenue" spark={ser(s.rev.map((r, i) => (r ? 1 - s.interest[i] / r : 0)))} />
        <Kpi l={`Loans funded · ${months[asOf].slice(0, 4)} YTD`} v={m(funded)} d={<><Dl c={funded} p={pfunded} /> vs last year · Notes Receivable debits</>} spark={ser(s.funded)} />
        <Kpi l="Revenue per $1M of book" v={rpm === null ? "—" : m(rpm)} d="TTM revenue ÷ average book" />
      </div>
      <div className="grid g2e">
        <Card title="Yield vs cost of funds" meta="annualized, monthly" source={<>Interest income ÷ avg <code>Notes Receivable</code> balance; interest expense ÷ avg funding</>}>
          <Fig label="Yield vs cost of funds" spec={{ kind: "combo", labels, f: "pct1", ft: "pct2", lines: [{ n: "Yield", v: monthly.map((x) => x.yield ?? 0), c: C[1] }, { n: "Cost of funds", v: monthly.map((x) => x.cost ?? 0), c: C[3] }] }} />
          <Legend items={[["Yield on book", C[1], true], ["Cost of funds", C[3], true]]} />
        </Card>
        <Card title="Interest earned vs interest paid" meta="monthly" source={<code>ProfitAndLoss</code>}>
          <Fig label="Interest earned vs paid" spec={{ kind: "combo", labels, bars: [{ n: "Interest income", v: all.map((i) => s.interest[i]), c: C[0] }, { n: "Interest expense", v: intPaid, c: C[4] }], lines: [{ n: "Net interest income", v: all.map((i) => s.interest[i] - intPaid[i]), c: C[2] }] }} />
          <Legend items={[["Loan interest income", C[0]], ["Investor + LOC interest", C[4]], ["Net interest income", C[2], true]]} />
        </Card>
      </div>
      <div className="grid g2e">
        <Card title="Fee income" meta="non-interest revenue" source={<><code>ProfitAndLoss</code> fee income accounts</>}>
          {fees.length ? (
            <>
              <Fig label="Fee income by month" spec={{ kind: "combo", labels, stack: true, bars: fees.map((r, k) => ({ n: r.line, v: all.map((i) => r.v[i]), c: C[(k + 1) % C.length] })) }} />
              <Legend items={fees.map((r, k) => [r.line, C[(k + 1) % C.length]] as [string, string])} />
            </>
          ) : <p className="muted empty">No fee income mapped.</p>}
        </Card>
        <Card title="Loans funded vs repaid" meta="from Notes Receivable activity" source={<><code>GeneralLedger</code> on accounts mapped to Notes receivable — loans</>}>
          {hasBook ? (
            <>
              <Fig label="Loans funded vs repaid" spec={{ kind: "combo", labels, bars: [{ n: "Funded", v: all.map((i) => s.funded[i]), c: C[0] }, { n: "Repaid", v: all.map((i) => s.repaid[i]), c: C[1] }], lines: [{ n: "Loan book", v: all.map((i) => s.notesRec[i]), c: C[2], r: true }] }} />
              <Legend items={[["Funded", C[0]], ["Repaid", C[1]], ["Loan book, month end (right axis)", C[2], true]]} />
            </>
          ) : <p className="muted empty">No account is mapped to “Notes receivable — loans”. <a href="/settings/accounts">Map it</a> to see fundings and repayments.</p>}
        </Card>
      </div>
    </>
  );
}
