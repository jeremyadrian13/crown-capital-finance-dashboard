import { Fig } from "@/components/Fig";
import { NoData } from "@/components/NoData";
import { Card, Dl, Kpi, Legend, n0, PageHeader } from "@/components/ui";
import { C, money as m, pct as pc } from "@/lib/charts";
import { getEntity } from "@/lib/entities";
import { currentScope, loadFin } from "@/lib/fin/load";
import { monthEndLabel, monthName, runway, total } from "@/lib/fin/model";
import { axis, delta, scopeInputs } from "@/lib/fin/view";

export const dynamic = "force-dynamic";
const CRUMB = "Finance · Cash & liquidity";

const addDays = (iso: string, d: number) => new Date(Date.parse(`${iso}T12:00:00Z`) + d * 86400_000).toISOString().slice(0, 10);
const short = (iso: string) => `${Number(iso.slice(5, 7))}/${Number(iso.slice(8, 10))}`;

export default async function Cash() {
  const f = await loadFin(await currentScope());
  if (!f) return <NoData crumb={CRUMB} title="Cash & liquidity" />;
  const { s, asOf, months } = f;
  const { all, labels, last12 } = axis(f);
  const inp = scopeInputs(f);
  const i = asOf, j = Math.max(0, asOf - 1);
  const ser = (v: number[]) => last12.map((k) => v[k]);

  // Bank accounts: live QuickBooks balances (as of the sync), not month-end.
  const banks = f.entities.flatMap((e) => e.accounts).filter((a) => a.accountType === "Bank" && a.active);
  const bankTotal = banks.reduce((a, b) => a + (b.currentBalance ?? 0), 0);

  // Cash bridge for the last complete month. "Other" is the plug so the bridge always closes.
  const invNet = delta(s.invNotes)[i], locNet = delta(s.loc)[i], wc = s.cfo[i] - s.ni[i];
  const parts = [
    { n: "Net income", v: s.ni[i] }, { n: "Working capital", v: wc }, { n: "Loans funded", v: -s.funded[i] }, { n: "Loans repaid", v: s.repaid[i] },
    { n: "Investor capital net", v: invNet }, { n: "Line of credit net", v: locNet }, { n: "Owner distributions", v: -s.distributions[i] },
  ];
  const other = s.cash[i] - (asOf ? s.cash[j] : 0) - parts.reduce((a, p) => a + p.v, 0);
  const steps = [
    { n: `Cash ${monthEndLabel(months[j], false)}`, v: asOf ? s.cash[j] : 0, t: true },
    ...parts.filter((p) => Math.abs(p.v) >= 0.5),
    ...(Math.abs(other) >= 0.5 ? [{ n: "Other investing & financing", v: other }] : []),
    { n: `Cash ${monthEndLabel(months[i], false)}`, v: s.cash[i], t: true },
  ];

  // 13-week forecast from open invoices and bills by due date (overdue and undated land in week 1).
  const items = f.entities.flatMap((e) => e.openItems);
  const start = banks.length ? bankTotal : s.cash.at(-1)!;
  let bal = start;
  const weeks = Array.from({ length: 13 }, (_, w) => {
    const from = addDays(f.today, w * 7), to = addDays(from, 7);
    const inWeek = (d: string | null) => (w === 0 ? !d || d < to : !!d && d >= from && d < to);
    const inflow = items.filter((o) => o.kind === "Invoice" && inWeek(o.dueDate)).reduce((a, o) => a + o.balance, 0);
    const outflow = items.filter((o) => o.kind === "Bill" && inWeek(o.dueDate)).reduce((a, o) => a + o.balance, 0);
    bal += inflow - outflow;
    return { l: short(from), in: inflow, out: -outflow, bal };
  });
  const low = Math.min(...weeks.map((w) => w.bal));
  const undrawn = inp.locLimit - s.loc[i];
  const rw = runway(s, asOf);
  const ph = (on: boolean) => (on ? <span className="chip wn ph">placeholder</span> : null);
  const hasLoc = s.loc.some((x) => x !== 0);

  return (
    <>
      <PageHeader crumb={CRUMB}
        title={hasLoc ? `${m(s.cash[i])} in the bank and ${m(undrawn)} undrawn on the line` : `${m(s.cash[i])} in the bank at ${monthEndLabel(months[i])}`}
        caption={`Thirteen weeks of open invoices and bills ${low >= inp.minCash ? "hold above" : "dip below"} the ${m(inp.minCash)} minimum${inp.minPlaceholder ? " (placeholder)" : ""}, with a projected low of ${m(low)}. Recurring payroll, investor interest and new fundings aren't modeled yet.`} />
      <div className="grid k6">
        <Kpi l={`Total cash · ${monthEndLabel(months[i], false)}`} v={m(s.cash[i])} d={asOf ? <><Dl c={s.cash[i]} p={s.cash[j]} /> vs {monthEndLabel(months[j], false)}</> : null} spark={ser(s.cash)} />
        <Kpi l={`Operating cash flow · ${monthName(months[i]).slice(0, 3)}`} v={m(s.cfo[i])} d={`TTM ${m(total(last12, s.cfo))}`} spark={ser(s.cfo)} />
        <Kpi l="Line of credit drawn" v={m(s.loc[i])} d={<>{pc(s.loc[i] / inp.locLimit, 0)} of {m(inp.locLimit)} limit{ph(inp.locPlaceholder)}</>} spark={ser(s.loc)} />
        <Kpi l="Operating runway" v={rw === null ? "—" : `${rw.toFixed(1)} mo`} d="Cash ÷ 3-month avg opex" />
        <Kpi l="13-week low point" v={m(low)} d={<>Projected, vs {m(inp.minCash)} minimum{ph(inp.minPlaceholder)}</>} spark={weeks.map((w) => w.bal)} />
      </div>
      <div className="grid g2">
        <Card title={`${monthName(months[i])} cash bridge`} meta={`${monthEndLabel(months[j], false)} → ${monthEndLabel(months[i], false)}`} source={<><code>CashFlow</code> report + Notes Receivable / investor notes / LOC balances</>}>
          <Fig size="t" label="Monthly cash bridge" spec={{ kind: "waterfall", steps }} />
        </Card>
        <Card title="Bank accounts" meta={`QuickBooks balance at last sync`} source={<><code>select * from Account where AccountType = &apos;Bank&apos;</code></>}>
          <table className="stack">
            <thead><tr><th style={{ textAlign: "left" }}>Account</th>{f.entities.length > 1 ? <th style={{ textAlign: "left" }}>Company</th> : null}<th>Balance</th></tr></thead>
            <tbody>
              {banks.map((b) => (
                <tr key={`${b.entity}-${b.accountId}`}><td style={{ textAlign: "left" }}>{b.name}</td>{f.entities.length > 1 ? <td style={{ textAlign: "left" }}>{getEntity(b.entity).short}</td> : null}<td>{n0(b.currentBalance ?? 0)}</td></tr>
              ))}
              <tr className="t"><td style={{ textAlign: "left" }}>Total cash</td>{f.entities.length > 1 ? <td /> : null}<td>{n0(bankTotal)}</td></tr>
            </tbody>
          </table>
          <p className="note" style={{ marginTop: 10 }}>Reconciliation dates aren&apos;t available from the QuickBooks API; check them in QuickBooks before reporting.</p>
          <div style={{ marginTop: 20 }}>
            <div className="ct"><h2>Line of credit</h2><span className="m">{m(inp.locLimit)} limit{ph(inp.locPlaceholder)}</span></div>
            <div className="meter"><span style={{ width: `${Math.min(100, Math.max(0, (s.loc[i] / inp.locLimit) * 100))}%` }} /></div>
            <div style={{ fontSize: 12, color: "var(--muted)" }}>{m(s.loc[i])} drawn · {m(undrawn)} available</div>
          </div>
        </Card>
      </div>
      <div className="grid g2e">
        <Card title="13-week cash forecast" meta="open invoices and bills by due date" source={<>open <code>Invoice</code> + <code>Bill</code> due dates</>}>
          <Fig label="13-week cash forecast" spec={{ kind: "combo", labels: weeks.map((w) => w.l), bars: [{ n: "Inflows", v: weeks.map((w) => w.in), c: C[2] }, { n: "Outflows", v: weeks.map((w) => w.out), c: C[4] }], lines: [{ n: "Ending cash", v: weeks.map((w) => w.bal), c: C[1] }], ref: inp.minCash, refL: `Min ${m(inp.minCash)}` }} />
          <Legend items={[["Inflows", C[2]], ["Outflows", C[4]], ["Ending cash", C[1], true], [`${m(inp.minCash)} minimum`, "var(--red)", true]]} />
        </Card>
        <Card title="Cash balance and line of credit" meta={`${labels.length} months`} source={<><code>BalanceSheet?summarize_column_by=Month</code></>}>
          <Fig label="Cash and line of credit by month" spec={{ kind: "combo", labels, bars: [{ n: "Cash", v: all.map((k) => s.cash[k]), c: C[0] }], lines: [{ n: "LOC balance", v: all.map((k) => s.loc[k]), c: C[1] }] }} />
          <Legend items={[["Cash", C[0]], ["LOC balance", C[1], true]]} />
        </Card>
      </div>
    </>
  );
}
