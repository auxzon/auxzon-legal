"use client";
import { SlidersHorizontal } from "lucide-react";
import { useState } from "react";
import { day, PLAN, useApi } from "@/lib/api";
import { api, Badge, Field, Head, Loading, Panel, Problem, useTools, WithCode } from "@/lib/ui";

const usd = (n: number) => `$${n.toFixed(2)}`;

const over = (f: any) => !f.support && !!f.plan_until && f.plan_until < new Date(Date.now() + 5.5 * 36e5).toISOString().slice(0, 10);

export default function Firms() {
  const { data, error, reload } = useApi<any[]>("/support/firms"), { toast } = useTools(), [open, setOpen] = useState<any>(null);
  if (!data) return <><Head title="All firms" />{error ? <Problem>{error}</Problem> : <Loading />}</>;
  const sum = (k: string) => usd(data.reduce((n, f) => n + f[k], 0));
  return <><Head title="All firms" sub="Plans and AI use. No case, paper or person is shown here" />
    <dl className="figures">{([["Firms", data.length], ["AI cost this month", sum("spent")], ["AI cost last month", sum("before")], ["On a trial", data.filter((f) => !f.support && f.plan === "trial" && !over(f)).length]] as const).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
    <Panel flush><div className="grid"><table className="tight"><thead><tr><th>Firm</th><th>Plan</th><th className="num">People</th><th className="num">Pages read</th><th className="num">Other work</th><th className="num extra">Last month</th><th className="num">This month</th><th className="num">Allowance</th><th><span className="hide">Actions</span></th></tr></thead>
      <tbody>{data.map((f) => <tr key={f.id}><td className="main"><b>{f.name}</b> {f.spent >= f.allowance ? <Badge tone="warn">At limit</Badge> : f.spent >= f.allowance * 0.8 && <Badge tone="info">Near limit</Badge>}{over(f) && <Badge tone="warn">Ended</Badge>}{f.paying === "failing" && <Badge tone="bad">Payment failed</Badge>}{f.delete_after && <Badge>Closing</Badge>}<small>Joined {day(f.created_at)}{f.last_at ? `. Last used AI ${day(f.last_at)}` : ""}</small></td>
        <td data-l="Plan"><span>{f.support ? "Our team" : PLAN[f.plan]}{!f.support && <small>{f.paying === "active" ? "Paid each month" : f.plan_until ? `${over(f) ? "Ended" : "Until"} ${day(f.plan_until)}` : "No end date"}</small>}</span></td><td className="num" data-l="People">{f.people} of {f.seats}</td><td className="num" data-l="Pages read">{f.pages}</td><td className="num" data-l="Other work">{f.jobs}</td><td className="num extra" data-l="Last month">{usd(f.before)}</td><td className="num" data-l="This month">{usd(f.spent)}</td><td className="num" data-l="Allowance">{usd(f.allowance)}</td>
        <td className="end"><button className="icon" aria-label={`Change the plan of ${f.name}`} title="Change plan" onClick={() => setOpen(f)}><SlidersHorizontal size={16} /></button></td></tr>)}</tbody></table></div></Panel>
    <p className="soft">Costs are estimates in US dollars, from the prices set on the server. The bill from the AI service is what counts.</p>
    {open && <WithCode title={`Plan for ${open.name}`} label="Save plan" onClose={() => setOpen(null)} extra={<PlanFields f={open} />}
      run={async (v) => { await api(`/support/firms/${open.id}`, "PATCH", { plan: v.plan, until: v.until || null, seats: Number(v.seats), allowance: Number(v.allowance) }); await reload(); toast("Plan saved"); }}><p>It applies at once. The firm’s activity log shows the plan, places and last day, and that the allowance changed, without the amount.</p>{open.paying && <p><b>This firm pays each month by itself.</b> A change here does not change the payment, and the next payment sets the last day again.</p>}</WithCode>}
  </>;
}

/** A starting point for each plan. Anything can be changed before saving. */
const USUAL: Record<string, [number, number]> = { trial: [5, 10], solo: [1, 10], professional: [3, 25], firm: [10, 60] };
function PlanFields({ f }: { f: any }) {
  const [plan, setPlan] = useState(f.plan), [seats, setSeats] = useState(String(f.seats)), [usd, setUsd] = useState(String(f.allowance));
  const pick = (p: string) => { setPlan(p); if (p !== f.plan) { setSeats(String(USUAL[p]![0])); setUsd(String(USUAL[p]![1])); } else { setSeats(String(f.seats)); setUsd(String(f.allowance)); } };
  return <><label className="field"><span>Plan</span><span className="select"><select name="plan" value={plan} onChange={(e) => pick(e.target.value)}>{Object.entries(PLAN).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></span></label>
    <Field label="Last day" name="until" type="date" defaultValue={f.plan_until ?? ""} optional={plan !== "trial"} hint={plan === "trial" ? undefined : "Leave empty for no end date."} />
    <Field label="People" name="seats" type="number" min={1} max={1000} value={seats} onChange={(e) => setSeats(e.target.value)} hint={Number(seats) < f.people ? `The firm has ${f.people} now. Nobody loses access, but nobody can be added.` : undefined} />
    <Field label="AI allowance in US dollars a month" name="allowance" type="number" min={0} max={10000} step="0.01" value={usd} onChange={(e) => setUsd(e.target.value)} /></>;
}
