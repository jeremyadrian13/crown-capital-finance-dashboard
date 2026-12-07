"use client";

import { useEffect, useRef } from "react";

/** One shared tooltip for chart elements with data-tip (escaped HTML built in lib/charts.ts). */
export function Tooltip() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const tip = ref.current!;
    const move = (e: MouseEvent) => {
      const t = (e.target as Element | null)?.closest?.("[data-tip]") as HTMLElement | null;
      if (!t) { tip.style.display = "none"; return; }
      tip.innerHTML = t.dataset.tip ?? "";
      tip.style.display = "block";
      const w = tip.offsetWidth;
      tip.style.left = `${e.clientX + 14 + w > innerWidth ? e.clientX - w - 14 : e.clientX + 14}px`;
      tip.style.top = `${Math.max(8, e.clientY - tip.offsetHeight - 10)}px`;
    };
    document.addEventListener("mousemove", move);
    return () => document.removeEventListener("mousemove", move);
  }, []);
  return <div ref={ref} id="tip" role="tooltip" />;
}
