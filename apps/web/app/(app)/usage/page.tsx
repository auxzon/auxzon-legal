"use client";
import { day, PLAN, plural, size, useApi } from "@/lib/api";
import Link from "next/link";
import { Bill, Billing } from "@/lib/billing";
import { Badge, Head, Loading, Panel, Problem } from "@/lib/ui";

const KINDS = [["transcribe", "Pages read"], ["chronology", "Chronologies"], ["answer", "Questions"], ["draft", "Drafts"], ["order", "Orders read"], ["update notes", "Client messages and notes"], ["summary clauses check", "Paper reviews"], ["strategy", "Strategies"], ["research", "Law questions"], ["digest", "Judgment summaries"], ["translate", "Pages translated"], ["dictate", "Dictations"]] as const;
const gb = (n: number) => (n < 1e9 ? size(n) : `${(+(n / 1e9).toFixed(1)).toLocaleString("en-IN")} GB`);
const name = (m: string) => new Date(m + "T00:00:00Z").toLocaleDateString("en-IN", { month: "long", year: "numeric", timeZone: "UTC" });

export default function Usage() {
  const { data: u, error, reload } = useApi("/usage"), bill = useApi<Bill>("/billing"), b = bill.data;
  if (!u || (!b && !bill.error)) return <><Head title="Plan and usage" />{error ? <Problem>{error}</Problem> : <Loading />}</>;
  const over = u.percent >= 100;
  return <><Head title="Plan and usage" sub="Your firm’s plan and what it has asked AI to do. Only partners see this page" />{bill.error && <Problem>{bill.error}</Problem>}{b?.test && <p className="note warnish">Payments are being tested. No real money moves, and the invoices are not real.</p>}{!u.ai && <p className="note plain">AI is not set up on this server.</p>}
    {!u.plan.support && <Panel title="Your plan" flush><ul className="list set">
      <li><span><b>{PLAN[u.plan.plan]}</b><small>{u.plan.ended ? `Ended after ${day(u.plan.until)}. You can still open, download and delete everything, and keep hearing dates up to date.` : u.plan.renews ? "Goes on by itself until you cancel." : u.plan.until ? `Works until the end of ${day(u.plan.until)}. After that your cases and papers stay available, and new work stops.` : "No end date."}{b?.on ? "" : " Contact Auxzon to change it."}</small></span><Badge tone={u.plan.ended ? "warn" : "good"}>{u.plan.ended ? "Ended" : "Active"}</Badge></li>
      <li><span><b>{u.plan.people + u.plan.invited} of {plural(u.plan.seats, "place")} used</b><small>{plural(u.plan.people, "person", "people")} with access{u.plan.invited ? ` and ${plural(u.plan.invited, "open invitation")}` : ""}.</small></span><Link className="button" href="/team">Team</Link></li>
      {u.storage && <li><span><b>{gb(u.storage.used)} of {gb(u.storage.most)} of storage used</b><small>Counts every paper and library file of your firm. When it is full, no more papers can be added. Everything else goes on.</small></span>{u.storage.used >= u.storage.most * 0.9 && <Badge tone="warn">Nearly full</Badge>}</li>}
    </ul></Panel>}
    {b?.on && !u.plan.support && (u.plan.until || b.now) && <Billing b={b} ended={u.plan.ended} trial={u.plan.plan === "trial"} reload={() => Promise.all([bill.reload(), reload()])} />}
    <Panel title="This month’s AI allowance"><div className="gauge"><p><b>{u.percent}% used</b><span className="soft">{name(u.months[0].month)}</span></p>
      <div className={over ? "meter full" : u.percent >= 80 ? "meter near" : "meter"} role="meter" aria-label="Allowance used" aria-valuemin={0} aria-valuemax={100} aria-valuenow={u.percent}><i style={{ width: `${u.percent}%` }} /></div>
      <p className="soft">{over ? "AI work has stopped until next month. Contact Auxzon if you need more before then." : "When it is used up, AI work stops until next month. Partners get an email at 80% and when it is gone."} Papers, search, hearings, tasks and existing drafts are not affected.</p>
      <p className="soft">Long papers use more of the allowance than short ones, so the numbers below do not add up to a fixed share.</p></div></Panel>
    <Panel title="AI work by month" flush><div className="grid"><table className="tight wraps"><thead><tr><th>Month</th>{KINDS.map(([k, l]) => <th key={k} className="num">{l}</th>)}</tr></thead>
      <tbody>{u.months.map((m: any) => <tr key={m.month}><td className="main">{name(m.month)}</td>{KINDS.map(([k, l]) => <td key={k} className="num" data-l={l}>{k.split(" ").reduce((n, x) => n + m[x], 0)}</td>)}</tr>)}</tbody></table></div></Panel>
  </>;
}
