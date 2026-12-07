"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { TABS, tabHref } from "@/lib/tabs";

export function TabNav() {
  const path = usePathname();
  return (
    <nav className="tabs" aria-label="Dashboard tabs">
      {TABS.map((t) => {
        const href = tabHref(t);
        const on = path === href;
        return (
          <Link key={href} href={href} className={on ? "on" : undefined} aria-current={on ? "page" : undefined}>
            {t.label}
          </Link>
        );
      })}
    </nav>
  );
}
