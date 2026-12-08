"use client";

import { useMemo, useState } from "react";
import { Fig } from "@/components/Fig";
import { money as m, pct as pc } from "@/lib/charts";

/** Trailing-12-month actuals the what-if starts from (all annual dollars or annual rates). */
export type ScenarioBase = {
  ni: number;
  equity: number;
  book: number;
  yield: number;
  cash: number;
  minCash: number;
  loc: number;
  locLimit: number;
  locRate: number;
  locRateActual: boolean;
  placeholders: boolean;
};

const Slider = ({ label, value, min, max, step, onChange, show }: { label: string; value: number; min: number; max: number; step: number; onChange: (v: number) => void; show: string }) => (
  <label className="sl">
    <span className="sl-l">{label}<b>{show}</b></span>
    <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} />
  </label>
);

/** What-if: fund new loans, change rates; shows the annual effect on profit, return and liquidity. */
export function Scenario({ base }: { base: ScenarioBase }) {
  const [amount, setAmount] = useState(1_000_000);
  const [rate, setRate] = useState(Math.round((base.yield || 0.12) * 400) / 4); // %, quarter-point steps
  const [points, setPoints] = useState(2);
  const [fromLoc, setFromLoc] = useState(50);
  const [locBps, setLocBps] = useState(0);
  const [bookBps, setBookBps] = useState(0);

  const r = useMemo(() => {
    const locRate = base.locRate + locBps / 1e4;
    const newInterest = amount * (rate / 100);
    const newPoints = amount * (points / 100); // one-time, earned at funding
    const drawn = amount * (fromLoc / 100);
    const newLocCost = drawn * locRate;
    const locRepricing = base.loc * (locBps / 1e4);
    const bookRepricing = base.book * (bookBps / 1e4);
    const dNi = newInterest + newPoints - newLocCost - locRepricing + bookRepricing;
    const ni = base.ni + dNi;
    const cashAfter = base.cash - (amount - drawn) + newPoints;
    const locAfter = base.loc + drawn;
    const capAfter = Math.max(0, cashAfter - base.minCash) + Math.max(0, base.locLimit - locAfter);
    return { newInterest, newPoints, newLocCost, locRepricing, bookRepricing, dNi, ni, roe: base.equity > 0 ? ni / base.equity : null, roe0: base.equity > 0 ? base.ni / base.equity : null, cashAfter, locAfter, capAfter };
  }, [amount, rate, points, fromLoc, locBps, bookBps, base]);

  const warn = [
    r.cashAfter < base.minCash && `Cash falls to ${m(r.cashAfter)}, below the ${m(base.minCash)} minimum.`,
    r.locAfter > base.locLimit && `Line of credit would be ${m(r.locAfter)}, over the ${m(base.locLimit)} limit.`,
  ].filter(Boolean) as string[];

  const steps = [
    { n: "Current net income", v: base.ni, t: true },
    { n: "New loan interest", v: r.newInterest },
    { n: "Points earned", v: r.newPoints },
    { n: "LOC cost of new loans", v: -r.newLocCost },
    ...(locBps ? [{ n: "LOC repricing", v: -r.locRepricing }] : []),
    ...(bookBps ? [{ n: "Book repricing", v: r.bookRepricing }] : []),
    { n: "Pro forma net income", v: r.ni, t: true },
  ];

  return (
    <div className="scn">
      <div className="scn-in">
        <Slider label="New loans funded" value={amount} min={0} max={10_000_000} step={100_000} onChange={setAmount} show={m(amount)} />
        <Slider label="Rate on new loans" value={rate} min={6} max={18} step={0.25} onChange={setRate} show={`${rate.toFixed(2)}%`} />
        <Slider label="Points on new loans" value={points} min={0} max={5} step={0.25} onChange={setPoints} show={`${points.toFixed(2)}%`} />
        <Slider label="Funded from the line of credit" value={fromLoc} min={0} max={100} step={5} onChange={setFromLoc} show={`${fromLoc}%`} />
        <Slider label="Line of credit rate change" value={locBps} min={-300} max={300} step={25} onChange={setLocBps} show={`${locBps >= 0 ? "+" : "−"}${Math.abs(locBps)} bps`} />
        <Slider label="Yield change on existing book" value={bookBps} min={-300} max={300} step={25} onChange={setBookBps} show={`${bookBps >= 0 ? "+" : "−"}${Math.abs(bookBps)} bps`} />
        <p className="note">Line of credit rate {pc(base.locRate, 2)} ({base.locRateActual ? "actual, trailing 12 months" : "assumed; no LOC interest recorded"}). Annual figures on trailing-12-month actuals; points count in year one.</p>
      </div>
      <div className="scn-out">
        <div className="grid k3">
          <div className="card kpi"><div className="l">Change in annual net income</div><div className="v" style={{ color: r.dNi >= 0 ? "var(--forest)" : "var(--red)" }}>{r.dNi >= 0 ? "+" : "−"}{m(Math.abs(r.dNi))}</div><div className="d">to {m(r.ni)}</div></div>
          <div className="card kpi"><div className="l">Return on equity</div><div className="v">{r.roe === null ? "—" : pc(r.roe)}</div><div className="d">from {r.roe0 === null ? "—" : pc(r.roe0)}</div></div>
          <div className="card kpi"><div className="l">Capacity left</div><div className="v">{m(r.capAfter)}</div><div className="d">Cash {m(r.cashAfter)} · LOC {pc(r.locAfter / base.locLimit, 0)} used{base.placeholders ? " (placeholder inputs)" : ""}</div></div>
        </div>
        {warn.map((w) => <div key={w} className="alert bd" style={{ marginBottom: 10 }}>{w}</div>)}
        <Fig label="Pro forma net income" spec={{ kind: "waterfall", steps }} />
      </div>
    </div>
  );
}
