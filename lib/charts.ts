// SVG chart builders ported from the prototype (docs/handoff/prototype.html).
// They return SVG markup for a given pixel size; <Fig> measures its box and
// redraws on resize. Every text value goes through esc(). Specs are plain
// data so server components can pass them to the client.

export type Fmt = "money" | "pct0" | "pct1" | "pct2" | "x2" | "n0";

export const esc = (s: unknown) =>
  String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** Compact money: $1.25M, $412K, −$3.2K. */
export const money = (v: number) => {
  const a = Math.abs(v), s = v < 0 ? "−" : "";
  return a >= 1e6 ? `${s}$${(a / 1e6).toFixed(a >= 1e7 ? 1 : 2)}M` : a >= 1e3 ? `${s}$${(a / 1e3).toFixed(a >= 1e5 ? 0 : 1)}K` : `${s}$${a.toFixed(0)}`;
};
export const pct = (v: number, d = 1) => `${v < 0 ? "−" : ""}${(Math.abs(v) * 100).toFixed(d)}%`;
export const fmt = (f: Fmt | undefined, v: number) =>
  f === "pct0" ? pct(v, 0) : f === "pct1" ? pct(v, 1) : f === "pct2" ? pct(v, 2) : f === "x2" ? `${v.toFixed(2)}×` : f === "n0" ? Math.round(v).toLocaleString("en-US") : money(v);

function nice(mx: number) {
  if (mx <= 0) return 1;
  const e = 10 ** Math.floor(Math.log10(mx)), f = mx / e;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * e;
}
function scale(lo: number, hi: number) {
  const st = nice((hi - lo) / 4) || 1;
  return { lo: Math.floor(lo / st) * st, hi: Math.ceil(hi / st) * st, st };
}

export type Bar = { n: string; v: number[]; c: string; neg?: string };
export type Line = { n: string; v: number[]; c: string; r?: boolean; area?: boolean; dash?: boolean };

export type ComboSpec = {
  kind: "combo";
  labels: string[];
  bars?: Bar[];
  lines?: Line[];
  stack?: boolean;
  f?: Fmt; // axis
  ft?: Fmt; // tooltip (defaults to f)
  f2?: Fmt; // right axis
  ref?: number;
  refL?: string;
};
export type DonutSpec = { kind: "donut"; items: { n: string; v: number; c: string }[]; center: string; sub: string };
export type WaterfallSpec = { kind: "waterfall"; steps: { n: string; v: number; t?: boolean }[] };
export type ChartSpec = ComboSpec | DonutSpec | WaterfallSpec;

export function draw(spec: ChartSpec, W: number, H: number): string {
  if (spec.kind === "donut") return donut(W, H, spec);
  if (spec.kind === "waterfall") return waterfall(W, H, spec);
  return combo(W, H, spec);
}

function combo(W: number, H: number, o: ComboSpec): string {
  const labels = o.labels, n = labels.length, bars = o.bars ?? [], lines = o.lines ?? [], R = lines.some((l) => l.r);
  if (!n) return "";
  const pl = W < 520 ? 40 : 58, pr = R ? (W < 520 ? 36 : 50) : 12, pt = 12, pb = 24, iw = W - pl - pr, ih = H - pt - pb, bw = iw / n;
  const vals = [0];
  if (o.stack) labels.forEach((_, i) => { let p = 0, q = 0; bars.forEach((b) => (b.v[i] >= 0 ? (p += b.v[i]) : (q += b.v[i]))); vals.push(p, q); });
  else bars.forEach((b) => vals.push(...b.v));
  lines.filter((l) => !l.r).forEach((l) => vals.push(...l.v));
  if (o.ref != null) vals.push(o.ref);
  const s = scale(Math.min(...vals), Math.max(...vals)), Y = (v: number) => pt + ih - ((v - s.lo) / (s.hi - s.lo || 1)) * ih;
  const rv = lines.filter((l) => l.r).flatMap((l) => l.v);
  const s2 = R ? scale(Math.min(0, ...rv), Math.max(0, ...rv)) : null;
  const Y2 = (v: number) => pt + ih - ((v - s2!.lo) / (s2!.hi - s2!.lo || 1)) * ih;
  const f = (v: number) => fmt(o.f, v), ft = (v: number) => fmt(o.ft ?? o.f, v), f2 = (v: number) => fmt(o.f2, v);
  let g = "";
  for (let v = s.lo; v <= s.hi + 1e-9; v += s.st)
    g += `<line x1="${pl}" x2="${W - pr}" y1="${Y(v)}" y2="${Y(v)}" stroke="${Math.abs(v) < 1e-9 ? "var(--line)" : "var(--line2)"}"/><text x="${pl - 8}" y="${Y(v) + 4}" text-anchor="end">${esc(f(v))}</text>`;
  if (s2) for (let v = s2.lo; v <= s2.hi + 1e-9; v += s2.st) g += `<text x="${W - pr + 8}" y="${Y2(v) + 4}">${esc(f2(v))}</text>`;
  if (o.ref != null)
    g += `<line x1="${pl}" x2="${W - pr}" y1="${Y(o.ref)}" y2="${Y(o.ref)}" stroke="var(--red)" stroke-dasharray="4 4"/><text x="${W - pr - 4}" y="${Y(o.ref) - 6}" text-anchor="end" style="fill:var(--red)">${esc(o.refL ?? "")}</text>`;
  const every = Math.ceil(42 / bw);
  labels.forEach((lb, i) => {
    const x0 = pl + i * bw;
    if (o.stack) {
      let p = 0, q = 0;
      bars.forEach((b) => {
        const v = b.v[i], a = v >= 0 ? p : q, bb = a + v;
        if (v >= 0) p = bb; else q = bb;
        g += `<rect x="${x0 + bw * 0.18}" width="${bw * 0.64}" y="${Math.min(Y(a), Y(bb))}" height="${Math.abs(Y(a) - Y(bb))}" fill="${b.c}"/>`;
      });
    } else {
      const k = bars.length, w = (bw * 0.68) / Math.max(k, 1);
      bars.forEach((b, j) => {
        const v = b.v[i];
        g += `<rect x="${x0 + bw * 0.16 + j * w}" width="${Math.max(w - 1, 0.5)}" y="${Math.min(Y(0), Y(v))}" height="${Math.abs(Y(0) - Y(v))}" fill="${v < 0 && b.neg ? b.neg : b.c}"/>`;
      });
    }
    if (i % every === 0 || (i === n - 1 && n <= 13))
      g += `<text x="${x0 + bw / 2}" y="${H - 6}" text-anchor="middle">${esc(W < 520 ? lb.split(" ")[0].slice(0, 3) : lb)}</text>`;
  });
  lines.forEach((l) => {
    const yy = l.r ? Y2 : Y, pts = l.v.map((v, i) => `${pl + i * bw + bw / 2},${yy(v)}`).join(" ");
    if (l.area) g += `<polygon points="${pl + bw / 2},${yy(Math.max(s.lo, Math.min(0, s.hi)))} ${pts} ${pl + (n - 1) * bw + bw / 2},${yy(Math.max(s.lo, Math.min(0, s.hi)))}" fill="${l.c}" opacity=".12"/>`;
    g += `<polyline points="${pts}" fill="none" stroke="${l.c}" stroke-width="2" ${l.dash ? 'stroke-dasharray="5 4"' : ""}/>`;
    if (n <= 25) l.v.forEach((v, i) => { g += `<circle cx="${pl + i * bw + bw / 2}" cy="${yy(v)}" r="${n > 14 ? 2 : 3}" fill="${l.c}"/>`; });
  });
  labels.forEach((lb, i) => {
    const tip = `<b>${esc(lb)}</b>` + [...bars, ...lines].map((x) => `<br>${esc(x.n)}: ${esc(("r" in x && x.r ? f2 : ft)(x.v[i]))}`).join("");
    g += `<rect x="${pl + i * bw}" y="${pt}" width="${bw}" height="${ih}" fill="transparent" data-tip="${esc(tip)}"/>`;
  });
  return g;
}

function donut(W: number, H: number, o: DonutSpec): string {
  const items = o.items.filter((x) => x.v > 0);
  const r = Math.min(W, H) / 2 - 6, cx = W / 2, cy = H / 2, tot = items.reduce((a, b) => a + b.v, 0);
  let a0 = -Math.PI / 2, g = "";
  if (tot <= 0) return `<text x="${cx}" y="${cy}" text-anchor="middle">No revenue in this period</text>`;
  items.forEach((it) => {
    let a1 = a0 + (it.v / tot) * Math.PI * 2;
    if (items.length === 1) a1 -= 1e-4; // a full circle needs two arcs; nudge
    const lg = a1 - a0 > Math.PI ? 1 : 0, ri = r * 0.62;
    const p = (a: number, rr: number) => `${cx + rr * Math.cos(a)},${cy + rr * Math.sin(a)}`;
    g += `<path d="M${p(a0, r)} A${r},${r} 0 ${lg} 1 ${p(a1, r)} L${p(a1, ri)} A${ri},${ri} 0 ${lg} 0 ${p(a0, ri)}Z" fill="${it.c}" stroke="var(--card)" stroke-width="1.5" data-tip="${esc(`<b>${esc(it.n)}</b><br>${esc(money(it.v))} · ${esc(pct(it.v / tot))}`)}"/>`;
    a0 = a1;
  });
  return g + `<text x="${cx}" y="${cy + 2}" text-anchor="middle" style="font:500 ${Math.max(18, r * 0.3)}px var(--serif);fill:var(--ink)">${esc(o.center)}</text><text x="${cx}" y="${cy + r * 0.28}" text-anchor="middle">${esc(o.sub)}</text>`;
}

function waterfall(W: number, H: number, o: WaterfallSpec): string {
  const steps = o.steps, pl = W < 520 ? 44 : 58, pr = 10, pt = 16, pb = 40, iw = W - pl - pr, ih = H - pt - pb, n = steps.length, bw = iw / n;
  let run = 0;
  const lv = [0];
  const bars = steps.map((s) => {
    let a: number, b: number;
    if (s.t) { a = 0; b = s.v; run = s.v; } else { a = run; b = run + s.v; run = b; }
    lv.push(a, b);
    return { ...s, a, b };
  });
  const sc = scale(Math.min(...lv), Math.max(...lv)), Y = (v: number) => pt + ih - ((v - sc.lo) / (sc.hi - sc.lo || 1)) * ih;
  let g = "";
  for (let v = sc.lo; v <= sc.hi + 1e-9; v += sc.st)
    g += `<line x1="${pl}" x2="${W - pr}" y1="${Y(v)}" y2="${Y(v)}" stroke="var(--line2)"/><text x="${pl - 8}" y="${Y(v) + 4}" text-anchor="end">${esc(money(v))}</text>`;
  bars.forEach((b, i) => {
    const x = pl + i * bw + bw * 0.15, c = b.t ? "var(--c1)" : b.v >= 0 ? "var(--c3)" : "var(--red)";
    g += `<rect x="${x}" width="${bw * 0.7}" y="${Math.min(Y(b.a), Y(b.b))}" height="${Math.max(1, Math.abs(Y(b.a) - Y(b.b)))}" fill="${c}" data-tip="${esc(`<b>${esc(b.n)}</b><br>${esc(money(b.v))}`)}"/>`;
    if (bw > 46) g += `<text x="${x + bw * 0.35}" y="${Math.min(Y(b.a), Y(b.b)) - 5}" text-anchor="middle" style="fill:var(--ink);font-weight:600">${esc(money(b.v))}</text>`;
    const [l1, l2] = wrap2(b.n, Math.max(4, Math.floor(bw / 6.2)));
    g += `<text x="${pl + i * bw + bw / 2}" y="${H - 24}" text-anchor="middle">${esc(l1)}</text>`;
    if (l2) g += `<text x="${pl + i * bw + bw / 2}" y="${H - 10}" text-anchor="middle">${esc(l2)}</text>`;
  });
  return g;
}

/** Splits a label into at most two lines of about `max` characters, ending the second with "…" if it's cut. */
export function wrap2(text: string, max: number): [string, string] {
  const words = text.split(" ");
  const lines: string[] = [""];
  for (const w of words) {
    const cur = lines[lines.length - 1];
    if (!cur || (cur + " " + w).length <= max) lines[lines.length - 1] = cur ? `${cur} ${w}` : w;
    else lines.push(w);
  }
  const cut = (x: string) => (x.length > max ? `${x.slice(0, Math.max(1, max - 1))}…` : x);
  const rest = lines.slice(1).join(" ");
  return [cut(lines[0]), rest ? (rest.length > max ? `${rest.slice(0, Math.max(1, max - 1))}…` : rest) : ""].map((x, k) => (k === 0 ? cut(x) : x)) as [string, string];
}

/** Static sparkline (no sizing needed). */
export function sparkPoints(v: number[]): string {
  if (v.length < 2) return "";
  const mn = Math.min(...v), mx = Math.max(...v);
  return v.map((x, i) => `${(i / (v.length - 1)) * 100},${28 - ((x - mn) / (mx - mn || 1)) * 26}`).join(" ");
}

export const C = ["var(--c1)", "var(--c2)", "var(--c3)", "var(--c4)", "var(--c5)", "var(--c6)"];
