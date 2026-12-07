import Link from "next/link";
import { desc, inArray } from "drizzle-orm";
import { NoData } from "@/components/NoData";
import { Card, PageHeader } from "@/components/ui";
import { money as m } from "@/lib/charts";
import { getDb } from "@/lib/db";
import { syncRun } from "@/lib/db/schema";
import { getEntity, isEntityKey } from "@/lib/entities";
import { currentScope, loadFin, type EntityData } from "@/lib/fin/load";
import { derive, monthEndLabel, monthName } from "@/lib/fin/model";
import { longDate } from "@/lib/fin/view";

export const dynamic = "force-dynamic";
const CRUMB = "Finance · Books health";

type Status = "ok" | "wn" | "bd" | "off";
type Check = { name: string; result: string; status: Status; detail: string; href?: string };
const LABEL: Record<Status, string> = { ok: "Pass", wn: "Review", bd: "Fail", off: "Manual" };
const when = (d: Date) => d.toLocaleString("en-US", { timeZone: "America/Chicago", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

const ASSET_TYPES = new Set(["Bank", "Accounts Receivable", "Other Current Asset", "Fixed Asset", "Other Asset"]);

function checks(e: EntityData, closeTarget: string, closeLabel: string): Check[] {
  const s = derive(e.ledger), last = s.n - 1;
  const named = (re: RegExp) => e.accounts.filter((a) => a.active && re.test(a.name));
  const bsBal = (re: RegExp) => named(re).reduce((a, x) => a + Math.abs(x.currentBalance ?? 0), 0);
  const plBal = (re: RegExp) => named(re).reduce((a, x) => a + Math.abs(e.plYtd.get(x.accountId) ?? 0), 0);
  const uncatBs = bsBal(/uncategori[sz]ed asset/i), uncatPl = plBal(/uncategori[sz]ed (income|expense)/i);
  const ama = plBal(/ask my accountant/i) + bsBal(/ask my accountant/i);
  const und = bsBal(/undeposited/i);
  const susp = bsBal(/suspense|clearing/i);
  const neg = e.accounts.filter((a) => a.active && ASSET_TYPES.has(a.accountType ?? "") && (a.currentBalance ?? 0) < -0.5);
  const tie = s.totalAssets[last] - s.totalLiab[last] - s.equity[last];
  const ent = `?entity=${e.entity}`;
  return [
    { name: "Closing date set in QuickBooks", result: e.bookCloseDate ? longDate(e.bookCloseDate) : "Not set", status: e.bookCloseDate && e.bookCloseDate >= closeTarget ? "ok" : "wn", detail: `Locks edits to closed periods; should be ${closeLabel} or later` },
    { name: "Balance sheet balances", result: Math.abs(tie) < 0.5 ? "Assets = liabilities + equity" : `Off by ${m(tie)}`, status: Math.abs(tie) < 0.5 ? "ok" : "bd", detail: "Mapped balance sheet, latest month" },
    { name: "Net income ties to QuickBooks", result: e.mappedNiOk ? "Every month" : "Mismatch", status: e.mappedNiOk ? "ok" : "bd", detail: "Mapped P&L vs QuickBooks net income, 24 months", href: `/settings/accounts${ent}` },
    { name: "Accounts mapped", result: e.unmappedWithActivity ? `${e.unmappedWithActivity} unmapped with activity` : "All with activity", status: e.unmappedWithActivity ? "wn" : "ok", detail: "Unmapped accounts fall back to their QuickBooks section", href: `/settings/accounts${ent}&show=activity` },
    { name: "Uncategorized income / expense", result: uncatPl + uncatBs ? m(uncatPl + uncatBs) : "$0", status: uncatPl + uncatBs >= 1 ? "wn" : "ok", detail: "QuickBooks default holding accounts, this year" },
    { name: "Ask My Accountant", result: ama ? m(ama) : "$0", status: ama >= 1 ? "wn" : "ok", detail: "Needs categorization" },
    { name: "Undeposited funds", result: und ? m(und) : "$0", status: und >= 1 ? "wn" : "ok", detail: "Payments received but not yet deposited" },
    { name: "Suspense / clearing accounts", result: susp ? m(susp) : "$0", status: susp >= 1 ? "wn" : "ok", detail: "Should be at zero at month end" },
    { name: "Negative asset balances", result: neg.length ? `${neg.length} account${neg.length === 1 ? "" : "s"}` : "None", status: neg.length ? "wn" : "ok", detail: neg.length ? neg.slice(0, 3).map((a) => a.name).join(", ") : "No bank or asset account below zero" },
    { name: "Bank & card reconciliations", result: "Check in QuickBooks", status: "off", detail: "Reconciliation dates aren't available from the QuickBooks API" },
    { name: "Loan and investor tie-outs to Lendr", result: "Phase 4", status: "off", detail: "QuickBooks notes vs Lendr principal balances" },
  ];
}

export default async function Health() {
  const f = await loadFin(await currentScope());
  if (!f) return <NoData crumb={CRUMB} title="Books health" />;
  const closeIso = f.months[f.asOf];
  const closeTarget = new Date(Date.UTC(Number(closeIso.slice(0, 4)), Number(closeIso.slice(5, 7)), 0)).toISOString().slice(0, 10);
  const per = f.entities.map((e) => ({ e, list: checks(e, closeTarget, monthEndLabel(closeIso)) }));
  const flat = per.flatMap((p) => p.list).filter((c) => c.status !== "off");
  const ok = flat.filter((c) => c.status === "ok").length;
  const bad = flat.filter((c) => c.status === "bd").length;

  const runs = await getDb().select().from(syncRun).where(inArray(syncRun.trigger, ["cron", "manual"])).orderBy(desc(syncRun.id)).limit(12);
  const inScope = new Set(f.entities.map((e) => e.entity as string).concat(f.missing));
  const shown = runs.filter((r) => !r.entityKey || inScope.has(r.entityKey));

  return (
    <>
      <PageHeader crumb={CRUMB}
        title={`${ok} of ${flat.length} close checks pass` + (bad ? `; ${bad} fail` : ok === flat.length ? "" : `; ${monthName(closeIso)} needs review`)}
        caption="The controller's view: is the data underneath this dashboard trustworthy? A figure is only final once these checks clear." />
      <div className="grid g2">
        <Card title="Month-end close checklist" meta={`${monthName(closeIso)} ${closeIso.slice(0, 4)}`} source={<><code>Preferences</code>, <code>Account</code> balances, synced reports</>}>
          {per.map(({ e, list }) => (
            <div key={e.entity} style={{ marginBottom: 12 }}>
              {per.length > 1 ? <div className="crumb" style={{ margin: "6px 0" }}>{getEntity(e.entity).short}</div> : null}
              <table className="stack">
                <thead><tr><th>Check</th><th style={{ textAlign: "left" }}>Result</th><th style={{ textAlign: "left" }}>Status</th><th style={{ textAlign: "left" }}>Detail</th></tr></thead>
                <tbody>
                  {list.map((c) => (
                    <tr key={c.name}>
                      <td>{c.href ? <Link href={c.href}>{c.name}</Link> : c.name}</td>
                      <td style={{ textAlign: "left" }}>{c.result}</td>
                      <td style={{ textAlign: "left" }}><span className={`chip ${c.status}`}>{LABEL[c.status]}</span></td>
                      <td className="w" style={{ textAlign: "left", color: "var(--muted)" }}>{c.detail}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
        </Card>
        <Card title="Sync status" meta="QuickBooks API · read-only" source={<code>sync_run</code>} sourceLabel="Audit log">
          <div className="rows">
            {f.entities.map((e) => (
              <div key={e.entity} className="hr">
                <div>{getEntity(e.entity).short}<span className="s">Using sync #{e.runId}</span></div><div />
                <div className="a"><span className={`chip ${Date.now() - e.syncedAt.getTime() > 26 * 3600_000 ? "wn" : "ok"}`}>{when(e.syncedAt)}</span></div>
              </div>
            ))}
            {f.missing.map((k) => (
              <div key={k} className="hr"><div>{getEntity(k).short}<span className="s">No successful sync</span></div><div /><div className="a"><span className="chip bd">missing</span></div></div>
            ))}
          </div>
          <table className="log" style={{ marginTop: 18 }}>
            <thead><tr><th>Run</th><th>Finished</th><th>Entity</th><th>Status</th><th className="n">Calls</th></tr></thead>
            <tbody>
              {shown.map((r) => (
                <tr key={r.id}>
                  <td>#{r.id}</td><td>{when(r.finishedAt ?? r.startedAt)}</td>
                  <td>{r.entityKey && isEntityKey(r.entityKey) ? getEntity(r.entityKey).short : "All"}</td>
                  <td><span className={`chip ${r.status === "ok" ? "ok" : r.status === "failed" ? "bd" : "off"}`}>{r.status}</span></td>
                  <td className="n">{r.calls}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="note" style={{ marginTop: 14 }}>Syncs daily at 4–5 AM CT. The refresh token renews on each run; a connection lapses if no sync succeeds for 100 days. <Link href="/settings/quickbooks">Settings → QuickBooks</Link></p>
        </Card>
      </div>
    </>
  );
}
