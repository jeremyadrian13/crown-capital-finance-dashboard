"use client";

import { usePathname } from "next/navigation";

type Opt = { key: string; label: string };

/** Entity selector in the top bar. Choosing one sets a cookie and returns to the same tab. */
export function EntityMenu({ current, options }: { current: string; options: Opt[] }) {
  const path = usePathname() || "/";
  const label = options.find((o) => o.key === current)?.label ?? current;
  return (
    <details className="entmenu">
      <summary className="pill">Entity · {label}</summary>
      <div className="entlist" role="menu">
        {options.map((o) => (
          <a key={o.key} role="menuitemradio" aria-checked={o.key === current} className={o.key === current ? "on" : undefined}
            href={`/api/entity?${new URLSearchParams({ e: o.key, next: path })}`}>{o.label}</a>
        ))}
      </div>
    </details>
  );
}
