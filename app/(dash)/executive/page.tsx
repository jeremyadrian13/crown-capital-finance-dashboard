import { Fig } from "@/components/Fig";
import { NoData } from "@/components/NoData";
import { Card, Dpt, Kpi, Legend, PageHeader, Seg } from "@/components/ui";
import { C, money as m, pct as pc } from "@/lib/charts";
import { getEntity } from "@/lib/entities";
import { capacity, netIncomeDrivers, ratios, rollingRatio } from "@/lib/fin/cfo";
import { currentScope, loadFin } from "@/lib/fin/load";
import { derive, key, monthName, periodIdx, PERIODS, priorYear, total, type PeriodKey } from "@/lib/fin/model";
import { axis, isPeriod, opexDetail, periodLabel, scopeInputs } from "@/lib/fin/view";

export const dynamic = "force-dynamic";
const CRUMB = "Finance · Executive";

export default async function Executive({ searchParams }: { searchParams: Promise<{ p?: string }> }) {
  const sp = await searchParams;
  const per: PeriodKey = isPeriod(sp.p) ? sp.p : "TTM";
  const scope = await currentScope();
  const f = await loadFin(scope);
  if (!f) return <NoData crumb={CRUMB} title="Executive" />;
  const { s, asOf, months } = f;
  const { all, labels, last12 } = axis(f);
  const ix = periodIdx(months, asOf, per), pix = priorYear(ix);
  const r = ratios(s, ix), rp = pix.length ? ratios(s, pix) : null;
  const inp = scopeInputs(f);
  const cap = capacity(s, asOf, inp.minCash, inp.locLimit);
  const ser = (v: (number | null)[]) => last12.map((i) => v[i] ?? 0);
  const monthly = all.map((i) => ratios(s, [i]));
  const pl = periodLabel(f, per);
  const ph = (on: boolean) => (on ? <span className="chip wn ph">placeholder</span> : null);

  // Profit waterfall for the period: revenue streams in, costs out.
  const line = (g: string, l: string) => total(ix, f.ledger.pl[key(g, l)] ?? []);
  const interest = total(ix, s.interest), fees = total(ix, s.rev) - interest;
  const steps = [
    { n: "Loan interest", v: interest },
    { n: "Fees & other revenue", v: fees },
    { n: "Investor cost of capital", v: -line("cost_of_revenue", "Investor note interest") },
    { n: "Line of credit interest", v: -line("cost_of_revenue", "Line of credit interest") },
    { n: "Broker commissions", v: -line("cost_of_revenue", "Broker commissions") },
    { n: "Operating expense", v: -total(ix, s.opex) },
    { n: "Other income & expense", v: total(ix, s.otherInc) - total(ix, s.otherExp) },
  ].filter((x) => Math.abs(x.v) >= 0.5);
  const ni = total(ix, s.ni);

  // Month-over-month drivers of net income.
  const j = Math.max(0, asOf - 1);
  const drv = netIncomeDrivers(f.ledger, asOf, j, 5, opexDetail(f));
  const bridge = [
    { n: `${monthName(months[j]).slice(0, 3)} net income`, v: drv.prior, t: true },
    ...drv.drivers.map((d) => ({ n: d.label, v: d.v })),
    { n: `${monthName(months[asOf]).slice(0, 3)} net income`, v: drv.now, t: true },
  ];

  // Each company's contribution after intercompany (always from the consolidated view).
  const fa = scope === "all" ? f : await loadFin("all");
  const contrib = (fa?.entities ?? []).map((e) => {
    const d = derive(e.ledgerNoIc);
    const ni = months.map((mo) => { const p = e.ledgerNoIc.months.indexOf(mo); return p < 0 ? 0 : d.ni[p]; });
    return { name: getEntity(e.entity).short, ni };
  });

  const roeRoll = rollingRatio(s, asOf, (x) => x.roe);
  const nimRoll = rollingRatio(s, asOf, (x) => x.nim);
  const effRoll = rollingRatio(s, asOf, (x) => x.efficiency);
  const roll = all.filter((i) => roeRoll[i] !== null || nimRoll[i] !== null);

  const title = r.roe !== null
    ? `${pl}: ${m(ni)} net income, ${pc(r.roe)} return on equity${r.nim !== null ? `, ${pc(r.nim, 2)} net interest margin` : ""}`
    : `${pl}: ${m(ni)} net income`;
  const biggest = drv.drivers.filter((d) => d.label !== "Everything else")[0];

  return (
    <>
      <PageHeader crumb={CRUMB} title={title}
        caption={`${monthName(months[asOf])} net income was ${m(drv.now)}, ${drv.now >= drv.prior ? "up" : "down"} ${m(Math.abs(drv.now - drv.prior))} from ${monthName(months[j])}${biggest ? `; the biggest mover was ${biggest.label.toLowerCase()} (${biggest.v >= 0 ? "+" : "−"}${m(Math.abs(biggest.v))})` : ""}. Lending capacity today is ${m(cap.total)}.`}>
        <Seg label="Period" items={PERIODS.map((k) => ({ href: k === "TTM" ? "/executive" : `/executive?p=${k}`, text: k, on: k === per }))} />
      </PageHeader>

      <div className="grid k6">
        <Kpi l={`Net interest margin · ${per}`} v={r.nim === null ? "—" : pc(r.nim, 2)} d={<>(Interest − interest paid) ÷ avg book · <Dpt c={r.nim} p={rp?.nim ?? null} /></>} spark={ser(monthly.map((x) => x.nim))} />
        <Kpi l={`Portfolio yield · ${per}`} v={r.yield === null ? "—" : pc(r.yield, 2)} d={<>Loan interest ÷ avg book · <Dpt c={r.yield} p={rp?.yield ?? null} /></>} spark={ser(monthly.map((x) => x.yield))} />
        <Kpi l={`Cost of funds · ${per}`} v={r.cost === null ? "—" : pc(r.cost, 2)} d={<>Investor + LOC interest ÷ avg funding · <Dpt c={r.cost} p={rp?.cost ?? null} inv /></>} spark={ser(monthly.map((x) => x.cost))} />
        <Kpi l={`Efficiency ratio · ${per}`} v={r.efficiency === null ? "—" : pc(r.efficiency, 0)} d={<>Opex ÷ net revenue, lower is better · <Dpt c={r.efficiency} p={rp?.efficiency ?? null} inv /></>} spark={ser(monthly.map((x) => x.efficiency))} />
        <Kpi l={`Return on equity · ${per}`} v={r.roe === null ? "—" : pc(r.roe)} d={<>Annualized · <Dpt c={r.roe} p={rp?.roe ?? null} /></>} spark={ser(roeRoll)} />
        <Kpi l="Lending capacity today" v={m(cap.total)} d={<>Cash above {m(inp.minCash)} minimum + undrawn line · LOC {pc(s.loc[asOf] / inp.locLimit, 0)} used{ph(inp.locPlaceholder || inp.minPlaceholder)}</>} spark={ser(s.loc)} />
      </div>

      <div className="grid g2e">
        <Card title={`Profit waterfall · ${pl}`} meta={`${m(ni)} net income`} source={<><code>ProfitAndLoss</code>, mapped lines</>}>
          <Fig size="t" label="Profit waterfall" spec={{ kind: "waterfall", steps: [...steps, { n: "Net income", v: ni, t: true }] }} />
        </Card>
        <Card title="What changed this month" meta={`${monthName(months[j])} → ${monthName(months[asOf])}`} source={<><code>ProfitAndLoss</code>, mapped lines month over month</>}>
          <Fig size="t" label="Net income bridge, month over month" spec={{ kind: "waterfall", steps: bridge }} />
          <table className="stack" style={{ marginTop: 8 }}>
            <tbody>
              {drv.drivers.map((d) => (
                <tr key={d.label}><td style={{ textAlign: "left" }}>{d.label}</td><td style={{ color: d.v >= 0 ? "var(--forest)" : "var(--red)" }}>{d.v >= 0 ? "+" : "−"}{m(Math.abs(d.v))}</td><td className="muted" style={{ textAlign: "left" }}>{d.v >= 0 ? "helped" : "hurt"} net income</td></tr>
              ))}
            </tbody>
          </table>
        </Card>
      </div>

      <div className="grid g2e">
        <Card title="Net income by company" meta="after intercompany, monthly" source={<>each company&apos;s <code>ProfitAndLoss</code> excluding intercompany accounts</>}>
          {contrib.length ? (
            <>
              <Fig label="Net income by company" spec={{ kind: "combo", labels, stack: true, bars: contrib.map((c, k) => ({ n: c.name, v: all.map((i) => c.ni[i]), c: C[k] })), lines: [{ n: "Consolidated", v: all.map((i) => contrib.reduce((a, c) => a + c.ni[i], 0)), c: "var(--ink)" }] }} />
              <Legend items={[...contrib.map((c, k) => [c.name, C[k]] as [string, string]), ["Consolidated", "var(--ink)", true]]} />
            </>
          ) : <p className="muted empty">No companies synced.</p>}
        </Card>
        <Card title="Rolling 12-month returns" meta="each point is the trailing 12 months" source="derived from ProfitAndLoss + BalanceSheet">
          {roll.length ? (
            <>
              <Fig label="Rolling ROE, NIM and efficiency" spec={{ kind: "combo", labels: roll.map((i) => labels[i]), f: "pct0", ft: "pct1", lines: [
                { n: "Return on equity", v: roll.map((i) => roeRoll[i] ?? 0), c: C[0] },
                { n: "Net interest margin", v: roll.map((i) => nimRoll[i] ?? 0), c: C[2] },
                { n: "Efficiency ratio", v: roll.map((i) => effRoll[i] ?? 0), c: C[4], dash: true },
              ] }} />
              <Legend items={[["Return on equity", C[0], true], ["Net interest margin", C[2], true], ["Efficiency ratio", C[4], true]]} />
            </>
          ) : <p className="muted empty">Needs 12 months of history.</p>}
        </Card>
      </div>
    </>
  );
}
