import { NoData } from "@/components/NoData";
import { Card, Kpi, n0, PageHeader } from "@/components/ui";
import { money as m, pct as pc } from "@/lib/charts";
import { getEntity } from "@/lib/entities";
import { currentScope, loadFin, type AgingRow, type OpenItemRow } from "@/lib/fin/load";

export const dynamic = "force-dynamic";
const CRUMB = "Finance · Receivables & payables";
const BUCKETS = ["current", "1-30", "31-60", "61-90", "91+"] as const;
const BLABEL: Record<string, string> = { current: "Current", "1-30": "1–30 days", "31-60": "31–60 days", "61-90": "61–90 days", "91+": "90+ days" };

const days = (from: string, to: string) => Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86400_000);
const addDays = (iso: string, d: number) => new Date(Date.parse(`${iso}T12:00:00Z`) + d * 86400_000).toISOString().slice(0, 10);
const shortDate = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

function Aging({ rows, warnFrom }: { rows: AgingRow[]; warnFrom: number }) {
  const by = BUCKETS.map((b) => rows.filter((r) => r.bucket === b).reduce((a, r) => a + r.amount, 0));
  const tot = by.reduce((a, b) => a + b, 0);
  if (!tot) return <p className="muted empty">Nothing open.</p>;
  return (
    <div className="rows">
      {BUCKETS.map((b, k) => (
        <div key={b} className="hr">
          <div>{BLABEL[b]}</div>
          <div className="bar"><span style={{ width: `${(Math.max(0, by[k]) / tot) * 100}%`, background: k >= warnFrom ? "var(--red)" : k > 0 ? "var(--gold)" : "var(--c1)" }} /></div>
          <div className="a">{n0(by[k])}</div>
        </div>
      ))}
    </div>
  );
}

export default async function Arap() {
  const f = await loadFin(await currentScope());
  if (!f) return <NoData crumb={CRUMB} title="Receivables & payables" />;
  const multi = f.entities.length > 1;
  const aging = f.entities.flatMap((e) => e.aging);
  const ar = aging.filter((a) => a.kind === "AR"), ap = aging.filter((a) => a.kind === "AP");
  const sum = (xs: AgingRow[], b?: readonly string[]) => xs.filter((x) => !b || b.includes(x.bucket)).reduce((a, x) => a + x.amount, 0);
  const art = sum(ar), apt = sum(ap), ar60 = sum(ar, ["61-90", "91+"]), ap30 = sum(ap, ["31-60", "61-90", "91+"]);
  const ar60parties = new Set(ar.filter((a) => a.bucket === "61-90" || a.bucket === "91+").map((a) => `${a.entity}|${a.partyName}`)).size;

  const items = f.entities.flatMap((e) => e.openItems);
  const invoices = items.filter((o) => o.kind === "Invoice").sort((a, b) => (a.dueDate ?? "9999") < (b.dueDate ?? "9999") ? -1 : 1).slice(0, 10);
  const horizon = addDays(f.today, 14);
  const bills = items.filter((o) => o.kind === "Bill" && o.dueDate && o.dueDate <= horizon).sort((a, b) => (a.dueDate! < b.dueDate! ? -1 : 1));
  const billsTot = bills.reduce((a, b) => a + b.balance, 0);
  const overdueBills = bills.filter((b) => b.dueDate! < f.today).length;
  const und = f.entities.flatMap((e) => e.accounts).filter((a) => /undeposited/i.test(a.name)).reduce((a, x) => a + (x.currentBalance ?? 0), 0);
  const ent = (o: OpenItemRow) => (multi ? <td>{getEntity(o.entity).short}</td> : null);

  return (
    <>
      <PageHeader crumb={CRUMB}
        title={ar60 >= 1 ? `${m(ar60)} of receivables are past 60 days, across ${ar60parties} customer${ar60parties === 1 ? "" : "s"}` : `${m(art)} of open receivables, none past 60 days`}
        caption="Invoiced borrower charges (extension, default interest, payoff shortfalls) and vendor bills. Scheduled loan interest is collected through Lendr and doesn't appear here." />
      <div className="grid k6">
        <Kpi l="Open receivables" v={m(art)} d={art ? `${pc(ar60 / art, 0)} over 60 days` : "Nothing open"} />
        <Kpi l="Open payables" v={m(apt)} d={ap30 >= 1 ? `${m(ap30)} past 30 days` : "No bills past 30 days"} />
        <Kpi l="Bills due in 14 days" v={m(billsTot)} d={`${bills.length} bill${bills.length === 1 ? "" : "s"} · ${shortDate(f.today)} – ${shortDate(horizon)}${overdueBills ? ` · ${overdueBills} overdue` : ""}`} />
        <Kpi l="Undeposited funds" v={m(und)} d="Received, not yet deposited" />
      </div>
      <div className="grid g2e">
        <Card title="Receivables aging" meta={`as of ${shortDate(f.today)}`} source={<><code>AgedReceivables</code> report</>}><Aging rows={ar} warnFrom={3} /></Card>
        <Card title="Payables aging" meta={`as of ${shortDate(f.today)}`} source={<><code>AgedPayables</code> report</>}><Aging rows={ap} warnFrom={2} /></Card>
      </div>
      <div className="grid g2e">
        <Card title="Oldest open invoices" meta={`${invoices.length} shown`} source={<><code>select * from Invoice where Balance &gt; &apos;0&apos;</code></>}>
          {invoices.length ? (
            <table className="stack">
              <thead><tr><th>Customer</th>{multi ? <th style={{ textAlign: "left" }}>Company</th> : null}<th>Invoice</th><th>Due</th><th>Amount</th><th>Days past due</th></tr></thead>
              <tbody>
                {invoices.map((o) => {
                  const d = o.dueDate ? days(o.dueDate, f.today) : null;
                  return (
                    <tr key={`${o.entity}-${o.txnId}`}>
                      <td>{o.party ?? "—"}</td>{ent(o)}<td>{o.docNumber ?? o.txnId}</td><td>{o.dueDate ? shortDate(o.dueDate) : "—"}</td><td>{n0(o.balance)}</td>
                      <td>{d === null ? "—" : <span className={`chip ${d > 60 ? "bd" : d > 30 ? "wn" : "ok"}`}>{d > 0 ? d : "not due"}</span>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          ) : <p className="muted empty">No open invoices.</p>}
        </Card>
        <Card title="Bills due next 14 days" meta="includes overdue" source={<><code>select * from Bill where Balance &gt; &apos;0&apos;</code></>}>
          {bills.length ? (
            <table className="stack">
              <thead><tr><th>Vendor</th>{multi ? <th style={{ textAlign: "left" }}>Company</th> : null}<th>Bill</th><th>Due</th><th>Amount</th></tr></thead>
              <tbody>
                {bills.map((o) => (
                  <tr key={`${o.entity}-${o.txnId}`}>
                    <td>{o.party ?? "—"}</td>{ent(o)}<td>{o.docNumber ?? "—"}</td>
                    <td>{o.dueDate! < f.today ? <span className="chip bd">{shortDate(o.dueDate!)}</span> : shortDate(o.dueDate!)}</td><td>{n0(o.balance)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : <p className="muted empty">No bills due in the next 14 days.</p>}
        </Card>
      </div>
    </>
  );
}
