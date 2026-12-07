import type { ReactNode } from "react";
import { PageHeader, Card } from "@/components/ui";
import type { Tab } from "@/lib/tabs";

export function TabPlaceholder({ tab, children }: { tab: Tab; children?: ReactNode }) {
  return (
    <>
      <PageHeader crumb={`Finance · ${tab.label}`} title={tab.question} caption={`For ${tab.audience.toLowerCase()}. This tab is built in Phase 3, on top of the daily sync and account mapping.`} />
      {children}
      <div className="grid g2">
        <Card title="Planned cards" meta="per prototype">
          <ul className="planned">
            {tab.cards.map(([t, s]) => (
              <li key={t}>
                <span>{t}<span className="s">{s}</span></span>
                <span className="chip off">Phase 3</span>
              </li>
            ))}
          </ul>
        </Card>
        <Card title="Status" sourceLabel="Source" source={<code>sync_run</code>}>
          <p className="note" style={{ marginTop: 0 }}>No figures on this tab yet. The daily sync already stores the QuickBooks data it needs; the cards are built in Phase 3.</p>
          <div className="btns"><a className="btn primary" href="/settings/quickbooks">QuickBooks connections</a></div>
        </Card>
      </div>
    </>
  );
}
