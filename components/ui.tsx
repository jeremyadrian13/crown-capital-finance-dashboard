import type { ReactNode } from "react";

export function PageHeader({ crumb, title, caption, children }: { crumb: string; title: ReactNode; caption?: ReactNode; children?: ReactNode }) {
  return (
    <div className="hd">
      <div>
        <div className="crumb">{crumb}</div>
        <h1>{title}</h1>
        {caption ? <div className="cap">{caption}</div> : null}
      </div>
      {children}
    </div>
  );
}

/** Every card names its QuickBooks source in the footer (HANDOFF §7). */
export function Card({ title, meta, source, sourceLabel = "QuickBooks source", children }: { title: string; meta?: ReactNode; source?: ReactNode; sourceLabel?: string; children: ReactNode }) {
  return (
    <div className="card">
      <div className="ct">
        <h2>{title}</h2>
        {meta ? <span className="m">{meta}</span> : null}
      </div>
      {children}
      {source ? <div className="src">{sourceLabel}: {source}</div> : null}
    </div>
  );
}
