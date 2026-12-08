import Link from "next/link";
import { Card, PageHeader } from "@/components/ui";
import { SettingsNav } from "@/components/SettingsNav";
import { isDbConfigured } from "@/lib/db";
import { defaultEntity, ENTITIES, getEntity, isEntityKey, type EntityKey } from "@/lib/entities";
import { BUDGET_LINES, loadInputs, loadOwnerNames, loadSplit, OWNER_NAMES_KEY, PLACEHOLDERS, SPLIT_KEY, TAX_TREATMENTS } from "@/lib/inputs";
import { currentUser } from "@/lib/session";
import { centralToday } from "@/lib/sync/run";
import { saveInputsAction } from "./actions";

export const dynamic = "force-dynamic";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const usd = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 2 });
const cell = (n: number | null | undefined) => (n === null || n === undefined ? "" : n < 0 ? `(${usd(-n)})` : usd(n));
const pct = (f: number | null) => (f === null ? "" : String(Math.round(f * 100000) / 1000));
const when = (d: Date) => d.toLocaleDateString("en-US", { timeZone: "America/Chicago", month: "short", day: "numeric", year: "numeric" });

export default async function ManualInputs({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const user = (await currentUser())!;
  const entity: EntityKey = isEntityKey(sp.entity) ? sp.entity : defaultEntity().key;
  const ent = getEntity(entity);
  const year = Number(centralToday().slice(0, 4));

  if (!isDbConfigured()) {
    return (
      <>
        <PageHeader crumb="Settings · Manual inputs" title="Manual inputs" />
        <div className="alert bd">DATABASE_URL isn&apos;t set.</div>
      </>
    );
  }

  const v = await loadInputs(entity, year);
  const owners = entity === "resources" ? await loadOwnerNames(entity) : null;
  const split = entity === "resources" ? await loadSplit(entity) : [];
  const by = (k: string) => (v.meta[k] ? <span className="s">Updated by {v.meta[k].updatedBy}, {when(v.meta[k].updatedAt)}</span> : null);
  const ph = (on: boolean) => (on ? <span className="chip wn" style={{ marginLeft: 8 }}>placeholder</span> : null);
  const entered = [v.loc_limit, v.min_cash, v.tax_treatment, v.tax_rate, v.budget].filter((x) => x !== null).length;

  return (
    <>
      <PageHeader
        crumb="Settings · Manual inputs"
        title={`${entered} of 5 inputs entered for ${ent.short}`}
        caption="Figures QuickBooks doesn't hold: the line of credit, the minimum-cash policy, tax treatment and the budget. Until real values are entered the dashboard uses the prototype placeholders and labels them as placeholders."
      />
      <SettingsNav active="/settings/inputs" />

      {sp.notice && <div className="alert ok">{ent.short}: {sp.notice}</div>}
      {sp.error && <div className="alert bd">{ent.short}: {sp.error}</div>}

      <div className="toolbar">
        <div className="seg" role="group" aria-label="Entity">
          {ENTITIES.map((e) => (
            <Link key={e.key} href={`/settings/inputs?entity=${e.key}`} className={e.key === entity ? "on" : undefined}>{e.short}</Link>
          ))}
        </div>
        <span className="note">Pending David: which entity carries the LOC, the minimum-cash policy and each entity&apos;s tax treatment.</span>
      </div>

      <form action={saveInputsAction}>
        <input type="hidden" name="entity" value={entity} />
        <input type="hidden" name="year" value={year} />
        <fieldset disabled={!user.isAdmin} style={{ border: 0, padding: 0, margin: 0 }}>
          <div className="grid g2e">
            <Card title="Liquidity" meta="Cash & Liquidity, Balance Sheet" sourceLabel="Source" source={<><code>manual_input</code> · not in QuickBooks</>}>
              <table className="kv inputs"><tbody>
                <tr>
                  <td><label htmlFor="loc_limit">Line of credit limit</label></td>
                  <td>
                    <input id="loc_limit" name="loc_limit" className="fld num" inputMode="decimal" defaultValue={cell(v.loc_limit)} placeholder={usd(PLACEHOLDERS.loc_limit)} />
                    {ph(v.loc_limit === null)}
                    <span className="s">LOC utilization = LOC balance ÷ this limit. Leave blank if this entity has no LOC.</span>{by("loc_limit")}
                  </td>
                </tr>
                <tr>
                  <td><label htmlFor="loc_rate">Line of credit rate</label></td>
                  <td>
                    <input id="loc_rate" name="loc_rate" className="fld num" inputMode="decimal" defaultValue={pct(v.loc_rate)} placeholder="e.g. 8.5" /> <span className="muted">%</span>
                    <span className="s">Optional. Used for cost-of-funds projections.</span>{by("loc_rate")}
                  </td>
                </tr>
                <tr>
                  <td><label htmlFor="min_cash">Minimum cash</label></td>
                  <td>
                    <input id="min_cash" name="min_cash" className="fld num" inputMode="decimal" defaultValue={cell(v.min_cash)} placeholder={usd(PLACEHOLDERS.min_cash)} />
                    {ph(v.min_cash === null)}
                    <span className="s">Cash below this is flagged on Overview and Cash &amp; Liquidity.</span>{by("min_cash")}
                  </td>
                </tr>
              </tbody></table>
            </Card>

            <Card title="Tax" meta="Tax & Owners" sourceLabel="Source" source={<><code>manual_input</code> · not in QuickBooks</>}>
              <table className="kv inputs"><tbody>
                <tr>
                  <td><label htmlFor="tax_treatment">Tax treatment</label></td>
                  <td>
                    <select id="tax_treatment" name="tax_treatment" className="fld" defaultValue={v.tax_treatment ?? ""}>
                      <option value="">Not set (pending David)</option>
                      {TAX_TREATMENTS.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
                    </select>
                    {by("tax_treatment")}
                  </td>
                </tr>
                <tr>
                  <td><label htmlFor="tax_rate">Blended tax rate</label></td>
                  <td>
                    <input id="tax_rate" name="tax_rate" className="fld num" inputMode="decimal" defaultValue={pct(v.tax_rate)} placeholder="e.g. 21" /> <span className="muted">%</span>
                    <span className="s">Estimated tax = YTD net income × this rate, always labeled as an estimate. Blank shows no estimate.</span>{by("tax_rate")}
                  </td>
                </tr>
              </tbody></table>
            </Card>
          </div>

          {owners !== null ? (
            <Card title="Owners" meta="Owner Comp tab" sourceLabel="Source" source={<><code>manual_input</code> · matched to payroll check names in the GeneralLedger</>}>
              <table className="kv inputs"><tbody>
                <tr>
                  <td><label htmlFor="owner_names">Owners on payroll</label></td>
                  <td>
                    <textarea id="owner_names" name="owner_names" className="fld" rows={3} style={{ width: 320 }} defaultValue={owners.join("\n")} placeholder="One name per line, exactly as on payroll checks" />
                    <span className="s">Their wages are added back to net income on the Owner Comp tab, and the total is split evenly between them.</span>{by(OWNER_NAMES_KEY)}
                  </td>
                </tr>
                <tr>
                  <td><label htmlFor="reimbursement_split">Personal expense reimbursement</label></td>
                  <td>
                    <textarea id="reimbursement_split" name="reimbursement_split" className="fld" rows={4} style={{ width: 320 }} defaultValue={split.map((l) => `${l.account}: ${usd(l.amount)}`).join("\n")} placeholder={"Account: amount, one per line\nVehicle: 1,000"} />
                    <span className="s">A transaction split exactly into these expense accounts and amounts counts as a reimbursement and is added back. Use the account name as in QuickBooks.</span>{by(SPLIT_KEY)}
                  </td>
                </tr>
              </tbody></table>
            </Card>
          ) : null}

          <Card title={`${year} budget`} meta={v.budget ? "Overview · budget vs actual" : "No budget entered: Overview shows an empty state"} sourceLabel="Source" source={<><code>manual_input</code> · no budget in QuickBooks</>}>
            <div style={{ overflowX: "auto" }}>
              <table className="budget">
                <thead><tr><th>Line</th>{MONTHS.map((m) => <th key={m}>{m}</th>)}<th>Year</th></tr></thead>
                <tbody>
                  {BUDGET_LINES.map((l) => {
                    const vals = v.budget?.[l.key] ?? Array(12).fill(null);
                    const total = vals.some((x) => x !== null) ? vals.reduce((s: number, x) => s + (x ?? 0), 0) : null;
                    return (
                      <tr key={l.key}>
                        <td>{l.label}</td>
                        {MONTHS.map((m, i) => (
                          <td key={m}>
                            <input name={`b:${l.key}:${i}`} className="fld num" inputMode="decimal" defaultValue={cell(vals[i])} aria-label={`${l.label}, ${m} ${year}`} />
                          </td>
                        ))}
                        <td className="tot">{total === null ? "—" : cell(total)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <p className="note" style={{ marginBottom: 0 }}>Whole dollars; 750k and 1.2m work too. Net income may be negative, as (12,000) or -12000. Clear every cell to remove the budget.{v.meta.budget ? ` Last updated by ${v.meta.budget.updatedBy}, ${when(v.meta.budget.updatedAt)}.` : ""}</p>
          </Card>
        </fieldset>

        {user.isAdmin ? (
          <div className="savebar">
            <span className="note">Saved per entity. Blank fields fall back to the labeled placeholders.</span>
            <button className="btn primary">Save inputs</button>
          </div>
        ) : (
          <p className="note">Only admins can change these values.</p>
        )}
      </form>
    </>
  );
}
