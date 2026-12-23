"use client";
import { ScrollText, ShieldCheck } from "lucide-react";
import { useState } from "react";
import { plural, useApi } from "@/lib/api";
import { api, Empty, Head, Loading, Problem, useAction } from "@/lib/ui";

const SAY: Record<string, string> = { login: "signed in", "login.failed": "had a failed sign-in", "login.code_failed": "entered a wrong two-step code", logout: "signed out", "logout.everywhere": "signed out everywhere", "password.reset": "reset their password", "two_step.set_up": "set up two-step sign-in", "two_step.reset": "reset someone's two-step sign-in", "firm.created": "opened the firm's account", "team.invited": "invited someone", "team.invite_cancelled": "cancelled an invitation", "team.joined": "joined the team", "team.changed": "changed someone's role or access", "case.created": "created a case", "case.changed": "changed a case", "case.person_added": "gave someone access", "case.person_removed": "ended someone's access", "document.added": "added a document", "document.opened": "opened a document", "document.changed": "changed a document's details", "document.deleted": "deleted a document", "page.viewed": "read a page of", "page.corrected": "corrected a page of", "ai.pages_sent": "had AI read", "ai.case_sent": "sent a case to AI for a chronology", "ai.question_sent": "sent pages to AI to answer a question", "question.asked": "asked a question about the case", "question.deleted": "deleted a question", "case.searched": "searched the papers", "chronology.viewed": "read the chronology", "chronology.added": "added to the chronology", "chronology.reviewed": "reviewed a chronology entry", "chronology.exported": "exported the chronology" };
const time = (v: string) => new Date(v).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }), date = (v: string) => new Date(v).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
export default function Activity() {
  const { data, error } = useApi<any[]>("/activity"), [more, setMore] = useState<any[]>([]), [end, setEnd] = useState(false), [ok, setOk] = useState<{ bad: boolean; say: string }>(), a = useAction();
  const all = [...(data ?? []), ...more], what = (e: any) => e.detail.filename ?? e.detail.email ?? e.detail.name ?? e.detail.title, days = [...new Set(all.map((e) => date(e.at)))];
  const pages = (e: any) => e.detail.papers ? `${plural(e.detail.count, "page")} from: ${e.detail.papers.join(", ")}` : e.detail.page ? `Page ${e.detail.page}` : e.detail.pages && `${plural(e.detail.pages.length, "page")}: ${e.detail.pages.slice(0, 20).join(", ")}${e.detail.pages.length > 20 ? "…" : ""}`;
  return <>
    <Head title="Activity log" sub="Who did what in your firm. Restricted cases you are not on are left out."><button disabled={a.busy} onClick={() => a.run(async () => { const r = await api("/activity/check"); setOk(r.brokenAt ? { bad: true, say: `Entry ${r.brokenAt} was changed, or one before it was removed. Contact support.` } : { bad: false, say: "Checked. No entry has been altered." }); })}><ShieldCheck size={17} />Check for tampering</button></Head>
    {ok && <p className={ok.bad ? "note bad" : "note"} role="status">{ok.say}</p>}{a.note}{error && <Problem>{error}</Problem>}
    {!data ? !error && <Loading rows={8} /> : !all.length ? <section className="panel"><Empty icon={ScrollText} title="Nothing yet" /></section> : <div className="grid"><table className="log"><thead><tr><th>Time</th><th>What happened</th><th>Case</th><th>From</th></tr></thead>
      {days.map((d) => <tbody key={d}><tr className="day"><th colSpan={4} scope="rowgroup">{d}</th></tr>{all.filter((e) => date(e.at) === d).map((e) => <tr key={e.id}>
        <td data-l="Time" className="when">{time(e.at)}</td><td className="main"><span><b>{e.person ?? "Someone"}</b> {SAY[e.action] ?? e.action}{what(e) && <>: {what(e)}</>}</span>{pages(e) && <small>{pages(e)}</small>}</td>
        <td data-l="Case">{e.matter}</td><td data-l="From" className="when">{e.ip}</td></tr>)}</tbody>)}</table></div>}
    {all.length >= 100 && !end && <p className="center"><button disabled={a.busy} onClick={() => a.run(async () => { const n = await api("/activity?before=" + all.at(-1).id); setMore([...more, ...n]); setEnd(n.length < 100); })}>Show older</button></p>}
  </>;
}
