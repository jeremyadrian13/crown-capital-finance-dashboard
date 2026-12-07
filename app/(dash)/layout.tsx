import { redirect } from "next/navigation";
import { TopBar } from "@/components/TopBar";
import { TabNav } from "@/components/TabNav";
import { currentUser } from "@/lib/session";
import { qboEnv } from "@/lib/env";

export const dynamic = "force-dynamic";

export default async function DashLayout({ children }: { children: React.ReactNode }) {
  const user = await currentUser();
  if (!user) redirect("/signin");
  const sandbox = qboEnv() === "sandbox";
  return (
    <>
      <TopBar user={user} />
      <TabNav />
      <div className={`banner${sandbox ? " sandbox" : ""}`}>
        {sandbox
          ? "Sandbox mode: connected to Intuit's test companies, not Crown Capital's books. Phase 2 build: daily sync and account mapping are live; the dashboard tabs arrive in Phase 3."
          : "Phase 2 build: QuickBooks sync and account mapping only. The dashboard tabs arrive in Phase 3."}
      </div>
      <main>{children}</main>
      <footer className="site">
        Crown Capital Resources · Finance Dashboard · Data source: QuickBooks Online Accounting API (read-only) ·{" "}
        <a href="/legal/privacy">Privacy</a> · <a href="/legal/terms">Terms</a>
      </footer>
    </>
  );
}
