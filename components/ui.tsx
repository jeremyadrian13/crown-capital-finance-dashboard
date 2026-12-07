import type { ReactNode } from "react";
import { pct, sparkPoints } from "@/lib/charts";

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

// ---- Dashboard building blocks (prototype kpi / lg / spark / deltas) ----

export function Kpi({ l, v, d, spark }: { l: ReactNode; v: ReactNode; d?: ReactNode; spark?: number[] | null }) {
  return (
    <div className="card kpi">
      <div className="l">{l}</div>
      <div className="v">{v}</div>
      {d ? <div className="d">{d}</div> : null}
      {spark && spark.length > 1 ? <Spark v={spark} /> : null}
    </div>
  );
}

export function Spark({ v, c = "var(--gold)" }: { v: number[]; c?: string }) {
  const finite = v.map((x) => (Number.isFinite(x) ? x : 0));
  return (
    <svg viewBox="0 0 100 30" preserveAspectRatio="none" aria-hidden="true">
      <polyline points={sparkPoints(finite)} fill="none" stroke={c} strokeWidth={1.6} vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

export function Legend({ items }: { items: [name: string, color: string, line?: boolean][] }) {
  return (
    <div className="lg">
      {items.map(([n, c, ln]) => (
        <span key={n}><i className={ln ? "ln" : undefined} style={{ background: c }} />{n}</span>
      ))}
    </div>
  );
}

/** % change vs a prior value. `inv`: a decrease is good (costs). */
export function Dl({ c, p, inv }: { c: number; p: number | null | undefined; inv?: boolean }) {
  if (!p) return <span className="muted">no prior data</span>;
  const x = (c - p) / Math.abs(p), good = inv ? x < 0 : x >= 0;
  return <span className={good ? "up" : "dn"}>{x >= 0 ? "▲" : "▼"} {pct(Math.abs(x))}</span>;
}

/** Change in basis points between two ratios. */
export function Dpt({ c, p, inv }: { c: number | null; p: number | null; inv?: boolean }) {
  if (c === null || p === null) return <span className="muted">no prior data</span>;
  const x = (c - p) * 1e4;
  return <span className={(x >= 0) !== !!inv ? "up" : "dn"}>{x >= 0 ? "▲" : "▼"} {Math.abs(x).toFixed(0)} bps</span>;
}

/** Card with the QuickBooks source footer (every data card names its source). */
export function DataCard({ title, meta, src, children }: { title: string; meta?: ReactNode; src: ReactNode; children: ReactNode }) {
  return <Card title={title} meta={meta} source={src}>{children}</Card>;
}

/** Segmented links (server-side toggles via search params). */
export function Seg({ label, items }: { label: string; items: { href: string; text: string; on: boolean }[] }) {
  return (
    <div className="seg" role="group" aria-label={label}>
      {items.map((i) => <a key={i.href} href={i.href} className={i.on ? "on" : undefined} aria-current={i.on ? "true" : undefined}>{i.text}</a>)}
    </div>
  );
}

/** Whole dollars with parentheses for negatives (tables). */
export const n0 = (v: number) => (v < 0 ? "(" : "") + Math.round(Math.abs(v)).toLocaleString("en-US") + (v < 0 ? ")" : "");
export { money as m, pct as pc } from "@/lib/charts";
