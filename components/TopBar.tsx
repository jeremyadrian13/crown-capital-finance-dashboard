import Link from "next/link";
import { desc } from "drizzle-orm";
import { getDb, isDbConfigured } from "@/lib/db";
import { qboConnection, syncRun } from "@/lib/db/schema";
import { ENTITIES } from "@/lib/entities";
import { currentScope, scopeLabel } from "@/lib/fin/load";
import { EntityMenu } from "./EntityMenu";
import { signOut } from "@/auth";
import { devBypassEmail, type AppUser } from "@/lib/session";
import { CrownMark } from "./CrownMark";

const fmt = (d: Date) =>
  d.toLocaleString("en-US", { timeZone: "America/Chicago", month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });

async function status(): Promise<{ dot: string; text: string }> {
  if (!isDbConfigured()) return { dot: "bad", text: "Database not configured" };
  try {
    const db = getDb();
    const conns = await db.select({ status: qboConnection.status }).from(qboConnection);
    const [last] = await db.select().from(syncRun).orderBy(desc(syncRun.startedAt)).limit(1);
    const live = conns.filter((c) => c.status === "connected").length;
    const lapsed = conns.some((c) => c.status !== "connected");
    const conn = `QuickBooks ${live} of ${ENTITIES.length} connected`;
    if (!last) return { dot: live ? "warn" : "off", text: `${conn} · not yet synced` };
    const when = fmt(last.finishedAt ?? last.startedAt);
    if (last.status === "failed") return { dot: "bad", text: `${conn} · last sync failed ${when}` };
    return { dot: lapsed ? "warn" : "", text: `${conn} · last ${last.trigger === "smoke_test" ? "test" : "sync"} ${when}` };
  } catch {
    return { dot: "bad", text: "Database unreachable" };
  }
}

export async function TopBar({ user }: { user: AppUser }) {
  const [s, scope] = await Promise.all([status(), currentScope()]);
  return (
    <header className="top">
      <Link href="/" className="brand" aria-label="Crown Capital Finance, home">
        <CrownMark />
        <div className="wm">
          Crown Capital<small>Resources · Finance</small>
        </div>
      </Link>
      <div className="meta">
        <EntityMenu current={scope} label={scopeLabel(scope)} companies={ENTITIES.map((e) => ({ key: e.key, label: e.short }))}
          options={[...ENTITIES.map((e) => ({ key: e.key, label: e.short })), { key: "all", label: "Consolidated (all three)" }]} />
        <span className="pill">Accrual basis</span>
        <Link href="/settings/quickbooks" className="pill">
          <span className={`dot ${s.dot}`} />
          {s.text}
        </Link>
        <span>{user.email}</span>
        {!devBypassEmail() && (
          <form action={async () => { "use server"; await signOut({ redirectTo: "/signin" }); }}>
            <button className="pill" style={{ background: "none", cursor: "pointer", font: "inherit" }}>Sign out</button>
          </form>
        )}
      </div>
    </header>
  );
}
