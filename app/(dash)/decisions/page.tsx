import { Fig } from "@/components/Fig";
import { NoData } from "@/components/NoData";
import { Scenario } from "@/components/Scenario";
import { Card, Kpi, Legend, PageHeader } from "@/components/ui";
import { C, money as m, pct as pc } from "@/lib/charts";
import { capacity, ratios } from "@/lib/fin/cfo";
import { currentScope, loadFin } from "@/lib/fin/load";
import { monthEndLabel, total } from "@/lib/fin/model";
import { axis, scopeInputs } from "@/lib/fin/view";

export const dynamic = "force-dynamic";
const CRUMB = "Finance · Decisions";

const addDays = (iso: string, d: number) => new Date(Date.parse(`${iso}T12:00:00Z`) + d * 86400_000).toISOString().slice(0, 10);
const short = (iso: string) => `${Number(iso.slice(5, 7))}/${Number(iso.slice(8, 10))}`;
const BPS = [-200, -100, 0, 100, 200];
const DEFAULT_LOC_RATE = 0.09;

export default async function Decisions() {
  const f = await loadFin(await currentScope());
  if (!f) return <NoData crumb={CRUMB} title="Decisions" />;
  const { s, asOf, months } = f;
  const { last12 } = axis(f);
  const inp = scopeInputs(f);
  const cap = capacity(s, asOf, inp.minCash, inp.locLimit);
  const r = ratios(s, last12);
  const ph = (on: boolean) => (on ? <span className="chip wn ph">placeholder</span> : null);

  const avg = (v: number[]) => total(last12, v) / last12.length;
  const locAvg = avg(s.loc), locInt = total(last12, s.locInt);
  const locRateActual = locAvg > 1000 && locInt > 0;
  const fundingAvg = avg(s.invNotes) + locAvg;
  const book = s.notesRec[asOf];

  // Breakeven: the book size whose net interest margin pays for operating expense.
  const opex = total(last12, s.opex);
  const breakeven = r.nim && r.nim > 0 ? opex / r.nim : null;

  // 13-week outlook: open invoices and bills by due date plus a run rate for everything recurring.
  const run = [asOf - 2, asOf - 1, asOf].filter((i) => i >= 0);
  const perWeek = (v: number[]) => (total(run, v) / run.length) * 12 / 52;
  const weeklyIn = perWeek(s.interest) + perWeek(s.rev.map((x, i) => x - s.interest[i]));
  const weeklyOut = perWeek(s.opex) + perWeek(s.investorInt) + perWeek(s.locInt);
  const items = f.entities.flatMap((e) => e.openItems);
  const banks = f.entities.flatMap((e) => e.accounts).filter((a) => a.accountType === "Bank" && a.active);
  let bal = banks.length ? banks.reduce((a, b) => a + (b.currentBalance ?? 0), 0) : s.cash[asOf];
  const weeks = Array.from({ length: 13 }, (_, w) => {
    const from = addDays(f.today, w * 7), to = addDays(from, 7);
    const inWeek = (d: string | null) => (w === 0 ? !d || d < to : !!d && d >= from && d < to);
    const inflow = weeklyIn + items.filter((o) => o.kind === "Invoice" && inWeek(o.dueDate)).reduce((a, o) => a + o.balance, 0);
    const outflow = weeklyOut + items.filter((o) => o.kind === "Bill" && inWeek(o.dueDate)).reduce((a, o) => a + o.balance, 0);
    bal += inflow - outflow;
    return { l: short(from), in: inflow, out: -outflow, bal };
  });
  const low = Math.min(...weeks.map((w) => w.bal));

  const title = `${m(cap.total)} available to lend today`;
  const caption = `${m(Math.max(0, cap.cashAbove))} of cash above the ${m(inp.minCash)} minimum and ${m(cap.locRoom)} undrawn on the line${inp.locPlaceholder || inp.minPlaceholder ? " (placeholder limit or minimum: set them on Settings → Inputs)" : ""}. Move the sliders to see what a funding or rate decision does to profit, return and liquidity.`;

  return (
    <>
      <PageHeader crumb={CRUMB} title={title} caption={caption} />
      <div className="grid k6">
        <Kpi l="Lending capacity" v={m(cap.total)} d="Cash above minimum + undrawn line" />
        <Kpi l={`Cash · ${monthEndLabel(months[asOf], false)}`} v={m(s.cash[asOf])} d={<>Minimum {m(inp.minCash)}{ph(inp.minPlaceholder)}</>} />
        <Kpi l="Undrawn line of credit" v={m(cap.locRoom)} d={<>{m(s.loc[asOf])} drawn of {m(inp.locLimit)}{ph(inp.locPlaceholder)}</>} />
        <Kpi l="Breakeven loan book" v={breakeven === null ? "—" : m(breakeven)} d={breakeven === null ? "Needs a positive net interest margin" : <>Book today {m(book)} · {book >= breakeven ? `${pc(book / breakeven - 1, 0)} above` : `${pc(1 - book / breakeven, 0)} below`}</>} />
        <Kpi l="13-week low point" v={m(low)} d="Open items + 3-month run rate" spark={weeks.map((w) => w.bal)} />
      </div>

      <Card title="What if" meta="move the sliders" source="trailing 12 months of ProfitAndLoss + BalanceSheet" sourceLabel="Based on">
        <Scenario base={{
          ni: total(last12, s.ni), equity: avg(s.equity), book, yield: r.yield ?? 0.12,
          cash: s.cash[asOf], minCash: inp.minCash, loc: s.loc[asOf], locLimit: inp.locLimit,
          locRate: locRateActual ? locInt / locAvg : DEFAULT_LOC_RATE, locRateActual, placeholders: inp.locPlaceholder || inp.minPlaceholder,
        }} />
      </Card>

      <div className="grid g2e">
        <Card title="Rate sensitivity" meta="change in annual net income" source={<>avg loan book {m(avg(s.notesRec))} and avg funding {m(fundingAvg)}, trailing 12 months</>} sourceLabel="Based on">
          <table className="heat">
            <thead><tr><th style={{ textAlign: "left" }}>Book yield ↓ · Funding cost →</th>{BPS.map((c) => <th key={c}>{c > 0 ? "+" : c < 0 ? "−" : ""}{Math.abs(c)} bps</th>)}</tr></thead>
            <tbody>
              {BPS.map((y) => (
                <tr key={y}>
                  <td style={{ textAlign: "left" }}>{y > 0 ? "+" : y < 0 ? "−" : ""}{Math.abs(y)} bps</td>
                  {BPS.map((c) => {
                    const v = avg(s.notesRec) * (y / 1e4) - fundingAvg * (c / 1e4);
                    const span = Math.max(1, avg(s.notesRec) * 0.02 + fundingAvg * 0.02);
                    const a = Math.min(0.55, Math.abs(v) / span);
                    return <td key={c} style={{ background: v === 0 ? undefined : `color-mix(in srgb, ${v > 0 ? "var(--forest)" : "var(--red)"} ${Math.round(a * 100)}%, transparent)` }}>{v === 0 ? "—" : `${v > 0 ? "+" : "−"}${m(Math.abs(v))}`}</td>;
                  })}
                </tr>
              ))}
            </tbody>
          </table>
          <p className="note" style={{ marginTop: 10 }}>Rows reprice the whole loan book; columns reprice investor notes and the line of credit. Preferred equity returns are fixed and not included.</p>
        </Card>
        <Card title="13-week cash outlook" meta="open items + run rate" source={<>open <code>Invoice</code> + <code>Bill</code> due dates; 3-month average interest, fees, opex and interest paid</>}>
          <Fig label="13-week cash outlook" spec={{ kind: "combo", labels: weeks.map((w) => w.l), bars: [{ n: "Inflows", v: weeks.map((w) => w.in), c: C[2] }, { n: "Outflows", v: weeks.map((w) => w.out), c: C[4] }], lines: [{ n: "Ending cash", v: weeks.map((w) => w.bal), c: C[1] }], ref: inp.minCash, refL: `Min ${m(inp.minCash)}` }} />
          <Legend items={[["Inflows", C[2]], ["Outflows", C[4]], ["Ending cash", C[1], true], [`${m(inp.minCash)} minimum`, "var(--red)", true]]} />
          <p className="note" style={{ marginTop: 8 }}>Excludes new fundings, payoffs and capital raised or returned; use the what-if above for those.</p>
        </Card>
      </div>
    </>
  );
}
