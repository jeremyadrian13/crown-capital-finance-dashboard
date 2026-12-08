import Link from "next/link";
import { Fig } from "@/components/Fig";
import { NoData } from "@/components/NoData";
import { Card, Kpi, Legend, n0, PageHeader } from "@/components/ui";
import { C, money as m } from "@/lib/charts";
import { getEntity } from "@/lib/entities";
import { byMonth, splitTotal } from "@/lib/fin/owner";
import { INVESTOR_ENTITY, loadOwnerComp, OWNER_ENTITY } from "@/lib/fin/owner-load";
import { monthLabel, periodIdx, priorYear, total } from "@/lib/fin/model";
import { axis } from "@/lib/fin/view";

export const dynamic = "force-dynamic";
const CRUMB = "Finance · Owner compensation";
const usd0 = (n: number) => `$${n.toLocaleString("en-US")}`;

export default async function OwnerComp() {
  const d = await loadOwnerComp();
  if (!d) return <NoData crumb={CRUMB} title="Owner compensation" />;
  const { f, owners, split, comp, dists, fund, capital, balances } = d;
  const REIMBURSEMENT_TOTAL = splitTotal(split);
  const ent = getEntity(OWNER_ENTITY).short;
  if (!owners.length) {
    return (
      <PageHeader crumb={CRUMB} title="Add the owners to see effective compensation"
        caption={<>Enter the owners&apos; names exactly as they appear on payroll checks under <Link href={`/settings/inputs?entity=${OWNER_ENTITY}`}>Settings → Inputs → {ent}</Link>. Their wages are then added back to {ent} net income with the personal expense reimbursements, and the total is split evenly.</>} />
    );
  }

  const { months, asOf } = f;
  const { all, labels, last12 } = axis(f);
  const ytd = periodIdx(months, asOf, "YTD"), pytd = priorYear(ytd);
  const ttm = periodIdx(months, asOf, "TTM");
  const run = [asOf - 2, asOf - 1, asOf].filter((i) => i >= 0);
  const year = months[asOf].slice(0, 4), pyear = String(Number(year) - 1);
  const n = owners.length;
  const per = (ix: number[]) => total(ix, comp.perOwner);
  const wagesAll = months.map((_, i) => comp.wages.reduce((a, w) => a + w[i], 0));
  const pYtd = pytd.length ? per(pytd) : null;
  const divider = n === 2 ? "÷ 2" : `÷ ${n}`;

  const rows: { name: string; v: number[]; sub?: string; t?: boolean; gt?: boolean }[] = [
    { name: `${ent} net income`, v: comp.ni },
    ...owners.map((o, k) => ({ name: `Payroll wages · ${o}`, v: comp.wages[k] })),
    { name: "Personal expense reimbursements", v: comp.reimb, sub: "count" },
    { name: "Effective owner compensation", v: comp.total, t: true },
    { name: `Per owner (${divider})`, v: comp.perOwner, gt: true },
  ];
  const colors = [C[0], ...owners.map((_, k) => C[(k + 1) % C.length]), C[4]];
  const oc = (k: number) => C[(k + 1) % C.length];
  const first = (o: string) => o.split(" ")[0];
  const day = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

  // Partner distributions from Resources (positive = paid out).
  const inYear = (iso: string, y: string) => iso.startsWith(y) && iso.slice(0, 7) <= months[asOf].slice(0, 7);
  const dOwner = (k: number) => dists.filter((x) => x.owner === k);
  const sumD = (list: typeof dists, y?: string) => list.filter((x) => !y || inYear(x.date, y) || (y === pyear && x.date.startsWith(pyear))).reduce((a, x) => a + x.amount, 0);
  const distRows = owners.map((o, k) => ({ n: o, list: dOwner(k), c: oc(k) }));
  // One row per payment line in the payments list (a shared line appears once, at its full amount).
  const distYear = dists.filter((x) => inYear(x.date, year) && (!x.shared || x.owner === 0)).reverse();
  const sharedYtd = dists.filter((x) => x.shared && inYear(x.date, year)).reduce((a, x) => a + x.amount, 0);

  // Investments in the Income Fund.
  const fAsOf = fund?.asOf ?? 0;
  const fMonths = fund?.months ?? [];
  const fAll = fMonths.slice(0, fAsOf + 1).map((_, i) => i);
  const bal = (k: number, i: number) => balances[k].reduce((a, s) => a + s.v[i], 0);
  const cOwner = (k: number) => capital.filter((x) => x.owner === k);
  const sumC = (k: number, kind: string, y: string) => cOwner(k).filter((x) => x.kind === kind && x.date.startsWith(y)).reduce((a, x) => a + x.amount, 0);
  const hasFund = !!fund && (capital.length > 0 || balances.some((b) => b.length));

  return (
    <>
      <PageHeader crumb={CRUMB} title={`Effective compensation of ${m(per(ytd))} per owner year to date`}
        caption={`${ent} net income, plus the owners' payroll wages and ${split.length ? `the ${usd0(REIMBURSEMENT_TOTAL)} personal expense reimbursements` : "personal expense reimbursements (none set up yet)"}, split evenly between ${n === 2 ? "the two owners" : `${n} owners`}. Net income already has the wages and reimbursements deducted, so adding them back shows everything the business produced for the owners.`} />

      {comp.unmatched.length ? (
        <div className="alert wn">No payroll wages found for {comp.unmatched.join(" and ")}. Check the name matches the payroll checks exactly on <Link href={`/settings/inputs?entity=${OWNER_ENTITY}`}>Settings → Inputs</Link>.</div>
      ) : null}

      <div className="grid k6">
        <Kpi l={`Per owner · YTD ${year}`} v={m(per(ytd))} d={pYtd !== null && pYtd > 0 ? `${per(ytd) >= pYtd ? "Up" : "Down"} ${Math.abs((per(ytd) / pYtd - 1) * 100).toFixed(0)}% vs YTD ${pyear}` : `Total ${m(total(ytd, comp.total))} for both`} spark={last12.map((i) => comp.perOwner[i])} />
        <Kpi l="Per owner · last 12 months" v={m(per(ttm))} d={`${monthLabel(months[ttm[0]])} – ${monthLabel(months[asOf])}`} />
        <Kpi l="Per owner · annual run rate" v={m((per(run) / run.length) * 12)} d="Last 3 months × 4" />
        <Kpi l={`Wages · YTD ${year}`} v={m(total(ytd, wagesAll))} d={owners.map((o, k) => `${o.split(" ")[0]} ${m(total(ytd, comp.wages[k]))}`).join(" · ")} />
        <Kpi l={`Reimbursements · YTD ${year}`} v={m(total(ytd, comp.reimb))} d={`${total(ytd, comp.reimbCount)} payments of ${usd0(REIMBURSEMENT_TOTAL)}`} />
        <Kpi l={`${ent} net income · YTD`} v={m(total(ytd, comp.ni))} d={total(ytd, comp.total) ? `${((total(ytd, comp.ni) / total(ytd, comp.total)) * 100).toFixed(0)}% of effective comp` : ""} />
      </div>

      <div className="grid g2e">
        <Card title="What makes up owner compensation" meta={`${labels.length} months, stacked`} source={<><code>ProfitAndLoss</code> net income + <code>GeneralLedger</code> wages and reimbursements</>}>
          <Fig label="Owner compensation components by month" spec={{
            kind: "combo", labels, stack: true,
            bars: [
              { n: "Net income", v: all.map((i) => comp.ni[i]), c: colors[0] },
              ...owners.map((o, k) => ({ n: `Wages · ${o}`, v: all.map((i) => comp.wages[k][i]), c: colors[k + 1] })),
              { n: "Reimbursements", v: all.map((i) => comp.reimb[i]), c: colors.at(-1)! },
            ],
            lines: [{ n: "Per owner", v: all.map((i) => comp.perOwner[i]), c: "var(--ink)" }],
          }} />
          <Legend items={[["Net income", colors[0]], ...owners.map((o, k) => [`Wages · ${o}`, colors[k + 1]] as [string, string]), ["Reimbursements", colors.at(-1)!], ["Per owner", "var(--ink)", true]]} />
        </Card>
        <Card title="Per owner, rolling 12 months" meta="annual pace" source="derived">
          <Fig label="Per-owner compensation, trailing 12 months" spec={{
            kind: "combo", labels: labels.slice(11),
            lines: [{ n: "Per owner, trailing 12 months", v: all.slice(11).map((i) => total(all.slice(i - 11, i + 1), comp.perOwner)), c: C[1], area: true }],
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
                <tr key={r.name} className={r.gt ? "gt" : r.t ? "t" : undefined}>
                  <td className={r.t || r.gt ? undefined : "i"}>{r.name}{r.sub ? <span className="muted"> · {total(ytd, comp.reimbCount)} this year</span> : null}</td>
                  {last12.map((i) => <td key={i}>{n0(r.v[i])}</td>)}
                  <td><b>{n0(total(ytd, r.v))}</b></td>
                  <td>{pytd.length ? n0(total(pytd, r.v)) : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="note" style={{ marginTop: 10 }}>
          {split.length
            ? <>Reimbursements are transactions split exactly as {split.map((r) => `${r.account} ${usd0(r.amount)}`).join(" + ")} = {usd0(REIMBURSEMENT_TOTAL)} (set on <Link href={`/settings/inputs?entity=${OWNER_ENTITY}`}>Settings → Inputs</Link>).</>
            : <>No reimbursement split is set up, so none are added back. Enter it on <Link href={`/settings/inputs?entity=${OWNER_ENTITY}`}>Settings → Inputs</Link>.</>}
          Wages are the Wages lines on payroll checks for each owner (employer taxes not included). Months are when QuickBooks dates the transaction.
        </p>
      </Card>

      <h2 className="sect">Partner distributions from {ent}</h2>
      <div className="grid g2e">
        <Card title="Distributions by month" meta={`${labels.length} months, stacked`} source={<><code>GeneralLedger</code> Partner distributions, by payee or memo</>}>
          <Fig label="Partner distributions by month and owner" spec={{ kind: "combo", labels, stack: true, bars: distRows.map((x) => ({ n: x.n, v: all.map((i) => byMonth(months, x.list, (y) => y.amount)[i]), c: x.c })) }} />
          <Legend items={distRows.map((x) => [x.n, x.c] as [string, string])} />
        </Card>
        <Card title="Distributions by owner" meta={`through ${monthLabel(months[asOf])}`} source={<><code>GeneralLedger</code> Partner distributions</>}>
          <table className="stack">
            <thead><tr><th style={{ textAlign: "left" }}>Owner</th><th>YTD {year}</th><th>Into the Fund · YTD</th><th>Split evenly · YTD</th><th>{pyear}</th><th>Since {monthLabel(months[0])}</th></tr></thead>
            <tbody>
              {distRows.map((x) => (
                <tr key={x.n}>
                  <td style={{ textAlign: "left" }}>{x.n}</td>
                  <td><b>{n0(sumD(x.list, year))}</b></td>
                  <td>{n0(x.list.filter((y) => y.intoFund && inYear(y.date, year)).reduce((a, y) => a + y.amount, 0))}</td>
                  <td>{n0(x.list.filter((y) => y.shared && inYear(y.date, year)).reduce((a, y) => a + y.amount, 0))}</td>
                  <td>{n0(sumD(x.list, pyear))}</td>
                  <td>{n0(sumD(x.list))}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="note" style={{ marginTop: 10 }}>Each distribution line goes to the owner named in its memo (“J Smith”), else the payee. Distributions are always equal, so a line naming no owner is split evenly{sharedYtd ? ` (${m(sharedYtd)} this year)` : ""}. “Into the Fund” are distributions paid straight to the Income Fund. Journal entries that reverse or reclassify a distribution reduce the total.</p>
          {distYear.length ? (
            <>
              <div className="sub" style={{ marginTop: 14 }}>{year} payments</div>
              <table className="stack"><tbody>
                {distYear.map((x, k) => (
                  <tr key={k}><td style={{ textAlign: "left" }}>{day(x.date)}</td><td style={{ textAlign: "left" }}>{x.shared ? <span className="muted">no owner named · split evenly</span> : owners[x.owner]}</td><td style={{ textAlign: "left" }}>{x.intoFund ? <span className="chip wn">into the Fund</span> : null}</td><td>{n0(x.shared ? x.amount * owners.length : x.amount)}</td></tr>
                ))}
              </tbody></table>
            </>
          ) : null}
        </Card>
      </div>

      <h2 className="sect">Investment in the {getEntity(INVESTOR_ENTITY).short}</h2>
      {hasFund ? (
        <>
          <div className="grid k6">
            {owners.map((o, k) => (
              <Kpi key={o} l={`${first(o)} · capital in the Fund`} v={m(bal(k, fAsOf))} d={`${monthLabel(fMonths[fAsOf])} · ${balances[k].map((a) => a.path.split(":").at(-1)).join(", ") || "no capital account found"}`} spark={fAll.slice(-12).map((i) => bal(k, i))} />
            ))}
            {owners.map((o, k) => (
              <Kpi key={`${o}-y`} l={`${first(o)} · ${year} money in / out`} v={`${m(sumC(k, "In", year))} / ${m(-sumC(k, "Out", year))}`} d={sumC(k, "Journal entry", year) ? `plus ${m(sumC(k, "Journal entry", year))} by journal entry (e.g. reinvested pref)` : "No journal entries this year"} />
            ))}
          </div>
          <div className="grid g2e">
            <Card title="Capital balance by month" meta={`${fAll.length} months`} source={<><code>BalanceSheet</code> {getEntity(INVESTOR_ENTITY).short} capital accounts named for each owner</>}>
              <Fig label="Owner capital in the Fund by month" spec={{ kind: "combo", labels: fAll.map((i) => monthLabel(fMonths[i])), lines: owners.map((o, k) => ({ n: o, v: fAll.map((i) => bal(k, i)), c: oc(k) })) }} />
              <Legend items={owners.map((o, k) => [o, oc(k), true] as [string, string, boolean])} />
            </Card>
            <Card title="Money in and out" meta="newest first" source={<><code>GeneralLedger</code> on each owner&apos;s capital accounts</>}>
              <div style={{ maxHeight: 420, overflowY: "auto" }}>
                <table className="stack">
                  <thead><tr><th style={{ textAlign: "left" }}>Date</th><th style={{ textAlign: "left" }}>Owner</th><th style={{ textAlign: "left" }}>Account</th><th style={{ textAlign: "left" }}>Type</th><th>Amount</th></tr></thead>
                  <tbody>
                    {[...capital].reverse().map((x, k) => (
                      <tr key={k}>
                        <td style={{ textAlign: "left" }}>{day(x.date)}</td>
                        <td style={{ textAlign: "left" }}>{first(owners[x.owner])}</td>
                        <td style={{ textAlign: "left" }}>{x.account}</td>
                        <td style={{ textAlign: "left" }}>{x.kind === "In" ? <span className="chip ok">In{x.fromResources ? ` · from ${ent}` : ""}</span> : x.kind === "Out" ? <span className="chip off">Out</span> : <span className="chip wn">Journal entry</span>}</td>
                        <td>{n0(x.amount)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="note" style={{ marginTop: 10 }}>In = contributions, Out = withdrawals or redemptions. Journal entries are usually reinvested preferred return or transfers. “From {ent}” means {ent} paid it in, typically from that owner&apos;s distribution.</p>
            </Card>
          </div>
        </>
      ) : (
        <p className="muted empty">No capital accounts named for the owners in the {getEntity(INVESTOR_ENTITY).short}, or the Fund isn&apos;t synced yet.</p>
      )}
    </>
  );
}
