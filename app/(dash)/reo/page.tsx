import { Fig } from "@/components/Fig";
import { NoData } from "@/components/NoData";
import { Card, Kpi, Legend, n0, PageHeader, Seg } from "@/components/ui";
import { C, money as m } from "@/lib/charts";
import { ENTITIES, getEntity } from "@/lib/entities";
import { addressKey, histogram, reoProperties, type Property } from "@/lib/fin/cfo";
import { loadFin } from "@/lib/fin/load";
import { loadSalePrices, loadUncollected } from "@/lib/inputs";
import { monthLabel, total } from "@/lib/fin/model";
import { axis } from "@/lib/fin/view";

export const dynamic = "force-dynamic";
const CRUMB = "Finance · REO";

const HELD_EDGES = [4, 7, 13];
const HELD_LABELS = ["0–3 months", "4–6 months", "7–12 months", "Over 12 months"];
const sumFrom = (v: number[], from: number, to: number) => v.slice(from, to + 1).reduce((a, b) => a + b, 0);

const IMPROVEMENTS = /capital improvement/i;

export default async function Reo({ searchParams }: { searchParams: Promise<{ co?: string }> }) {
  const sp = await searchParams;
  // REO is tracked across every company (Resources and the Fund both hold property,
  // and a property's loan history may sit in a third), whatever the top-bar entity.
  const f = await loadFin("all");
  if (!f) return <NoData crumb={CRUMB} title="REO" />;
  const { asOf, months } = f;
  const { all, labels, last12 } = axis(f);
  const { props, unassigned } = reoProperties(f.series, asOf);
  const held = props.filter((p) => p.status === "Held");
  const sold = props.filter((p) => p.status === "Sold");
  const moved = props.filter((p) => p.status === "Transferred");
  if (!props.length) {
    return <PageHeader crumb={CRUMB} title="No REO in this company" caption="Properties show here from Real Estate Owned accounts or building/land fixed assets in any connected company." />;
  }
  const end = (p: Property) => (p.sold === null ? asOf : p.sold - 1);
  const basisNow = (p: Property) => p.basis[end(p)];
  const carry = (p: Property) => sumFrom(p.costs, p.acquired, end(p));
  const ttmCost = (p: Property) => total(last12, p.costs);
  const totalBasis = held.reduce((a, p) => a + basisNow(p), 0);
  const ttmCosts = props.reduce((a, p) => a + ttmCost(p), 0) + total(last12, unassigned);
  const run = [asOf - 2, asOf - 1, asOf].filter((i) => i >= 0);
  const monthlyCarry = (props.reduce((a, p) => a + total(run, p.costs), 0) + total(run, unassigned)) / run.length;
  const avgHeld = held.length ? held.reduce((a, p) => a + p.monthsHeld, 0) / held.length : 0;
  const oldest = held[0];
  const buckets = histogram(held, (p) => p.monthsHeld, HELD_EDGES);
  const ents = ENTITIES.filter((e) => props.some((p) => p.entity === e.key));
  const byEntity = ents.map((e, k) => ({ n: e.short, v: all.map((i) => props.filter((p) => p.entity === e.key).reduce((a, p) => a + p.basis[i], 0)), c: C[k] }));
  const multi = ents.length > 1;
  const plus = (p: Property) => (p.sincePlus ? "+" : "");
  const since = (p: Property) => (p.sincePlus ? `before ${monthLabel(months[0])}` : monthLabel(months[p.acquired]));
  const fromLoan = (p: Property) => p.fromLoan ? `${p.fromLoan.lenders.map((e) => getEntity(e).short.replace(/ (LLC|LP)$/, "")).join(" → ")} loan, ${p.fromLoan.sincePlus ? `before ${monthLabel(months[0])}` : monthLabel(months[p.fromLoan.first])} – ${monthLabel(months[p.fromLoan.last])}` : null;
  const perCo = ents.map((e) => `${held.filter((p) => p.entity === e.key).length} at ${e.short}`).join(", ");
  // The active-properties card, for one company at a time (?co=). Anticipated sale prices are
  // entered per property for now (manual_input); a Lendr field will replace them.
  const co: "resources" | "fund" = sp.co === "resources" ? "resources" : "fund";
  const coName = co === "resources" ? "Crown Capital" : "Income Fund";
  const salePrices = new Map<string, { price: number | null; note?: string }>();
  for (const x of await loadSalePrices(co)) { const k = addressKey(x.address); if (k) salePrices.set(k.join(" "), x); }
  const saleEntry = (p: Property) => { const k = addressKey(p.name); return k ? salePrices.get(k.join(" ")) ?? null : null; };
  const salePrice = (p: Property) => saleEntry(p)?.price ?? null;
  const unpaid = new Map<string, { amount: number; payoff: string | null }>();
  for (const x of await loadUncollected(co)) { const k = addressKey(x.address); if (k) unpaid.set(k.join(" "), x); }
  const uncollected = (p: Property) => { const k = addressKey(p.name); return k ? unpaid.get(k.join(" ")) ?? null : null; };
  const coHeld = held.filter((p) => p.entity === co).sort((a, b) => a.name.localeCompare(b.name));
  const coPriced = coHeld.filter((p) => salePrice(p) !== null);
  const anyUnpaid = coHeld.some((p) => uncollected(p));
  const improvements = (p: Property) => p.accounts.filter((a) => IMPROVEMENTS.test(a.path)).reduce((s, a) => s + a.v[end(p)], 0);
  const holdAll = (p: Property) => sumFrom(p.costs, 0, end(p)); // incl. costs paid before it came on the books
  const putIn = (p: Property) => improvements(p) + holdAll(p);
  // Book value on this card is the purchase amount only; improvements count as money put in.
  const bookValue = (p: Property) => basisNow(p) - improvements(p);
  // Always for Crown Capital; for the Fund only once it has improvements or holding costs to show.
  // P/L on total dollars allocated: sale price less (book value + money put in).
  const allocated = (p: Property) => bookValue(p) + putIn(p);
  const pl = (p: Property) => salePrice(p)! - allocated(p);
  const showPutIn = co === "resources" || coHeld.some((p) => putIn(p));
  const sumOf = (xs: Property[], v: (p: Property) => number) => xs.reduce((a, p) => a + v(p), 0);
  const dash = <span className="muted">—</span>;
  const top = [...held].sort((a, b) => ttmCost(b) - ttmCost(a)).filter((p) => ttmCost(p) > 0).slice(0, 8);

  return (
    <>
      <PageHeader crumb={CRUMB} title={`${held.length} REO properties held, ${m(totalBasis)} on the books`}
        caption={`${multi ? `${perCo}; each is owned by the company whose books carry it, and a property only shows as moved when it leaves one company's books for another's. ` : ""}Held an average of ${avgHeld.toFixed(1)} months${oldest ? `; the longest is ${oldest.name} at ${oldest.monthsHeld}${plus(oldest)} months` : ""}. Holding costs are matched to a property when the expense account names its address.${sold.length ? ` ${sold.length} sold or written off in the window.` : ""}${moved.length ? ` ${moved.length} moved between companies.` : ""}`} />
      <div className="grid k6">
        <Kpi l="Properties held" v={String(held.length)} d={multi ? ents.map((e) => `${e.short} ${held.filter((p) => p.entity === e.key).length}`).join(" · ") : `${sold.length} sold in the window`} spark={last12.map((i) => props.filter((p) => Math.abs(p.basis[i]) >= 0.5).length)} />
        <Kpi l="Book value (cost basis)" v={m(totalBasis)} d={`Average ${m(held.length ? totalBasis / held.length : 0)} per property`} spark={last12.map((i) => props.reduce((a, p) => a + p.basis[i], 0))} />
        <Kpi l="Average time held" v={`${avgHeld.toFixed(1)} mo`} d={oldest ? `Longest: ${oldest.monthsHeld}${plus(oldest)} mo` : ""} />
        <Kpi l="Holding costs · TTM" v={m(ttmCosts)} d={total(last12, unassigned) ? `incl. ${m(total(last12, unassigned))} not tied to a property` : "Expenses named for a property"} />
        <Kpi l="Monthly carry" v={m(monthlyCarry)} d="3-month average holding cost" />
        <Kpi l="Carry as % of basis" v={totalBasis ? `${((monthlyCarry * 12) / totalBasis * 100).toFixed(1)}%` : "—"} d="Annualized holding cost ÷ book value" />
      </div>

      <div className="grid g2e">
        <Card title="REO on the books" meta="cost basis, month end" source={<><code>BalanceSheet</code> Real Estate Owned and building/land accounts</>}>
          <Fig label="REO cost basis by company" spec={{ kind: "combo", labels, stack: true, bars: byEntity }} />
          <Legend items={byEntity.map((b) => [b.n, b.c] as [string, string])} />
        </Card>
        <Card title="Holding costs" meta="monthly" source={<><code>ProfitAndLoss</code> expense accounts named for a property{unassigned.some((x) => x) ? " + unassigned REO costs" : ""}</>}>
          <Fig label="REO holding costs by month" spec={{ kind: "combo", labels, stack: true, bars: [
            ...ents.map((e, k) => ({ n: e.short, v: all.map((i) => props.filter((p) => p.entity === e.key).reduce((a, p) => a + p.costs[i], 0)), c: C[k] })),
            ...(unassigned.some((x) => x) ? [{ n: "Not tied to a property", v: all.map((i) => unassigned[i]), c: "var(--line)" }] : []),
          ] }} />
          <Legend items={[...ents.map((e, k) => [e.short, C[k]] as [string, string]), ...(unassigned.some((x) => x) ? [["Not tied to a property", "var(--line)"] as [string, string]] : [])]} />
        </Card>
      </div>

      <div id="reo-active" />
      <Card title={`${coName} properties`} meta={<Seg label="Company" items={([["resources", "Crown Capital"], ["fund", "Income Fund"]] as const).map(([k, t]) => ({ href: `/reo?co=${k}#reo-active`, text: t, on: k === co }))} />}
        source={<><code>BalanceSheet</code> {coName} REO accounts{co === "resources" ? <> + <code>ProfitAndLoss</code> REO Holding Costs by address</> : null} · uncollected fees and sale price from Lendr, entered per property for now</>}>
        {coHeld.length ? (
          <>
            <table className="stack">
              <thead><tr><th>Property address</th><th style={{ textAlign: "left" }}>On books since</th><th>Book value</th>{showPutIn ? <th>Money put in</th> : null}<th>Uncollected at foreclosure</th><th>Anticipated sale price</th><th>Over book value</th><th>P/L on dollars allocated</th></tr></thead>
              <tbody>
                {coHeld.map((p) => (
                  <tr key={`${co}-${p.name}`}>
                    <td>{p.name}</td>
                    <td style={{ textAlign: "left" }}>{since(p)}</td>
                    <td>{n0(bookValue(p))}</td>
                    {showPutIn ? <td title={`Capital improvements ${n0(improvements(p))} + holding costs ${n0(holdAll(p))}`}>{putIn(p) ? n0(putIn(p)) : dash}</td> : null}
                    <td title={uncollected(p)?.payoff ? `Lendr payoff date ${uncollected(p)!.payoff}` : undefined}>{uncollected(p) ? n0(uncollected(p)!.amount) : dash}</td>
                    <td>{saleEntry(p)?.note ? <span className="muted">{saleEntry(p)!.note}{salePrice(p) === null ? "" : " · "}</span> : null}{salePrice(p) === null ? (saleEntry(p)?.note ? null : dash) : n0(salePrice(p)!)}</td>
                    <td>{salePrice(p) === null ? dash : n0(salePrice(p)! - bookValue(p))}</td>
                    <td title={`Sale price less ${n0(allocated(p))} allocated (book value + money put in)`} style={{ color: salePrice(p) !== null && pl(p) < 0 ? "var(--red)" : undefined }}>{salePrice(p) === null ? dash : n0(pl(p))}</td>
                  </tr>
                ))}
                <tr className="t"><td>Total</td><td /><td>{n0(sumOf(coHeld, bookValue))}</td>{showPutIn ? <td>{n0(sumOf(coHeld, putIn))}</td> : null}<td>{anyUnpaid ? n0(sumOf(coHeld, (p) => uncollected(p)?.amount ?? 0)) : dash}</td><td>{coPriced.length ? n0(sumOf(coPriced, (p) => salePrice(p)!)) : dash}</td><td>{coPriced.length ? n0(sumOf(coPriced, (p) => salePrice(p)! - bookValue(p))) : dash}</td><td>{coPriced.length ? n0(sumOf(coPriced, pl)) : dash}</td></tr>
              </tbody>
            </table>
            <p className="note" style={{ marginTop: 10 }}>Active properties only: those {coName}&apos;s books still carry at {monthLabel(months[asOf])}. Book value is the amount the property came on the books at (its REO account, before capital improvements).{showPutIn ? ` Money put in is REO Capital Improvements (balance-sheet sub-accounts) plus every REO Holding Cost matched by address since ${monthLabel(months[0])}, including any paid before the property came on the books; hover a figure for the split.` : ""} Uncollected at foreclosure is what the borrower still owed in Lendr on the payoff date beyond principal: unpaid payments and charges (interest, extension, late, NSF and legal fees); hover for the payoff date.{" "}The anticipated sale price is entered per property for now and will move to a Lendr field{coPriced.length < coHeld.length ? "; “—” means no price yet" : ""}. Over book value is the sale price less book value, before improvements, holding costs and selling costs. P/L on dollars allocated is the sale price less everything put into the property: book value plus money put in (before selling costs; uncollected fees are not counted as dollars allocated); totals cover priced properties only.</p>
          </>
        ) : <p className="muted empty">{coName}&apos;s books carry no REO right now.</p>}
      </Card>

      <div className="grid g2">
        <Card title="Properties" meta={`${held.length} held${moved.length ? ` · ${moved.length} moved` : ""}${sold.length ? ` · ${sold.length} sold` : ""}`} source={<><code>BalanceSheet</code> REO accounts + <code>ProfitAndLoss</code> costs matched by address</>}>
          <table className="stack">
            <thead><tr><th>Property</th>{multi ? <th style={{ textAlign: "left" }}>Company</th> : null}<th style={{ textAlign: "left" }}>Status</th><th style={{ textAlign: "left" }}>On books since</th><th style={{ textAlign: "left" }}>Came from</th><th>Months held</th><th>Cost basis</th><th>Holding costs</th><th>All-in cost</th></tr></thead>
            <tbody>
              {props.map((p) => (
                <tr key={`${p.entity}-${p.name}`}>
                  <td>{p.name}</td>
                  {multi ? <td style={{ textAlign: "left" }}>{getEntity(p.entity).short}</td> : null}
                  <td style={{ textAlign: "left" }}>{p.status === "Held" ? <span className="chip ok">Held</span> : p.status === "Transferred" ? <span className="chip wn">Moved to {getEntity(p.transferredTo!).short} {p.sold !== null ? monthLabel(months[p.sold]) : ""}</span> : <span className="chip off">Sold {p.sold !== null ? monthLabel(months[p.sold]) : ""}</span>}</td>
                  <td style={{ textAlign: "left" }}>{since(p)}</td>
                  <td style={{ textAlign: "left" }}>{fromLoan(p) ?? <span className="muted">—</span>}</td>
                  <td style={{ color: p.status === "Held" && p.monthsHeld >= 12 ? "var(--red)" : undefined }}>{p.monthsHeld}{plus(p)}</td>
                  <td>{n0(basisNow(p))}</td>
                  <td>{carry(p) ? n0(carry(p)) : <span className="muted">none matched</span>}</td>
                  <td>{n0(basisNow(p) + carry(p))}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="note" style={{ marginTop: 10 }}>Months held count from when the property&apos;s account first carried a balance in the synced window ({monthLabel(months[0])} on; “+” means it was already held then). Holding costs since then. “Came from” is the note or loan on the same address that ended as the property came on the books.</p>
        </Card>
        <div>
          <Card title="Time held" meta="properties held now" source="BalanceSheet REO accounts, monthly">
            <Fig size="s" label="REO by time held" spec={{ kind: "combo", labels: HELD_LABELS, f: "n0", bars: [{ n: "Properties", v: buckets, c: C[1] }] }} />
          </Card>
          <div style={{ height: 18 }} />
          <Card title="Costliest to hold" meta="last 12 months" source="ProfitAndLoss costs matched by address">
            {top.length ? (
              <table className="stack"><tbody>
                {top.map((p) => <tr key={`${p.entity}-${p.name}`}><td>{p.name}</td><td className="bar-cell" style={{ textAlign: "left" }}><i style={{ width: `${(ttmCost(p) / ttmCost(top[0])) * 100}%` }} /><span>{m(ttmCost(p))}</span></td></tr>)}
              </tbody></table>
            ) : <p className="muted empty">No holding costs matched to a property yet. Name REO expense accounts with the property address (as Resources does: “REO Holding Costs: REO - 123 Main St”) and they appear here.</p>}
          </Card>
        </div>
      </div>
    </>
  );
}
