import Link from "next/link";
import { Fig } from "@/components/Fig";
import { NoData } from "@/components/NoData";
import { Card, Kpi, Legend, n0, PageHeader, Seg } from "@/components/ui";
import { C, money as m } from "@/lib/charts";
import { getEntity } from "@/lib/entities";
import { byMonth, ownerSlug, pickOwner, splitTotal } from "@/lib/fin/owner";
import { INVESTOR_ENTITY, loadOwnerComp, OWNER_ENTITY } from "@/lib/fin/owner-load";
import { monthLabel, periodIdx, priorYear, total } from "@/lib/fin/model";
import { axis } from "@/lib/fin/view";

export const dynamic = "force-dynamic";
const CRUMB = "Finance · Owner compensation";
const usd0 = (n: number) => `$${n.toLocaleString("en-US")}`;
/** "Alex Q Sample" → "Alex Sample" (drops middle initials). */
const display = (o: string) => { const t = o.trim().split(/\s+/); return t.length > 2 ? `${t[0]} ${t.at(-1)}` : o; };

export default async function OwnerComp({ searchParams }: { searchParams: Promise<{ o?: string }> }) {
  const d = await loadOwnerComp();
  if (!d) return <NoData crumb={CRUMB} title="Owner compensation" />;
  const { f, owners, split, comp, dists, fund, capital, balances } = d;
  const ent = getEntity(OWNER_ENTITY).short;
  const fundName = getEntity(INVESTOR_ENTITY).short;
  if (!owners.length) {
    return (
      <PageHeader crumb={CRUMB} title="Add the owners to see effective compensation"
        caption={<>Enter the owners&apos; names exactly as they appear on payroll checks under <Link href={`/settings/inputs?entity=${OWNER_ENTITY}`}>Settings → Inputs → {ent}</Link>.</>} />
    );
  }

  // The selected owner: everything below is for this person.
  const k = pickOwner(owners, (await searchParams).o);
  const me = display(owners[k]);
  const n = owners.length;
  const share = 1 / n;

  const { months, asOf } = f;
  const { all, labels, last12 } = axis(f);
  const ytd = periodIdx(months, asOf, "YTD"), pytd = priorYear(ytd);
  const ttm = periodIdx(months, asOf, "TTM");
  const run = [asOf - 2, asOf - 1, asOf].filter((i) => i >= 0);
  const year = months[asOf].slice(0, 4), pyear = String(Number(year) - 1);
  const day = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
  const inYear = (iso: string, y: string) => iso.startsWith(y) && iso.slice(0, 7) <= months[asOf].slice(0, 7);

  // Effective compensation: this owner's share of each pooled piece.
  const wagesAll = months.map((_, i) => comp.wages.reduce((a, w) => a + w[i], 0));
  const parts = [
    { n: `Share of ${ent} net income`, v: comp.ni.map((x) => x * share), c: C[0] },
    { n: "Share of owners' payroll wages", v: wagesAll.map((x) => x * share), c: C[1] },
    { n: "Share of personal expense reimbursements", v: comp.reimb.map((x) => x * share), c: C[4] },
  ];
  const eff = comp.perOwner;
  const per = (ix: number[]) => total(ix, eff);
  const pYtd = pytd.length ? per(pytd) : null;
  const ownWages = comp.wages[k];

  // Partner distributions to this owner (positive = paid out).
  const mine = dists.filter((x) => x.owner === k);
  const sumD = (list: typeof mine) => list.reduce((a, x) => a + x.amount, 0);
  const dYtd = mine.filter((x) => inYear(x.date, year));
  const dMonthly = byMonth(months, mine, (x) => x.amount);
  const dFund = byMonth(months, mine.filter((x) => x.intoFund), (x) => x.amount);

  // This owner's capital in the Fund.
  const fAsOf = fund?.asOf ?? 0;
  const fMonths = fund?.months ?? [];
  const fAll = fMonths.slice(0, fAsOf + 1).map((_, i) => i);
  const accts = balances[k] ?? [];
  const bal = (i: number) => accts.reduce((a, s) => a + s.v[i], 0);
  const moves = capital.filter((x) => x.owner === k);
  const sumC = (kind: string, y: string) => moves.filter((x) => x.kind === kind && x.date.startsWith(y)).reduce((a, x) => a + x.amount, 0);
  const hasFund = !!fund && (moves.length > 0 || accts.length > 0);

  const rows: { name: string; v: number[]; t?: boolean }[] = [
    ...parts.map((p) => ({ name: p.n, v: p.v })),
    { name: `Effective compensation · ${me}`, v: eff, t: true },
  ];

  return (
    <>
      <PageHeader crumb={CRUMB} title={`${me}: ${m(per(ytd))} effective compensation year to date`}
        caption={`${ent} net income, plus the owners' payroll wages and personal expense reimbursements, split evenly between ${n === 2 ? "the two owners" : `${n} owners`}; then ${me}'s own partner distributions and investment in the ${fundName}.`}>
        <Seg label="Owner" items={owners.map((o, j) => ({ href: `/owner-comp?o=${ownerSlug(o)}`, text: display(o), on: j === k }))} />
      </PageHeader>

      {comp.unmatched.length ? (
        <div className="alert wn">No payroll wages found for {comp.unmatched.join(" and ")}. Check the name matches the payroll checks exactly on <Link href={`/settings/inputs?entity=${OWNER_ENTITY}`}>Settings → Inputs</Link>.</div>
      ) : null}

      <div className="grid k6">
        <Kpi l={`Effective comp · YTD ${year}`} v={m(per(ytd))} d={pYtd !== null && pYtd > 0 ? `${per(ytd) >= pYtd ? "Up" : "Down"} ${Math.abs((per(ytd) / pYtd - 1) * 100).toFixed(0)}% vs YTD ${pyear}` : ""} spark={last12.map((i) => eff[i])} />
        <Kpi l="Effective comp · last 12 months" v={m(per(ttm))} d={`Annual run rate ${m((per(run) / run.length) * 12)}`} />
        <Kpi l={`Payroll wages · YTD ${year}`} v={m(total(ytd, ownWages))} d={pytd.length ? `${m(total(pytd, ownWages))} same period ${pyear}` : ""} spark={last12.map((i) => ownWages[i])} />
        <Kpi l={`Distributions · YTD ${year}`} v={m(sumD(dYtd))} d={`${m(sumD(dYtd.filter((x) => x.intoFund)))} paid into the Fund`} spark={last12.map((i) => dMonthly[i])} />
        <Kpi l={`Capital in the Fund · ${fMonths.length ? monthLabel(fMonths[fAsOf]) : "—"}`} v={hasFund ? m(bal(fAsOf)) : "—"} d={hasFund ? `${m(sumC("In", year))} in · ${m(-sumC("Out", year))} out in ${year}` : "No capital account found"} spark={hasFund ? fAll.slice(-12).map(bal) : null} />
        <Kpi l={`Wages + distributions · YTD`} v={m(total(ytd, ownWages) + sumD(dYtd))} d="Paid out of Resources to or for this owner" />
      </div>

      <h2 className="sect">Effective compensation</h2>
      <div className="grid g2e">
        <Card title="What makes up the share" meta={`${labels.length} months, stacked`} source={<><code>ProfitAndLoss</code> net income + <code>GeneralLedger</code> wages and reimbursements</>}>
          <Fig label={`Effective compensation for ${me} by month`} spec={{ kind: "combo", labels, stack: true, bars: parts.map((p) => ({ n: p.n, v: all.map((i) => p.v[i]), c: p.c })) }} />
          <Legend items={parts.map((p) => [p.n, p.c] as [string, string])} />
        </Card>
        <Card title="Rolling 12 months" meta="annual pace" source="derived">
          <Fig label={`Effective compensation for ${me}, trailing 12 months`} spec={{
            kind: "combo", labels: labels.slice(11),
            lines: [{ n: "Trailing 12 months", v: all.slice(11).map((i) => total(all.slice(i - 11, i + 1), eff)), c: C[1], area: true }],
          }} />
          <p className="note">Each point is the sum of the 12 months ending that month.</p>
        </Card>
      </div>
      <Card title="Monthly build-up" meta={`${monthLabel(months[last12[0]])} – ${monthLabel(months[asOf])} · YTD vs prior YTD`} source={<><code>ProfitAndLoss</code> net income + <code>GeneralLedger</code> payroll checks by name and reimbursement transactions</>}>
        <div className="scroll">
          <table className="pnl">
            <thead><tr><th>Component</th>{last12.map((i) => <th key={i}>{monthLabel(months[i])}</th>)}<th>YTD {year}</th><th>YTD {pyear}</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.name} className={r.t ? "gt" : undefined}>
                  <td className={r.t ? undefined : "i"}>{r.name}</td>
                  {last12.map((i) => <td key={i}>{n0(r.v[i])}</td>)}
                  <td><b>{n0(total(ytd, r.v))}</b></td>
                  <td>{pytd.length ? n0(total(pytd, r.v)) : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="note" style={{ marginTop: 10 }}>
          Effective compensation pools {ent} net income, both owners&apos; payroll wages and the reimbursements, and splits the total evenly, so each line is this owner&apos;s {n === 2 ? "half" : `1/${n} share`}. {me}&apos;s own wages this year were {m(total(ytd, ownWages))}.{" "}
          {split.length ? <>Reimbursements are transactions split exactly as {split.map((r) => `${r.account} ${usd0(r.amount)}`).join(" + ")} = {usd0(splitTotal(split))}; {total(ytd, comp.reimbCount)} this year.</> : "No reimbursement split is set up, so none are added back."}{" "}
          Wages exclude employer payroll taxes. Months are when QuickBooks dates the transaction.
        </p>
      </Card>

      <h2 className="sect">Partner distributions from {ent}</h2>
      <div className="grid g2e">
        <Card title="Distributions by month" meta={`${labels.length} months`} source={<><code>GeneralLedger</code> Partner distributions, by line memo or payee</>}>
          <Fig label={`Partner distributions to ${me} by month`} spec={{ kind: "combo", labels, stack: true, bars: [
            { n: "Paid to the owner", v: all.map((i) => dMonthly[i] - dFund[i]), c: C[1] },
            { n: "Paid into the Fund", v: all.map((i) => dFund[i]), c: C[2] },
          ] }} />
          <Legend items={[["Paid to the owner", C[1]], ["Paid into the Fund", C[2]]]} />
        </Card>
        <Card title="Distributions" meta={`through ${monthLabel(months[asOf])}`} source={<><code>GeneralLedger</code> Partner distributions</>}>
          <table className="kv"><tbody>
            <tr><td>YTD {year}</td><td><b>{m(sumD(dYtd))}</b></td></tr>
            <tr><td>of which paid into the {fundName}</td><td>{m(sumD(dYtd.filter((x) => x.intoFund)))}</td></tr>
            <tr><td>of which split evenly (no owner named)</td><td>{m(sumD(dYtd.filter((x) => x.shared)))}</td></tr>
            <tr><td>{pyear}</td><td>{m(sumD(mine.filter((x) => x.date.startsWith(pyear))))}</td></tr>
            <tr><td>Since {monthLabel(months[0])}</td><td>{m(sumD(mine))}</td></tr>
          </tbody></table>
          {dYtd.length ? (
            <>
              <div className="sub" style={{ marginTop: 14 }}>{year} payments</div>
              <table className="stack"><tbody>
                {[...dYtd].reverse().map((x, j) => (
                  <tr key={j}>
                    <td style={{ textAlign: "left" }}>{day(x.date)}</td>
                    <td style={{ textAlign: "left" }}>{x.intoFund ? <span className="chip wn">into the Fund</span> : null}{x.shared ? <span className="muted"> no owner named · {n === 2 ? "half" : "share"}</span> : null}</td>
                    <td>{n0(x.amount)}</td>
                  </tr>
                ))}
              </tbody></table>
            </>
          ) : <p className="muted empty">No distributions this year.</p>}
          <p className="note" style={{ marginTop: 10 }}>Each distribution line goes to the owner named in its memo, else the payee. Distributions are always equal, so a line naming no owner is split evenly. Journal entries that reverse or reclassify a distribution reduce the total.</p>
        </Card>
      </div>

      <h2 className="sect">Investment in the {fundName}</h2>
      {hasFund ? (
        <>
          <div className="grid k6">
            <Kpi l={`Capital balance · ${monthLabel(fMonths[fAsOf])}`} v={m(bal(fAsOf))} d={accts.map((a) => a.path.split(":").at(-1)).join(", ")} spark={fAll.slice(-12).map(bal)} />
            <Kpi l={`Money in · ${year}`} v={m(sumC("In", year))} d={`${m(moves.filter((x) => x.kind === "In" && x.fromResources && x.date.startsWith(year)).reduce((a, x) => a + x.amount, 0))} paid in by ${ent}`} />
            <Kpi l={`Money out · ${year}`} v={m(-sumC("Out", year))} d="Withdrawals and redemptions" />
            <Kpi l={`Journal entries · ${year}`} v={m(sumC("Journal entry", year))} d="Usually reinvested preferred return" />
            <Kpi l={`Net added · ${year}`} v={m(sumC("In", year) + sumC("Out", year) + sumC("Journal entry", year))} d="In − out + journal entries" />
            <Kpi l={`Money in · ${pyear}`} v={m(sumC("In", pyear))} d={`${m(-sumC("Out", pyear))} out`} />
          </div>
          <div className="grid g2e">
            <Card title="Capital balance by month" meta={`${fAll.length} months`} source={<><code>BalanceSheet</code> {fundName} capital accounts named for {me}</>}>
              <Fig label={`${me}'s capital in the Fund by month`} spec={{ kind: "combo", labels: fAll.map((i) => monthLabel(fMonths[i])), lines: [{ n: me, v: fAll.map(bal), c: C[1], area: true }] }} />
            </Card>
            <Card title="Money in and out" meta="newest first" source={<><code>GeneralLedger</code> on {me}&apos;s capital accounts</>}>
              <div style={{ maxHeight: 420, overflowY: "auto" }}>
                <table className="stack">
                  <thead><tr><th style={{ textAlign: "left" }}>Date</th><th style={{ textAlign: "left" }}>Account</th><th style={{ textAlign: "left" }}>Type</th><th>Amount</th></tr></thead>
                  <tbody>
                    {[...moves].reverse().map((x, j) => (
                      <tr key={j}>
                        <td style={{ textAlign: "left" }}>{day(x.date)}</td>
                        <td style={{ textAlign: "left" }}>{x.account}</td>
                        <td style={{ textAlign: "left" }}>{x.kind === "In" ? <span className="chip ok">In{x.fromResources ? ` · from ${ent}` : ""}</span> : x.kind === "Out" ? <span className="chip off">Out</span> : <span className="chip wn">Journal entry</span>}</td>
                        <td>{n0(x.amount)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="note" style={{ marginTop: 10 }}>In = contributions, Out = withdrawals or redemptions. Journal entries are usually reinvested preferred return or transfers. “From {ent}” means {ent} paid it in, typically from this owner&apos;s distribution.</p>
            </Card>
          </div>
        </>
      ) : (
        <p className="muted empty">No capital account named for {me} in the {fundName}, or the Fund isn&apos;t synced yet.</p>
      )}
    </>
  );
}
