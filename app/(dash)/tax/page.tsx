import { Fig } from "@/components/Fig";
import { NoData } from "@/components/NoData";
import { Card, Kpi, Legend, n0, PageHeader } from "@/components/ui";
import { C, money as m, pct as pc } from "@/lib/charts";
import { getEntity } from "@/lib/entities";
import { TAX_TREATMENTS } from "@/lib/inputs";
import { currentScope, loadFin } from "@/lib/fin/load";
import { derive, monthLabel, periodIdx, total } from "@/lib/fin/model";
import { longDate } from "@/lib/fin/view";

export const dynamic = "force-dynamic";
const CRUMB = "Finance · Tax & owner distributions";
const THRESHOLD_1099 = 2000;

export default async function Tax() {
  const f = await loadFin(await currentScope());
  if (!f) return <NoData crumb={CRUMB} title="Tax & owners" />;
  const { s, asOf, months, today } = f;
  const year = Number(months[asOf].slice(0, 4));
  const ytd = periodIdx(months, asOf, "YTD");
  const ni = total(ytd, s.ni), dist = total(ytd, s.distributions);

  // Per-entity estimates: each company has its own tax treatment and rate (pending David).
  const quarters = [1, 2, 3, 4].map((q) => ytd.filter((i) => Math.ceil(Number(months[i].slice(5, 7)) / 3) === q));
  const per = f.entities.map((e) => {
    const es = derive(e.ledger);
    const pos = (i: number) => e.ledger.months.indexOf(months[i]);
    const val = (arr: number[], ix: number[]) => ix.reduce((a, i) => a + (pos(i) < 0 ? 0 : arr[pos(i)]), 0);
    const t = e.inputs.tax_treatment, r = e.inputs.tax_rate;
    const base = (ix: number[]) => (t === "reit" ? Math.max(0, val(es.ni, ix) - val(es.distributions, ix)) : val(es.ni, ix));
    const corp = t === "c_corp" || t === "reit";
    const due = corp ? [`${year}-04-15`, `${year}-06-15`, `${year}-09-15`, `${year}-12-15`] : [`${year}-04-15`, `${year}-06-15`, `${year}-09-15`, `${year + 1}-01-15`];
    return { e, t, r, corp, due, est: quarters.map((ix) => (r === null ? null : Math.max(0, base(ix)) * r)) };
  });
  const rated = per.filter((p) => p.r !== null);
  const estTotal = rated.reduce((a, p) => a + p.est.reduce((x: number, y) => x + (y ?? 0), 0), 0);
  const treat = (k: string | null) => TAX_TREATMENTS.find((t) => t.key === k)?.label ?? "Tax treatment not set";

  const yIdx = ytd;
  let c = 0;
  const cum = yIdx.map((i) => (c += s.ni[i] - s.distributions[i]));
  const vendors = f.entities.flatMap((e) => e.vendors).filter((v) => v.period === String(year) && v.is1099);
  const over = vendors.filter((v) => v.amount >= THRESHOLD_1099);
  const next = per.flatMap((p) => p.due).filter((d) => d > today).sort()[0];

  return (
    <>
      <PageHeader crumb={CRUMB}
        title={`Owners have taken ${m(dist)} against ${m(ni)} of ${year} earnings`}
        caption={`Book income stands in for taxable income; confirm adjustments with the CPA.${next ? ` Next estimate due ${longDate(next)}.` : ""} Tax treatment and rate come from Settings → Inputs and are pending David.`} />
      <div className="grid k6">
        <Kpi l={`Net income · ${year} YTD`} v={m(ni)} d="Book basis, accrual" />
        <Kpi l="Estimated tax · YTD" v={rated.length ? m(estTotal) : "—"} d={rated.length ? `${rated.length} of ${per.length} compan${per.length === 1 ? "y has" : "ies have"} a rate set` : <a href="/settings/inputs">Set a tax rate on Settings → Inputs</a>} />
        <Kpi l="Owner distributions · YTD" v={m(dist)} d={ni > 0 ? `${pc(dist / ni, 0)} of net income` : "From equity draw/distribution accounts"} />
        <Kpi l="Retained in business" v={m(ni - dist)} d="Net income − distributions" />
      </div>
      <div className="grid g2e">
        <Card title="Quarterly estimated payments" meta={`${year} tax year`} source={<><code>ProfitAndLoss</code> by quarter × rate from Settings → Inputs</>}>
          {per.map((p) => (
            <div key={p.e.entity} style={{ marginBottom: 14 }}>
              {per.length > 1 ? <div className="crumb" style={{ marginBottom: 4 }}>{getEntity(p.e.entity).short}</div> : null}
              <div className="muted" style={{ fontSize: 12, marginBottom: 6 }}>{treat(p.t)}{p.r !== null ? ` · ${pc(p.r, 1)} rate` : ""}{p.t === "pass_through" ? " · paid by members" : ""}{p.t === "reit" ? " · on undistributed income" : ""}</div>
              {p.r === null ? <p className="muted">No rate set. <a href="/settings/inputs">Add one on Settings → Inputs</a>.</p> : (
                <table className="stack">
                  <thead><tr><th>Quarter</th><th>Due</th><th>Estimate</th><th>Status</th></tr></thead>
                  <tbody>
                    {p.est.map((v, q) => (
                      <tr key={q}>
                        <td>Q{q + 1}</td><td>{longDate(p.due[q])}</td><td>{quarters[q].length ? n0(v ?? 0) : "—"}</td>
                        <td><span className={`chip ${p.due[q] < today ? "off" : "wn"}`}>{p.due[q] < today ? "Due date passed" : "Upcoming"}</span></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          ))}
          <p className="note">Payments made aren&apos;t visible to the dashboard; confirm them with the CPA.</p>
        </Card>
        <Card title="Net income vs distributions" meta={`${year} by month`} source={<><code>ProfitAndLoss</code> + equity distribution/draw balances</>}>
          <Fig label="Net income vs distributions" spec={{ kind: "combo", labels: yIdx.map((i) => monthLabel(months[i])), bars: [{ n: "Net income", v: yIdx.map((i) => s.ni[i]), c: C[2] }, { n: "Distributions", v: yIdx.map((i) => s.distributions[i]), c: C[1] }], lines: [{ n: "Cumulative retained", v: cum, c: C[0], r: true }] }} />
          <Legend items={[["Net income", C[2]], ["Distributions", C[1]], ["Cumulative retained (right axis)", C[0], true]]} />
        </Card>
      </div>
      <Card title="1099 readiness" meta="for January filing" source={<><code>Vendor</code> where Vendor1099 = true + <code>VendorExpenses</code></>}>
        <div className="grid g3" style={{ margin: 0 }}>
          <div><div className="big">{over.length}</div><div className="note">1099 vendors paid {m(THRESHOLD_1099)} or more this year (1099-NEC threshold for 2026 payments; confirm with CPA)</div></div>
          <div><div className="big">{vendors.length - over.length}</div><div className="note">1099 vendors under the threshold so far</div></div>
          <div><div className="big">—</div><div className="note">Investor 1099-INT counts come from Lendr in Phase 4. W-9 status isn&apos;t available from QuickBooks.</div></div>
        </div>
      </Card>
    </>
  );
}
