import { redirect } from "next/navigation";
import { TopBar } from "@/components/TopBar";
import { TabNav } from "@/components/TabNav";
import { currentUser } from "@/lib/session";
import { qboEnv } from "@/lib/env";
import { Tooltip } from "@/components/Tooltip";
import { currentScope, freshness, scopeLabel } from "@/lib/fin/load";

const when = (d: Date) => d.toLocaleString("en-US", { timeZone: "America/Chicago", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

export const dynamic = "force-dynamic";

export default async function DashLayout({ children }: { children: React.ReactNode }) {
  const user = await currentUser();
  if (!user) redirect("/signin");
  const sandbox = qboEnv() === "sandbox";
  const scope = await currentScope();
  const fresh = await freshness(scope);
  return (
    <>
      <TopBar user={user} />
      <TabNav />
      <div className={`banner${sandbox ? " sandbox" : ""}`}>
        {sandbox
          ? "Sandbox mode: figures come from Intuit's test companies, not Crown Capital's books."
          : `Showing ${scopeLabel(scope)} from QuickBooks Online, accrual basis.`}
        {fresh?.oldest ? ` Last synced ${when(fresh.oldest)} CT.` : ""}
      </div>
      {fresh?.stale ? (
        <div className="banner stale" role="alert">
          {fresh.failed
            ? `The last QuickBooks sync failed${fresh.lastAt ? ` (${when(fresh.lastAt)} CT)` : ""}. Figures below are from the last good sync and may be out of date.`
            : fresh.oldest
              ? `These figures are more than a day old (last good sync ${when(fresh.oldest)} CT). Check the sync on Settings → QuickBooks.`
              : "No successful QuickBooks sync yet for this entity."}{" "}
          <a href="/settings/quickbooks">Sync status</a>
        </div>
      ) : null}
      <main>{children}</main>
      <Tooltip />
      <footer className="site">
        Crown Capital Resources · Finance Dashboard · Data source: QuickBooks Online Accounting API (read-only) ·{" "}
        <a href="/legal/privacy">Privacy</a> · <a href="/legal/terms">Terms</a>
      </footer>
    </>
  );
}
