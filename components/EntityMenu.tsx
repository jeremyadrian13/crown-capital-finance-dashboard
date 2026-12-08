"use client";

import { usePathname } from "next/navigation";

type Opt = { key: string; label: string };

/**
 * Entity selector in the top bar. A company or Consolidated is one click; "Combine"
 * takes any mix of companies. Choosing sets a cookie and returns to the same tab.
 */
export function EntityMenu({ current, label, options, companies }: { current: string; label: string; options: Opt[]; companies: Opt[] }) {
  const path = usePathname() || "/";
  const picked = new Set(current === "all" ? companies.map((c) => c.key) : current.split("+"));
  return (
    <details className="entmenu">
      <summary className="pill">Entity · {label}</summary>
      <div className="entlist" role="menu">
        {options.map((o) => (
          <a key={o.key} role="menuitemradio" aria-checked={o.key === current} className={o.key === current ? "on" : undefined}
            href={`/api/entity?${new URLSearchParams({ e: o.key, next: path })}`}>{o.label}</a>
        ))}
        <form action="/api/entity" method="get" className="entcombo">
          <div className="entcap">Combine</div>
          {companies.map((c) => (
            <label key={c.key}><input type="checkbox" name="e" value={c.key} defaultChecked={picked.has(c.key)} /> {c.label}</label>
          ))}
          <input type="hidden" name="next" value={path} />
          <button type="submit" className="btn sm">Show combined</button>
          <p>Amounts between the selected companies are removed.</p>
        </form>
      </div>
    </details>
  );
}
