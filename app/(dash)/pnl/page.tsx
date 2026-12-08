import { Fig } from "@/components/Fig";
import { NoData } from "@/components/NoData";
import { Card, Legend, n0, PageHeader, Seg } from "@/components/ui";
import { C, money as m, pct as pc } from "@/lib/charts";
import { getEntity } from "@/lib/entities";
import { currentScope, loadFin } from "@/lib/fin/load";
import { derive, monthLabel, periodIdx, priorYear, total } from "@/lib/fin/model";
import { groupLines, nonZero } from "@/lib/fin/view";

export const dynamic = "force-dynamic";
const CRUMB = "Finance · Profit & Loss";

type Row = { kind: "h" | "" | "t" | "gt"; name: string; v?: number[]; cost?: boolean };

export default async function Pnl({ searchParams }: { searchParams: Promise<{ u?: string }> }) {
  const pctMode = (await searchParams).u === "pct";
  const f = await loadFin(await currentScope());
  if (!f) return <NoData crumb={CRUMB} title="Profit & Loss" />;
  const { s, asOf, months, ledger } = f;
  const last12 = periodIdx(months, asOf, "TTM");
  const ytd = periodIdx(months, asOf, "YTD"), pytd = priorYear(ytd);
  const shown = [...last12, ...ytd, ...pytd];
  const year = months[asOf].slice(0, 4), pyear = String(Number(year) - 1);

  const section = (group: string, cost: boolean): Row[] =>
    nonZero(groupLines(ledger, group), shown).map((r) => ({ kind: "", name: r.line, v: r.v, cost }));
  const otherInc = section("other_income", false), otherExp = section("other_expense", true);
  const rows: Row[] = [
    { kind: "h", name: "Revenue" }, ...section("revenue", false), { kind: "t", name: "Total revenue", v: s.rev },
    { kind: "h", name: "Cost of funds & origination" }, ...section("cost_of_revenue", true), { kind: "t", name: "Total cost of revenue", v: s.cof, cost: true },
    { kind: "t", name: "Net lending income (gross profit)", v: s.gp },
    { kind: "h", name: "Operating expenses" }, ...section("opex", true), { kind: "t", name: "Total operating expenses", v: s.opex, cost: true },
    { kind: "t", name: "Net operating income", v: s.noi },
    ...(otherInc.length ? [{ kind: "h", name: "Other income" } as Row, ...otherInc] : []),
    ...(otherExp.length ? [{ kind: "h", name: "Other expense" } as Row, ...otherExp] : []),
    { kind: "gt", name: "Net income", v: s.ni },
  ];
  const cell = (v: number[], ix: number[]) => {
    const a = total(ix, v);
    if (!pctMode) return n0(a);
    const r = total(ix, s.rev);
    return r ? pc(a / r) : "—";
  };
  const yoy = (r: Row) => {
    if (!pytd.length) return null;
    const a = total(ytd, r.v!), b = total(pytd, r.v!);
    if (!b) return null;
    return <span className={(a >= b) !== !!r.cost ? "up" : "dn"}>{a >= b ? "+" : "−"}{pc(Math.abs(a / b - 1))}</span>;
  };

  const niY = total(ytd, s.ni), niP = pytd.length ? total(pytd, s.ni) : null;
  const title = niP && niY > 0 && niP > 0
    ? `Net income is ${niY >= niP ? "up" : "down"} ${pc(Math.abs(niY / niP - 1))} year to date on ${m(total(ytd, s.rev))} of revenue`
    : `Year-to-date net income of ${m(niY)} on ${m(total(ytd, s.rev))} of revenue`;
  const all = months.slice(0, asOf + 1).map((_, i) => i);
  const labels = all.map((i) => monthLabel(months[i]));
  const revLines = nonZero(groupLines(ledger, "revenue"), all);
  const mg = (num: number[]) => all.map((i) => (s.rev[i] ? num[i] / s.rev[i] : 0));

  // Combined view: each company as it stands in QuickBooks, what was removed between them, and the result.
  const ytdMonths = new Set(ytd.map((i) => months[i]));
  const ytdOf = (l: { months: string[] }, v: number[]) => l.months.reduce((a, mo, i) => a + (ytdMonths.has(mo) ? v[i] : 0), 0);
  const RECON = [
    { n: "Revenue", k: (d: ReturnType<typeof derive>) => d.rev },
    { n: "Cost of revenue", k: (d: ReturnType<typeof derive>) => d.cof },
    { n: "Operating expenses", k: (d: ReturnType<typeof derive>) => d.opex },
    { n: "Other income, net", k: (d: ReturnType<typeof derive>) => d.otherInc.map((x, i) => x - d.otherExp[i]) },
    { n: "Net income", k: (d: ReturnType<typeof derive>) => d.ni },
  ];
  const combined = f.entities.length > 1;
  const recon = combined ? f.entities.map((e) => ({ e, full: derive(e.ledger), kept: derive(e.ledgerNoIc) })) : [];
  const removed = combined
    ? f.series.filter((a) => a.st === "PL" && a.ic).map((a) => ({ a, y: ytd.reduce((t, i) => t + a.v[i], 0) })).filter((x) => Math.abs(x.y) >= 0.5).sort((x, y) => Math.abs(y.y) - Math.abs(x.y))
    : [];

  return (
    <>
      <PageHeader crumb={CRUMB} title={title}
        caption="Monthly accrual P&L, mapped from the QuickBooks chart of accounts into lender categories. Cost of funds sits above the line so gross profit reads as net lending income.">
        <Seg label="Units" items={[{ href: "/pnl", text: "Dollars", on: !pctMode }, { href: "/pnl?u=pct", text: "% of revenue", on: pctMode }]} />
      </PageHeader>
      <Card title="Income statement" meta={`${monthLabel(months[last12[0]])} – ${monthLabel(months[asOf])} · YTD vs prior YTD`}
        source={<><code>ProfitAndLoss?summarize_column_by=Month&amp;accounting_method=Accrual</code> + account map</>}>
        <div className="scroll">
          <table className="pnl">
            <thead><tr><th>Account group</th>{last12.map((i) => <th key={i}>{monthLabel(months[i])}</th>)}<th>YTD {year}</th><th>YTD {pyear}</th><th>YoY</th></tr></thead>
            <tbody>
              {rows.map((r, k) => r.kind === "h"
                ? <tr key={k} className="h"><td colSpan={last12.length + 4}>{r.name}</td></tr>
                : (
                  <tr key={k} className={r.kind || undefined}>
                    <td className={r.kind ? undefined : "i"}>{r.name}</td>
                    {last12.map((i) => <td key={i}>{cell(r.v!, [i])}</td>)}
                    <td><b>{cell(r.v!, ytd)}</b></td>
                    <td>{pytd.length ? cell(r.v!, pytd) : "—"}</td>
                    <td>{yoy(r)}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      </Card>
      {combined ? (
        <div className="grid g2e" style={{ marginTop: 18 }}>
          <Card title="How the companies combine" meta={`YTD ${year}`} source={<><code>ProfitAndLoss</code> per company + intercompany flags</>}>
            <table className="stack">
              <thead><tr><th style={{ textAlign: "left" }}></th>{recon.map(({ e }) => <th key={e.entity}>{getEntity(e.entity).short}</th>)}<th>Intercompany removed</th><th>Combined</th></tr></thead>
              <tbody>
                {RECON.map((row) => {
                  const own = recon.map(({ e, full }) => ytdOf(e.ledger, row.k(full)));
                  const kept = recon.reduce((a, { e, kept }) => a + ytdOf(e.ledgerNoIc, row.k(kept)), 0);
                  const gone = kept - own.reduce((a, b) => a + b, 0);
                  return (
                    <tr key={row.n} className={row.n === "Net income" ? "t" : undefined}>
                      <td style={{ textAlign: "left" }}>{row.n}</td>
                      {own.map((v, k) => <td key={k}>{n0(v)}</td>)}
                      <td>{Math.abs(gone) >= 0.5 ? n0(gone) : <span className="muted">—</span>}</td>
                      <td><b>{n0(kept)}</b></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <p className="note" style={{ marginTop: 10 }}>Each company&apos;s column matches its own QuickBooks P&amp;L. Fees one selected company pays another are income to one and expense to the other, so both sides come out of the combined view; net income is unchanged by it.</p>
          </Card>
          <Card title="Intercompany accounts removed" meta={`YTD ${year}`} source="Settings → Account mapping (automatic or set by an admin)">
            {removed.length ? (
              <table className="stack"><tbody>
                {removed.map(({ a, y }) => <tr key={`${a.entity}-${a.accountId}`}><td>{a.path}</td><td style={{ textAlign: "left" }}>{getEntity(a.entity).short}</td><td>{n0(y)}</td></tr>)}
              </tbody></table>
            ) : <p className="muted empty">Nothing passed between the selected companies this year.</p>}
          </Card>
        </div>
      ) : null}
      <div className="grid g2e" style={{ marginTop: 18 }}>
        <Card title="Revenue by stream" meta={`${labels.length} months, stacked`} source={<code>ProfitAndLoss</code>}>
          <Fig label="Revenue by stream" spec={{ kind: "combo", labels, stack: true, bars: revLines.map((r, k) => ({ n: r.line, v: all.map((i) => r.v[i]), c: C[k % C.length] })) }} />
          <Legend items={revLines.map((r, k) => [r.line.replace(" — loans", ""), C[k % C.length]] as [string, string])} />
        </Card>
        <Card title="Margins" meta="gross = net lending income ÷ revenue" source="derived" sourceLabel="Source">
          <Fig label="Gross and net margin by month" spec={{ kind: "combo", labels, f: "pct0", ft: "pct1", lines: [{ n: "Gross margin", v: mg(s.gp), c: C[1] }, { n: "Net margin", v: mg(s.ni), c: C[2], area: true }] }} />
          <Legend items={[["Gross margin", C[1], true], ["Net margin", C[2], true]]} />
        </Card>
      </div>
    </>
  );
}
