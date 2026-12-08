import { desc } from "drizzle-orm";
import { PageHeader, Card } from "@/components/ui";
import { SettingsNav } from "@/components/SettingsNav";
import { ENTITIES, isEntityKey, getEntity } from "@/lib/entities";
import { getDb, isDbConfigured } from "@/lib/db";
import { qboConnection, connectionEvent, qboApiCall, syncRun } from "@/lib/db/schema";
import { currentUser } from "@/lib/session";
import { qboEnv } from "@/lib/env";
import { SubmitButton } from "@/components/SubmitButton";
import { disconnectAction, forceRefreshAction, smokeTestAction, syncNowAction } from "./actions";

export const dynamic = "force-dynamic";
export const maxDuration = 300; // "Run sync now" runs the full sync in the server action

const CT = "America/Chicago";
const when = (d: Date | null | undefined) =>
  d ? d.toLocaleString("en-US", { timeZone: CT, month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) + " CT" : "—";
const daysLeft = (d: Date) => Math.max(0, Math.floor((d.getTime() - Date.now()) / 86_400_000));

const EVENT_LABEL: Record<string, string> = {
  connected: "Connected", refreshed: "Token refreshed", refresh_failed: "Refresh failed", force_expired: "Token force-expired (test)",
  disconnected: "Disconnected", revoke_failed: "Intuit revoke failed",
};

export default async function QuickBooksSettings({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const user = (await currentUser())!;
  const env = qboEnv();

  if (!isDbConfigured()) {
    return (
      <>
        <PageHeader crumb="Settings · QuickBooks" title="QuickBooks connections" />
        <div className="alert bd">DATABASE_URL isn&apos;t set. Connect Neon from the Vercel Marketplace, then run the migrations (see README).</div>
      </>
    );
  }

  const db = getDb();
  const [conns, events, calls, runs] = await Promise.all([
    db.select().from(qboConnection),
    db.select().from(connectionEvent).orderBy(desc(connectionEvent.at)).limit(12),
    db.select().from(qboApiCall).orderBy(desc(qboApiCall.at)).limit(12),
    db.select().from(syncRun).orderBy(desc(syncRun.id)).limit(12),
  ]);
  const byEntity = new Map(conns.map((c) => [c.entityKey, c]));
  const flashEntity = isEntityKey(sp.entity) ? getEntity(sp.entity).short : null;

  return (
    <>
      <PageHeader
        crumb="Settings · QuickBooks"
        title={`${conns.filter((c) => c.status === "connected").length} of ${ENTITIES.length} QuickBooks company files connected`}
        caption={`Each entity is its own QuickBooks company file and its own connection. Access is read-only: the dashboard only ever reads reports and runs SELECT queries. Environment: ${env}.`}
      />
      <SettingsNav active="/settings/quickbooks" />

      {sp.connected && isEntityKey(sp.connected) && <div className="alert ok">{getEntity(sp.connected).name} connected.</div>}
      {sp.notice && <div className="alert ok">{flashEntity ? `${flashEntity}: ` : ""}{sp.notice}</div>}
      {sp.error && <div className="alert bd">{flashEntity ? `${flashEntity}: ` : ""}{sp.error}</div>}

      <div className="grid g3">
        {ENTITIES.map((e) => {
          const c = byEntity.get(e.key);
          const chip = !c ? <span className="chip off">Not connected</span>
            : c.status === "connected" ? <span className="chip ok">Connected</span>
            : <span className="chip bd">Reconnect needed</span>;
          return (
            <Card key={e.key} title={e.name} meta={chip} source={c ? <><code>companyinfo</code> · realm {c.realmId}</> : undefined}>
              {c ? (
                <table className="kv"><tbody>
                  <tr><td>QuickBooks company</td><td>{c.companyName ?? "—"}</td></tr>
                  <tr><td>Environment</td><td>{c.environment}</td></tr>
                  <tr><td>Connected by</td><td>{c.connectedBy}, {when(c.connectedAt)}</td></tr>
                  <tr><td>Access token until</td><td>{when(c.accessExpiresAt)}</td></tr>
                  <tr><td>Last refreshed</td><td>{when(c.lastRefreshedAt)}</td></tr>
                  <tr><td>Connection lapses in</td><td>{daysLeft(c.refreshExpiresAt)} days if no sync succeeds</td></tr>
                  {c.lastError && <tr><td>Last error</td><td className="w" style={{ color: "var(--red)" }}>{c.lastError}</td></tr>}
                </tbody></table>
              ) : (
                <p className="note" style={{ margin: 0 }}>Not connected. An admin signs in to QuickBooks and approves read access to this entity&apos;s company file.</p>
              )}
              {user.isAdmin ? (
                <div className="btns">
                  {(!c || c.status !== "connected") && (
                    <a className="btn primary" href={`/api/qbo/connect?entity=${e.key}`}>{c ? "Reconnect" : "Connect QuickBooks"}</a>
                  )}
                  {c && c.status === "connected" && (
                    <>
                      <form action={syncNowAction}><input type="hidden" name="entity" value={e.key} /><SubmitButton className="btn primary" pending="Syncing… (up to a minute)">Run sync now</SubmitButton></form>
                      <form action={smokeTestAction}><input type="hidden" name="entity" value={e.key} /><SubmitButton pending="Pulling accounts…">Test: pull chart of accounts</SubmitButton></form>
                      <form action={forceRefreshAction}><input type="hidden" name="entity" value={e.key} /><SubmitButton pending="Refreshing…">Test token refresh</SubmitButton></form>
                    </>
                  )}
                  {c && (
                    <form action={disconnectAction}><input type="hidden" name="entity" value={e.key} /><button className="btn danger">Disconnect</button></form>
                  )}
                </div>
              ) : (
                <p className="note">Only admins can connect or disconnect.</p>
              )}
            </Card>
          );
        })}
      </div>

      <div className="grid g2e">
        <Card title="Connection activity" meta="latest 12" sourceLabel="Audit log" source={<code>connection_event</code>}>
          {events.length ? (
            <table className="log"><thead><tr><th>When</th><th>Entity</th><th>Event</th><th>By</th></tr></thead><tbody>
              {events.map((ev) => (
                <tr key={ev.id}><td>{when(ev.at)}</td><td>{isEntityKey(ev.entityKey) ? getEntity(ev.entityKey).short : ev.entityKey}</td><td>{EVENT_LABEL[ev.event] ?? ev.event}</td><td>{ev.actor}</td></tr>
              ))}
            </tbody></table>
          ) : <p className="note" style={{ margin: 0 }}>No activity yet.</p>}
        </Card>
        <Card title="QuickBooks API calls" meta="every call is a GET" sourceLabel="Audit log" source={<code>qbo_api_call</code>}>
          {calls.length ? (
            <table className="log"><thead><tr><th>When</th><th>Entity</th><th>Request</th><th>Status</th><th className="n">ms</th></tr></thead><tbody>
              {calls.map((c) => (
                <tr key={c.id}><td>{when(c.at)}</td><td>{isEntityKey(c.entityKey) ? getEntity(c.entityKey).short : c.entityKey}</td><td>{c.method} {c.path.replace(/companyinfo\/\d+/, "companyinfo")}</td>
                  <td><span className={`chip ${c.status && c.status < 400 ? "ok" : "bd"}`}>{c.status ?? "—"}</span></td><td className="n">{c.durationMs ?? "—"}</td></tr>
              ))}
            </tbody></table>
          ) : <p className="note" style={{ margin: 0 }}>No calls yet.</p>}
        </Card>
      </div>

      <Card title="Sync runs" meta="latest 12 · daily at 4–5 AM CT" sourceLabel="Audit log" source={<code>sync_run</code>}>
        {runs.length ? (
          <table className="log"><thead><tr><th>Run</th><th>Started</th><th>Entity</th><th>Trigger</th><th>Status</th><th className="n">Calls</th><th className="n">Rows</th><th>Error</th></tr></thead><tbody>
            {runs.map((r) => (
              <tr key={r.id}>
                <td>#{r.id}</td><td>{when(r.startedAt)}</td>
                <td>{r.entityKey && isEntityKey(r.entityKey) ? getEntity(r.entityKey).short : "All"}</td>
                <td>{r.trigger === "smoke_test" ? "chart test" : r.trigger}</td>
                <td><span className={`chip ${r.status === "ok" ? "ok" : r.status === "failed" ? "bd" : "off"}`}>{r.status}</span></td>
                <td className="n">{r.calls}</td><td className="n">{r.rows.toLocaleString("en-US")}</td>
                <td className="w">{r.error ?? ""}</td>
              </tr>
            ))}
          </tbody></table>
        ) : <p className="note" style={{ margin: 0 }}>No sync runs yet.</p>}
      </Card>

      <Card title="How access works">
        <p className="note" style={{ marginTop: 0 }}>
          Intuit&apos;s accounting permission technically allows writes, so read-only is enforced in our code: one module makes every QuickBooks
          call, it can only send GET requests, queries must be a single SELECT, and the build fails if any other file talks to QuickBooks.
          Tokens are encrypted at rest. You can also remove this app at any time inside QuickBooks under Settings → Apps.
        </p>
      </Card>
    </>
  );
}
