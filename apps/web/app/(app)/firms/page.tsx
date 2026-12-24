"use client";
import { SlidersHorizontal } from "lucide-react";
import { useState } from "react";
import { day, useApi } from "@/lib/api";
import { api, Badge, Field, Head, Loading, Panel, Problem, useTools, WithCode } from "@/lib/ui";

const usd = (n: number) => `$${n.toFixed(2)}`;

export default function Firms() {
  const { data, error, reload } = useApi<any[]>("/support/firms"), { toast } = useTools(), [open, setOpen] = useState<any>(null);
  if (!data) return <><Head title="All firms" />{error ? <Problem>{error}</Problem> : <Loading />}</>;
  const sum = (k: string) => usd(data.reduce((n, f) => n + f[k], 0));
  return <><Head title="All firms" sub="AI use and allowance. No case, paper or person is shown here" />
    <dl className="figures">{([["Firms", data.length], ["AI cost this month", sum("spent")], ["AI cost last month", sum("before")], ["At their limit", data.filter((f) => f.spent >= f.allowance).length]] as const).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
    <Panel flush><div className="grid"><table className="tight"><thead><tr><th>Firm</th><th className="num">People</th><th className="num">Pages read</th><th className="num">Other work</th><th className="num">Last month</th><th className="num">This month</th><th className="num">Allowance</th><th><span className="hide">Actions</span></th></tr></thead>
      <tbody>{data.map((f) => <tr key={f.id}><td className="main"><b>{f.name}</b> {f.spent >= f.allowance ? <Badge tone="warn">At limit</Badge> : f.spent >= f.allowance * 0.8 && <Badge tone="info">Near limit</Badge>}{f.delete_after && <Badge>Closing</Badge>}<small>Joined {day(f.created_at)}{f.last_at ? `. Last used AI ${day(f.last_at)}` : ""}</small></td>
        <td className="num" data-l="People">{f.people}</td><td className="num" data-l="Pages read">{f.pages}</td><td className="num" data-l="Other work">{f.jobs}</td><td className="num" data-l="Last month">{usd(f.before)}</td><td className="num" data-l="This month">{usd(f.spent)}</td><td className="num" data-l="Allowance">{usd(f.allowance)}</td>
        <td className="end"><button className="icon" aria-label={`Change the allowance of ${f.name}`} title="Change allowance" onClick={() => setOpen(f)}><SlidersHorizontal size={16} /></button></td></tr>)}</tbody></table></div></Panel>
    <p className="soft">Costs are estimates in US dollars, from the prices set on the server. The bill from the AI service is what counts.</p>
    {open && <WithCode title={`AI allowance for ${open.name}`} label="Save allowance" onClose={() => setOpen(null)} extra={<Field label="US dollars a month" name="allowance" type="number" min={0} max={10000} step="0.01" defaultValue={open.allowance} required />}
      run={async (v) => { await api(`/support/firms/${open.id}`, "PATCH", { allowance: Number(v.allowance) }); await reload(); toast("Allowance saved"); }}><p>It applies at once and to every month from now on. The firm’s activity log shows that it was changed, without the amount.</p></WithCode>}
  </>;
}
