import { Fig } from "@/components/Fig";
import { NoData } from "@/components/NoData";
import { Card, Legend, n0, PageHeader } from "@/components/ui";
import { C, money as m, pct as pc } from "@/lib/charts";
import { getEntity } from "@/lib/entities";
import { currentScope, loadFin } from "@/lib/fin/load";
import { monthName, periodIdx, priorYear, total } from "@/lib/fin/model";
import { axis, nonZero, opexDetail } from "@/lib/fin/view";

export const dynamic = "force-dynamic";
const CRUMB = "Finance · Expenses";
const THRESHOLD_1099 = 2000; // 1099-NEC threshold for 2026 payments (confirm with CPA)

export default async function Expenses() {
  const f = await loadFin(await currentScope());
  if (!f) return <NoData crumb={CRUMB} title="Expenses" />;
  const { s, asOf, months } = f;
  const { all, labels, last12 } = axis(f);
  const ytd = periodIdx(months, asOf, "YTD"), pytd = priorYear(ytd);
  const year = months[asOf].slice(0, 4), pyear = String(Number(year) - 1);
  // Every account in "Other" gets its own line here (the P&L only breaks out OPEX_BREAKOUT).
  const cats = nonZero(opexDetail(f, true), [...all]);
  const srt = [...cats].sort((a, b) => total(ytd, b.v) - total(ytd, a.v));
  const mx = Math.max(1, ...srt.map((c) => Math.max(total(ytd, c.v), pytd.length ? total(pytd, c.v) : 0))) * 1.08;
  const an = asOf >= 3
    ? cats.map((c) => { const a = (c.v[asOf - 1] + c.v[asOf - 2] + c.v[asOf - 3]) / 3; return { line: c.line, v: c.v[asOf], a, ch: a ? c.v[asOf] / a - 1 : null }; })
        .sort((x, y) => (y.ch ?? -Infinity) - (x.ch ?? -Infinity))
    : [];
  const top = srt.slice(0, 4);
  const rest = all.map((i) => s.opex[i] - top.reduce((a, c) => a + c.v[i], 0));
  const ratio = all.map((i) => (s.rev[i] ? s.opex[i] / s.rev[i] : 0));
  const ttmRev = total(last12, s.rev), avg = ttmRev ? total(last12, s.opex) / ttmRev : 0;
  const opexY = total(ytd, s.opex), revY = total(ytd, s.rev);

  const multi = f.entities.length > 1;
  const vendors = f.entities.flatMap((e) => e.vendors).filter((v) => v.period === year && v.amount > 0).sort((a, b) => b.amount - a.amount).slice(0, 12);

  return (
    <>
      <PageHeader crumb={CRUMB}
        title={`Operating expense is ${m(opexY)} this year` + (revY > 0 ? `, ${pc(opexY / revY)} of revenue` : "")}
        caption="Every category against the same months last year, with a check of this month against the trailing three-month average to catch surprises before they compound. The catch-all Other is broken out by QuickBooks account." />
      <div className="grid g2">
        <Card title="Operating expense by category" meta={pytd.length ? `${year} YTD · marker = ${pyear} YTD` : `${year} YTD`} source={<><code>ProfitAndLoss</code> expense accounts, mapped</>}>
          {srt.length ? (
            <div className="rows">
              {srt.map((c) => {
                const a = total(ytd, c.v), b = pytd.length ? total(pytd, c.v) : null, v = b ? a / b - 1 : null;
                return (
                  <div key={c.line} className="hr">
                    <div>{c.line}{b !== null ? <span className="s">{pyear}: {m(b)}</span> : null}</div>
                    <div className="bar"><span style={{ width: `${(Math.max(0, a) / mx) * 100}%` }} />{b !== null ? <b style={{ left: `${(Math.max(0, b) / mx) * 100}%` }} /> : null}</div>
                    <div className="a">{m(a)} {v !== null ? <span className={v <= 0 ? "up" : "dn"}>{v >= 0 ? "+" : "−"}{pc(Math.abs(v), 0)}</span> : null}</div>
                  </div>
                );
              })}
            </div>
          ) : <p className="muted empty">No operating expense mapped.</p>}
        </Card>
        <Card title="This month vs 3-month average" meta="flag at +25% and $1K" source="derived from monthly P&L" sourceLabel="Source">
          {an.length ? (
            <table className="stack">
              <thead><tr><th>Category</th><th>{monthName(months[asOf]).slice(0, 3)}</th><th>3-mo avg</th><th>Change</th></tr></thead>
              <tbody>
                {an.map((r) => (
                  <tr key={r.line}>
                    <td style={{ whiteSpace: "normal" }}>{r.line}</td><td>{n0(r.v)}</td><td>{n0(r.a)}</td>
                    <td>{r.ch === null ? "—" : <span className={`chip ${r.ch > 0.25 && r.v - r.a > 1000 ? "bd" : r.ch > 0.1 ? "wn" : "ok"}`}>{r.ch >= 0 ? "+" : "−"}{pc(Math.abs(r.ch), 0)}</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : <p className="muted empty">Needs four months of history.</p>}
        </Card>
      </div>
      <div className="grid g2e">
        <Card title="Monthly operating expense" meta={`${labels.length} months, stacked`} source={<code>ProfitAndLoss?summarize_column_by=Month</code>}>
          <Fig label="Monthly operating expense" spec={{ kind: "combo", labels, stack: true, bars: [...top.map((c, k) => ({ n: c.line, v: all.map((i) => c.v[i]), c: C[k] })), { n: "All other", v: rest, c: C[4] }] }} />
          <Legend items={[...top.map((c, k) => [c.line, C[k]] as [string, string]), ["All other", C[4]]]} />
        </Card>
        <Card title="Operating expense ratio" meta="opex ÷ revenue" source="derived" sourceLabel="Source">
          <Fig label="Operating expense ratio" spec={{ kind: "combo", labels, f: "pct0", ft: "pct1", lines: [{ n: "Opex ratio", v: ratio, c: C[0], area: true }, { n: "TTM average", v: ratio.map(() => avg), c: C[1], dash: true }] }} />
          <Legend items={[["Opex ratio", C[0], true], ["TTM average", C[1], true]]} />
        </Card>
      </div>
      <Card title="Top vendors" meta={`${year} YTD spend`} source={<><code>VendorExpenses</code> report + <code>Vendor.Vendor1099</code></>}>
        {vendors.length ? (
          <div className="scroll">
            <table className="stack">
              <thead><tr><th>Vendor</th>{multi ? <th style={{ textAlign: "left" }}>Company</th> : null}<th>YTD spend</th><th>{pyear}</th><th>1099</th></tr></thead>
              <tbody>
                {vendors.map((v) => {
                  const prior = f.entities.flatMap((e) => e.vendors).find((x) => x.entity === v.entity && x.vendorId === v.vendorId && x.period === pyear);
                  return (
                    <tr key={`${v.entity}-${v.vendorId}`}>
                      <td>{v.vendorName}</td>{multi ? <td style={{ textAlign: "left" }}>{getEntity(v.entity).short}</td> : null}
                      <td>{n0(v.amount)}</td><td>{prior ? n0(prior.amount) : "—"}</td>
                      <td>{v.is1099 ? <span className={`chip ${v.amount >= THRESHOLD_1099 ? "wn" : "off"}`}>{v.amount >= THRESHOLD_1099 ? "1099 due" : "1099 vendor"}</span> : "—"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : <p className="muted empty">No vendor spend this year.</p>}
      </Card>
    </>
  );
}
