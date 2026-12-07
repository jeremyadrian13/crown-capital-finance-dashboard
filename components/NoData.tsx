import Link from "next/link";
import { PageHeader } from "./ui";

/** Shown on a data tab when the selected entity has no successful sync yet. */
export function NoData({ crumb, title }: { crumb: string; title: string }) {
  return (
    <>
      <PageHeader crumb={crumb} title={title} />
      <div className="card empty">
        <p>No QuickBooks data for this entity yet.</p>
        <p className="muted">Connect it and run a sync on <Link href="/settings/quickbooks">Settings → QuickBooks</Link>, or pick another entity in the top bar.</p>
      </div>
    </>
  );
}
