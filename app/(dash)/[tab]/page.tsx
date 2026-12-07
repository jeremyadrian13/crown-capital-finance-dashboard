import Link from "next/link";
import { notFound } from "next/navigation";
import { TabPlaceholder } from "@/components/TabPlaceholder";
import { TABS } from "@/lib/tabs";
import { isDbConfigured } from "@/lib/db";
import { ENTITIES } from "@/lib/entities";
import { loadMapping } from "@/lib/mapping";

export const dynamic = "force-dynamic";

export default async function TabPage({ params }: { params: Promise<{ tab: string }> }) {
  const { tab } = await params;
  const t = TABS.find((x) => x.slug && x.slug === tab);
  if (!t) notFound();
  return <TabPlaceholder tab={t}>{t.slug === "health" ? <UnmappedWarnings /> : null}</TabPlaceholder>;
}

/** Books Health check that already works in Phase 2: unmapped accounts with activity, per entity. */
async function UnmappedWarnings() {
  if (!isDbConfigured()) return null;
  const results = await Promise.all(ENTITIES.map(async (e) => ({ e, d: await loadMapping(e.key) })));
  const warn = results.filter((r) => r.d.realmId && r.d.counts.unmappedWithActivity > 0);
  const niOff = results.filter((r) => r.d.netIncome && !r.d.netIncome.ok);
  if (!warn.length && !niOff.length) return null;
  return (
    <>
      {warn.map(({ e, d }) => (
        <div key={e.key} className="alert bd">
          {e.short}: {d.counts.unmappedWithActivity} QuickBooks account{d.counts.unmappedWithActivity === 1 ? " has" : "s have"} activity but no dashboard line.{" "}
          <Link href={`/settings/accounts?entity=${e.key}&show=activity`}>Map them</Link>
        </div>
      ))}
      {niOff.map(({ e }) => (
        <div key={`ni-${e.key}`} className="alert bd">
          {e.short}: mapped net income doesn&apos;t equal QuickBooks for every month. <Link href={`/settings/accounts?entity=${e.key}`}>Review the mapping</Link>
        </div>
      ))}
    </>
  );
}
