"use client";
import { ScrollText, ShieldCheck } from "lucide-react";
import { useState } from "react";
import { PLAN, day, plural, useApi } from "@/lib/api";
import { SAY } from "@/lib/said";
import { api, Empty, Head, Loading, Problem, useAction } from "@/lib/ui";

const time = (v: string) => new Date(v).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }), date = (v: string) => new Date(v).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
export default function Activity() {
  const { data, error } = useApi<any[]>("/activity"), [more, setMore] = useState<any[]>([]), [end, setEnd] = useState(false), [ok, setOk] = useState<{ bad: boolean; say: string }>(), a = useAction();
  const all = [...(data ?? []), ...more], what = (e: any) => e.detail.filename ?? e.detail.email ?? e.detail.name ?? e.detail.title ?? e.detail.number, days = [...new Set(all.map((e) => date(e.at)))];
  const pages = (e: any) => e.detail.decision ? `No conflict, because: ${e.detail.decision}` : e.action === "conflict.checked" ? (e.detail.found || e.detail.hidden ? `${plural(e.detail.found, "match", "matches")}${e.detail.hidden ? ", and one in a case they cannot open" : ""}` : "No match") : e.action.startsWith("hearing.") ? `${day(e.detail.date)}${e.detail.was ? `, was ${day(e.detail.was)}` : ""}` : e.detail.hours ? `For ${plural(e.detail.hours, "hour")}` : e.detail.unverified ? `${plural(e.detail.unverified, "cited judgment")} not verified` : e.action === "billing.started" ? PLAN[e.detail.plan] : e.detail.invoice ? `Invoice ${e.detail.invoice}` : e.action === "plan.changed" ? `${PLAN[e.detail.plan]}, ${plural(e.detail.seats, "person", "people")}, ${e.detail.until ? `until ${day(e.detail.until)}` : "no end date"}` : e.action === "ai.allowance" ? ({ raised: "Raised", lowered: "Lowered" } as Record<string, string>)[e.detail.change] ?? "No change" : e.action === "firm.retention" ? (e.detail.years ? `For ${plural(e.detail.years, "year")} after closing` : "No period") : e.detail.entries ? `${plural(e.detail.entries, "accepted entry", "accepted entries")}${e.detail.papers.length ? ` and all of: ${e.detail.papers.join(", ")}` : ""}` : e.detail.version ? `Version ${e.detail.version}` : e.detail.papers ? `${plural(e.detail.count, "page")} from: ${e.detail.papers.join(", ")}` : e.detail.page ? `Page ${e.detail.page}` : e.detail.pages && `${plural(e.detail.pages.length, "page")}: ${e.detail.pages.slice(0, 20).join(", ")}${e.detail.pages.length > 20 ? "…" : ""}`;
  return <>
    <Head title="Activity log" sub="Who did what in your firm. Restricted cases you are not on are left out."><button disabled={a.busy} onClick={() => a.run(async () => { const r = await api("/activity/check"); setOk(r.brokenAt ? { bad: true, say: `Entry ${r.brokenAt} was changed, or one before it was removed. Contact support.` } : { bad: false, say: "Checked. No entry has been altered." }); })}><ShieldCheck size={17} />Check for tampering</button></Head>
    {ok && <p className={ok.bad ? "note bad" : "note"} role="status">{ok.say}</p>}{a.note}{error && <Problem>{error}</Problem>}
    {!data ? !error && <Loading rows={8} /> : !all.length ? <section className="panel"><Empty icon={ScrollText} title="Nothing yet" /></section> : <div className="grid"><table className="log"><thead><tr><th>Time</th><th>What happened</th><th>Case</th><th>From</th></tr></thead>
      {days.map((d) => <tbody key={d}><tr className="day"><th colSpan={4} scope="rowgroup">{d}</th></tr>{all.filter((e) => date(e.at) === d).map((e) => <tr key={e.id}>
        <td data-l="Time" className="when">{time(e.at)}</td><td className="main"><span><b>{e.person ?? (e.action.startsWith("billing.") ? "The payment company" : e.detail.support ? `${e.detail.support} (Auxzon support)` : "Someone")}</b> {SAY[e.action] ?? e.action}{what(e) && <>: {what(e)}</>}</span>{pages(e) && <small>{pages(e)}</small>}</td>
        <td data-l="Case">{e.matter}</td><td data-l="From" className="when">{e.ip}</td></tr>)}</tbody>)}</table></div>}
    {all.length >= 100 && !end && <p className="center"><button disabled={a.busy} onClick={() => a.run(async () => { const n = await api("/activity?before=" + all.at(-1).id); setMore([...more, ...n]); setEnd(n.length < 100); })}>Show older</button></p>}
  </>;
}
