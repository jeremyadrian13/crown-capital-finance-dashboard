import { Seg } from "@/components/ui";
import type { FinData } from "@/lib/fin/load";
import { colLabel, RANGE_PRESETS, type MonthRange } from "@/lib/fin/view";

/**
 * Preset ranges plus a From / To month picker. A plain GET form, so it works
 * without client JavaScript; `keep` carries the page's other query params.
 */
export function RangePicker({ path, f, r, keep = {} }: { path: string; f: Pick<FinData, "months" | "asOf">; r: MonthRange; keep?: Record<string, string | undefined> }) {
  const extra = Object.entries(keep).filter((e): e is [string, string] => !!e[1]);
  const href = (q: Record<string, string>) => `${path}?${new URLSearchParams([...Object.entries(q), ...extra])}`;
  const opts = f.months.map((m, i) => ({ v: m.slice(0, 7), t: colLabel(f, i) }));
  return (
    <div className="range">
      <Seg label="Date range" items={RANGE_PRESETS.map(([p, text]) => ({ href: p === "year" ? (extra.length ? href({}) : path) : href({ p }), text, on: r.preset === p }))} />
      <form method="get" action={path} className="range-f" aria-label="Custom date range">
        {extra.map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
        <label>From <select name="from" className="fld" defaultValue={opts[r.from].v}>{opts.map((o) => <option key={o.v} value={o.v}>{o.t}</option>)}</select></label>
        <label>To <select name="to" className="fld" defaultValue={opts[r.to].v}>{opts.map((o) => <option key={o.v} value={o.v}>{o.t}</option>)}</select></label>
        <button type="submit" className={`btn${r.preset === "custom" ? " primary" : ""}`}>Apply</button>
      </form>
    </div>
  );
}
