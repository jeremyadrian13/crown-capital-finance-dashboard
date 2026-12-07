import { Fig } from "@/components/Fig";
import { NoData } from "@/components/NoData";
import { Card, Dl, Dpt, Kpi, Legend, PageHeader, Seg } from "@/components/ui";
import { C, money as m, pct as pc } from "@/lib/charts";
import { currentScope, loadFin } from "@/lib/fin/load";
import { monthEndLabel, monthLabel, periodIdx, PERIODS, priorYear, ratio, runway, spread, total, type PeriodKey } from "@/lib/fin/model";
import { alerts, budgetRows, groupLines, isPeriod, nonZero, overviewHeadline, periodLabel } from "@/lib/fin/view";

export const dynamic = "force-dynamic";

const CRUMB = "Finance · Executive overview";

export default async function Overview({ searchParams }: { searchParams: Promise<{ p?: string }> }) {
  const sp = await searchParams;
  const per: PeriodKey = isPeriod(sp.p) ? sp.p : "MTD";
  const f = await loadFin(await currentScope());
  if (!f) return <NoData crumb={CRUMB} title="Overview" />;

  const { s, asOf, months } = f;
  const ix = periodIdx(months, asOf, per), pix = priorYear(ix);
  const last12 = periodIdx(months, asOf, "TTM");
  const ser = (v: number[]) => last12.map((i) => v[i]);
  const all = months.slice(0, asOf + 1).map((_, i) => i);
  const labels = all.map((i) => monthLabel(months[i]));

  const rev = total(ix, s.rev), prev = pix.length ? total(pix, s.rev) : null;
  const ni = total(ix, s.ni), pni = pix.length ? total(pix, s.ni) : null;
  const margin = ratio(ni, rev), pmargin = prev ? ratio(pni!, prev) : null;
  const spd = spread(s, ix), pspd = pix.length ? spread(s, pix) : null;
  const rw = runway(s, asOf);
  const head = overviewHeadline(f);
  const pl = periodLabel(f, per);
  const revLines = nonZero(groupLines(f.ledger, "revenue"), ix);
  const al = alerts(f);
  const bud = budgetRows(f);
  const spreadSeries = last12.map((i) => spread(s, [i]).spread ?? 0);

  return (
    <>
      <PageHeader crumb={CRUMB} title={head.title} caption={head.caption}>
        <Seg label="Period" items={PERIODS.map((k) => ({ href: k === "MTD" ? "/" : `/?p=${k}`, text: k, on: k === per }))} />
      </PageHeader>

      <div className="grid k6">
        <Kpi l={`Revenue · ${pl}`} v={m(rev)} d={<><Dl c={rev} p={prev} /> vs same period last year</>} spark={ser(s.rev)} />
        <Kpi l={`Net income · ${pl}`} v={m(ni)} d={<><Dl c={ni} p={pni} /> vs same period last year</>} spark={ser(s.ni)} />
        <Kpi l="Net margin" v={margin === null ? "—" : pc(margin)} d={<><Dpt c={margin} p={pmargin} /> vs last year</>} spark={ser(s.ni.map((x, i) => (s.rev[i] ? x / s.rev[i] : 0)))} />
        <Kpi l="Net interest spread" v={spd.spread === null ? "—" : pc(spd.spread, 2)}
          d={spd.spread === null ? "No loan book or funding mapped" : <>Yield {pc(spd.yield!, 2)} − cost of funds {pc(spd.cost!, 2)} · <Dpt c={spd.spread} p={pspd?.spread ?? null} /></>}
          spark={spd.spread === null ? null : spreadSeries} />
        <Kpi l={`Cash on hand · ${monthEndLabel(months[asOf], false)}`} v={m(s.cash[asOf])} d={asOf ? <><Dl c={s.cash[asOf]} p={s.cash[asOf - 1]} /> vs {monthEndLabel(months[asOf - 1], false)}</> : null} spark={ser(s.cash)} />
        <Kpi l="Operating runway" v={rw === null ? "—" : `${rw.toFixed(1)} mo`} d="Cash ÷ 3-month average operating expense" />
      </div>

      <div className="grid g2">
        <Card title="Revenue, total cost and net income" meta={`${labels.length} months`} source={<><code>ProfitAndLoss</code> summarize_column_by=Month</>}>
          <Fig label="Revenue, total cost and net income by month" spec={{
            kind: "combo", labels,
            bars: [{ n: "Revenue", v: all.map((i) => s.rev[i]), c: C[0] }, { n: "Total costs", v: all.map((i) => s.cof[i] + s.opex[i]), c: C[4] }],
            lines: [{ n: "Net income", v: all.map((i) => s.ni[i]), c: C[2], r: true }],
          }} />
          <Legend items={[["Revenue", C[0]], ["Cost of funds + operating expense", C[4]], ["Net income (right axis)", C[2], true]]} />
        </Card>
        <Card title="Revenue mix" meta={pl} source={<><code>ProfitAndLoss</code> income accounts, mapped</>}>
          {revLines.length && rev > 0 ? (
            <>
              <Fig size="s" label="Revenue mix" spec={{ kind: "donut", center: m(rev), sub: "revenue", items: revLines.map((r, k) => ({ n: r.line, v: Math.max(0, total(ix, r.v)), c: C[k % C.length] })) }} />
              <Legend items={revLines.map((r, k) => [r.line.replace(" — loans", ""), C[k % C.length]] as [string, string])} />
            </>
          ) : <p className="muted empty">No revenue in this period.</p>}
        </Card>
      </div>

      <div className="grid g2e">
        <Card title="Needs attention" meta="auto-flagged" source="rules engine over synced reports">
          {al.map((a, k) => (
            <div key={k} className="al"><i className={a.level} /><div>{a.href ? <a href={a.href}>{a.title}</a> : a.title}<span className="s">{a.detail}</span></div></div>
          ))}
        </Card>
        <Card title={`${months[asOf].slice(0, 4)} budget vs actual`} meta={bud ? `${periodLabel(f, "YTD")} · marker = budget` : undefined} source={<>Manual budget on <a href="/settings/inputs">Settings → Inputs</a> (no budget in QuickBooks)</>} sourceLabel="Source">
          {bud && bud.length ? (
            <div className="rows">
              {bud.map((r) => {
                const mx = Math.max(Math.abs(r.a), Math.abs(r.b)) * 1.1 || 1, v = r.b ? r.a / r.b - 1 : 0, good = r.inv ? v <= 0 : v >= 0;
                return (
                  <div key={r.n} className="hr">
                    <div>{r.n}<span className="s">Budget {m(r.b)}</span></div>
                    <div className="bar"><span style={{ width: `${(Math.max(0, r.a) / mx) * 100}%`, background: good ? "var(--c3)" : "var(--gold)" }} /><b style={{ left: `${(Math.max(0, r.b) / mx) * 100}%` }} /></div>
                    <div className="a">{m(r.a)} <span className={good ? "up" : "dn"}>{v >= 0 ? "+" : ""}{pc(v)}</span></div>
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="muted empty">No {months[asOf].slice(0, 4)} budget entered yet. <a href="/settings/inputs">Enter one on Settings → Inputs</a>.</p>
          )}
        </Card>
      </div>
    </>
  );
}
