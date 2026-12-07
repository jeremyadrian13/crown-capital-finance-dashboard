"use client";

import { useEffect, useRef } from "react";
import { draw, type ChartSpec } from "@/lib/charts";

/** Draws a chart at the box's real pixel size and redraws on resize (prototype `fig`). */
export function Fig({ spec, size, label }: { spec: ChartSpec; size?: "s" | "t"; label: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const render = () => {
      const W = el.clientWidth, H = el.clientHeight;
      // Markup comes from lib/charts.ts, which escapes every text value.
      if (W > 0) el.innerHTML = `<svg width="${W}" height="${H}" role="img" aria-label="${label.replace(/"/g, "&quot;")}">${draw(spec, W, H)}</svg>`;
    };
    render();
    const ro = new ResizeObserver(render);
    ro.observe(el);
    return () => ro.disconnect();
  }, [spec, label]);
  return <div ref={ref} className={`fig${size ? ` ${size}` : ""}`} />;
}
