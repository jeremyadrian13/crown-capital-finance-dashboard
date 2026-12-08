import Link from "next/link";
import { Card, PageHeader } from "@/components/ui";
import { SettingsNav } from "@/components/SettingsNav";
import { DASHBOARD_GROUPS, groupByKey } from "@/lib/accounts";
import { isDbConfigured } from "@/lib/db";
import { defaultEntity, ENTITIES, getEntity, isEntityKey, type EntityKey } from "@/lib/entities";
import { loadMapping, type MappingRow } from "@/lib/mapping";
import { currentUser } from "@/lib/session";
import { applySuggestionsAction, saveMappingAction } from "./actions";

export const dynamic = "force-dynamic";

const SHOW = [
  { key: "all", label: "All accounts" },
  { key: "unmapped", label: "Unmapped" },
  { key: "activity", label: "Unmapped with activity" },
] as const;

const money = (n: number) => {
  const s = Math.abs(n).toLocaleString("en-US", { maximumFractionDigits: 0 });
  return n < 0 ? `(${s})` : s;
};
const month = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" });

export default async function AccountMapping({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const user = (await currentUser())!;
  const entity: EntityKey = isEntityKey(sp.entity) ? sp.entity : defaultEntity().key;
  const show = SHOW.some((s) => s.key === sp.show) ? (sp.show as (typeof SHOW)[number]["key"]) : "all";
  const ent = getEntity(entity);

  if (!isDbConfigured()) {
    return (
      <>
        <PageHeader crumb="Settings · Account mapping" title="Account mapping" />
        <div className="alert bd">DATABASE_URL isn&apos;t set.</div>
      </>
    );
  }

  const d = await loadMapping(entity);
  const rows = d.rows.filter((r) =>
    show === "all" ? true : show === "unmapped" ? !r.effective : !r.effective && r.hasActivity,
  );
  const href = (p: Record<string, string>) => `/settings/accounts?${new URLSearchParams({ entity, show, ...p })}`;
  const ni = d.netIncome;
  const badMonths = ni ? ni.months.filter((m) => Math.abs(m.diff) >= 0.005) : [];

  return (
    <>
      <PageHeader
        crumb="Settings · Account mapping"
        title={d.realmId ? `${d.counts.mapped} of ${d.counts.accounts} ${ent.short} accounts mapped to dashboard lines` : `${ent.short} isn't connected yet`}
        caption="Every QuickBooks account is assigned to a dashboard line by its account ID, so renaming an account in QuickBooks doesn't break anything. Sub-accounts (one per loan, for example) inherit their parent's line unless you set one."
      />
      <SettingsNav active="/settings/accounts" />

      {sp.notice && <div className="alert ok">{ent.short}: {sp.notice}</div>}
      {sp.error && <div className="alert bd">{ent.short}: {sp.error}</div>}

      <div className="toolbar">
        <div className="seg" role="group" aria-label="Entity">
          {ENTITIES.map((e) => (
            <Link key={e.key} href={`/settings/accounts?${new URLSearchParams({ entity: e.key, show })}`} className={e.key === entity ? "on" : undefined}>{e.short}</Link>
          ))}
        </div>
      </div>

      {!d.realmId ? (
        <Card title="Not connected">
          <p className="note" style={{ margin: 0 }}>Connect {ent.name} on the QuickBooks connections page, then run a sync to load its chart of accounts.</p>
          <div className="btns"><Link className="btn primary" href="/settings/quickbooks">QuickBooks connections</Link></div>
        </Card>
      ) : (
        <>
          <div className="grid k6">
            <div className="card stat">
              <div className="ct"><h2>Accounts mapped</h2></div>
              <div className="big">{d.counts.mapped} <span className="muted" style={{ fontSize: 18 }}>of {d.counts.accounts}</span></div>
              <div className="s">Set here or inherited from a parent{d.counts.auto ? ` · ${d.counts.auto} more mapped automatically from QuickBooks types` : ""}</div>
            </div>
            <div className="card stat">
              <div className="ct"><h2>Unmapped with activity</h2>{d.counts.unmappedWithActivity ? <span className="chip wn">Books Health warning</span> : <span className="chip ok">None</span>}</div>
              <div className="big">{d.counts.unmappedWithActivity}</div>
              <div className="s">{d.runId ? "Posted to in the last 24 months, or carrying a balance" : "Run a sync to measure activity"}</div>
            </div>
            <div className="card stat">
              <div className="ct"><h2>Intercompany</h2></div>
              <div className="big">{d.counts.intercompany}</div>
              <div className="s">Eliminated in the consolidated view</div>
            </div>
            <div className="card stat">
              <div className="ct"><h2>Net income check</h2>{!ni ? <span className="chip off">Not synced</span> : ni.ok ? <span className="chip ok">Ties</span> : <span className="chip bd">Off</span>}</div>
              <div className="big">{!ni ? "—" : ni.ok ? `${ni.months.length} / ${ni.months.length}` : `${badMonths.length} off`}</div>
              <div className="s">{!ni ? "No successful sync yet" : `Months where mapped net income equals QuickBooks (sync #${d.runId})`}</div>
            </div>
          </div>

          {ni && !ni.ok && (
            <Card title="Net income doesn't tie" meta={`${badMonths.length} month${badMonths.length === 1 ? "" : "s"}`} source={<><code>reports/ProfitAndLoss</code> NetIncome vs mapped accounts</>}>
              <p className="note" style={{ marginTop: 0 }}>
                Mapped net income must equal QuickBooks for every month, or the sync fails. Usually a P&amp;L account has a flipped sign or the wrong line.
              </p>
              <table><thead><tr><th>Month</th><th>QuickBooks</th><th>Mapped</th><th>Difference</th></tr></thead><tbody>
                {badMonths.slice(0, 12).map((m) => (
                  <tr key={m.periodStart}><td>{month(m.periodStart)}</td><td>{money(m.qbo)}</td><td>{money(m.mapped)}</td><td style={{ color: "var(--red)" }}>{money(m.diff)}</td></tr>
                ))}
              </tbody></table>
            </Card>
          )}

          <div className="card">
            <div className="toolbar">
              <div className="seg" role="group" aria-label="Filter">
                {SHOW.map((s) => <Link key={s.key} href={href({ show: s.key })} className={s.key === show ? "on" : undefined}>{s.label}</Link>)}
              </div>
              {user.isAdmin && (
                <form action={applySuggestionsAction}>
                  <input type="hidden" name="entity" value={entity} />
                  <input type="hidden" name="show" value={show} />
                  <button className="btn" aria-describedby="sugg-help">Lock in automatic mappings</button>
                  <span id="sugg-help" hidden>Saves every automatic mapping (and automatic intercompany flag) as a mapping of its own, so later changes to the automatic rules don't move it. Optional: the dashboard already uses the automatic mappings.</span>
                </form>
              )}
            </div>

            {rows.length === 0 ? (
              <p className="note">{d.rows.length ? "Nothing to show with this filter." : "No accounts yet. Run a sync on the QuickBooks connections page."}</p>
            ) : (
              <form action={saveMappingAction}>
                <input type="hidden" name="entity" value={entity} />
                <input type="hidden" name="show" value={show} />
                <fieldset disabled={!user.isAdmin} style={{ border: 0, padding: 0, margin: 0 }}>
                  <table className="map">
                    <thead><tr>
                      <th>QuickBooks account</th>
                      <th title="P&L: trailing 12 months. Balance sheet: latest month end.">{d.latestPeriod ? `Activity · ${month(d.latestPeriod)}` : "Activity"}</th>
                      <th style={{ textAlign: "left" }}>Dashboard line</th>
                      <th style={{ textAlign: "left" }}>Sign</th>
                      <th style={{ textAlign: "left" }}>Intercompany</th>
                    </tr></thead>
                    <tbody>{rows.map((r) => <MapRow key={r.accountId} r={r} />)}</tbody>
                  </table>
                </fieldset>
                {user.isAdmin ? (
                  <div className="savebar">
                    <span className="note">Saving changes the lines the dashboard uses. The next sync re-checks net income for every month.</span>
                    <button className="btn primary">Save mapping</button>
                  </div>
                ) : (
                  <p className="note">Only admins can change the mapping.</p>
                )}
              </form>
            )}
            <div className="src">QuickBooks source: <code>query</code> Account (chart of accounts) · activity from <code>reports/ProfitAndLoss</code> and <code>reports/BalanceSheet</code>{d.runId ? `, sync #${d.runId}` : ""}</div>
          </div>
        </>
      )}
    </>
  );
}

function MapRow({ r }: { r: MappingRow }) {
  const groups = DASHBOARD_GROUPS.filter((g) => (g.statement === "PL") === r.isPl);
  const inh = r.effective?.inheritedFrom ? r.effective : null;
  const auto = r.effective?.auto ? r.effective : null;
  const flag = !r.effective && r.hasActivity;
  const current = r.own ? `${r.own.group}|${r.own.line}` : "";
  return (
    <tr className={flag ? "flag" : undefined}>
      <td className="acct" style={{ paddingLeft: 10 + r.depth * 20 }}>
        <input type="hidden" name="present" value={r.accountId} />
        {r.depth > 0 && <span className="muted">↳ </span>}
        {r.name}
        {!r.active && <span className="chip off" style={{ marginLeft: 6 }}>inactive</span>}
        <span className="t">{r.accountType ?? "Unknown type"} · ID {r.accountId}</span>
      </td>
      <td>{r.activity === null ? "—" : r.activity === 0 && !r.hasActivity ? <span className="muted">none</span> : money(r.activity)}</td>
      <td style={{ textAlign: "left" }}>
        <select className="fld" name={`line:${r.accountId}`} defaultValue={current} aria-label={`Dashboard line for ${r.name}`}>
          <option value="">{inh ? `Same as parent: ${inh.line}` : auto ? `Automatic: ${auto.line}` : flag ? "⚠ Unmapped" : "— Unmapped"}</option>
          {groups.map((g) => (
            <optgroup key={g.key} label={g.label}>
              {g.lines.map((l) => <option key={l} value={`${g.key}|${l}`}>{l}</option>)}
            </optgroup>
          ))}
        </select>
        {auto && <span className="inh">Automatic from QuickBooks type: {groupByKey(auto.group)?.label} · {auto.line}{auto.icReason ? ` · intercompany: ${auto.icReason}` : ""}</span>}
      </td>
      <td style={{ textAlign: "left" }}>
        <select className="fld" name={`sign:${r.accountId}`} defaultValue={String(r.own?.sign ?? 1)} aria-label={`Sign for ${r.name}`}>
          <option value="1">As in QuickBooks</option>
          <option value="-1">Flipped</option>
        </select>
      </td>
      <td style={{ textAlign: "left" }}>
        <label style={{ display: "inline-flex", gap: 6, alignItems: "center" }}>
          <input type="checkbox" name={`ic:${r.accountId}`} defaultChecked={r.own ? r.own.isIntercompany : !!auto?.isIntercompany} />
          <span className="muted" title={auto?.icReason}>{inh?.isIntercompany ? "yes (parent)" : auto?.isIntercompany ? "Intercompany (auto)" : "Intercompany"}</span>
        </label>
      </td>
    </tr>
  );
}
