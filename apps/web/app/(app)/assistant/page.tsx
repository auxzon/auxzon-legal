"use client";
import { CalendarCheck, FileCheck, FilePen, FileSearch, GitCompareArrows, Lightbulb, ListChecks, ListOrdered, ScanText, Send, ShieldCheck, Sparkles } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useApi } from "@/lib/api";
import { api, Empty, Head, Loading, Problem, Select, useAction, useMe } from "@/lib/ui";

const TOOLS: [string, string, typeof Send, string, string][] = [
  ["Chronology", "Dates, parties, disputes and points to check, each with its page.", ListOrdered, "chronology", ""],
  ["Plan the strategy", "Strengths, weaknesses, gaps, their arguments and questions for witnesses.", Lightbulb, "strategy", "amber"],
  ["Draft a document", "Pleadings, bail and family petitions, notices, agreements, opinions and case briefs in your format.", FilePen, "drafts", "teal"],
  ["Check a draft", "A draft written elsewhere against the papers: what differs, what is unsupported, what is left out.", FileCheck, "drafts?check=1", "teal"],
  ["Read a court order", "The next date and what must be done, for you to confirm.", CalendarCheck, "hearings", ""],
  ["Read scanned pages", "Scans and old Malayalam fonts turned into text beside the page.", ScanText, "documents", ""],
  ["Summarise papers", "What each paper is, what it says and what seems to be missing from it.", FileSearch, "documents", "teal"],
  ["Review an agreement", "Open the agreement, then Clause review: clauses to look at and what is not there.", ListChecks, "documents", "amber"],
  ["Compare two papers", "Every change of words between two versions. This works without AI.", GitCompareArrows, "documents/compare", "grey"],
  ["Write to a client", "An update in plain English or Malayalam. An advocate approves it before it goes.", Send, "updates", "teal"],
];
/** One place for all AI work. A case is chosen first, because AI only ever sees one case. */
export default function Assistant() {
  const me = useMe(), router = useRouter(), { data, error } = useApi<any[]>("/matters"), [pick, setPick] = useState(""), [text, setText] = useState(""), a = useAction(), lawyer = ["partner", "senior", "junior"].includes(me.role);
  const open = data?.filter((m) => m.status === "open") ?? [], id = pick || (open.find((m) => m.ai_allowed && m.documents && !m.sample) ?? open.find((m) => !m.sample) ?? open[0])?.id, { data: c } = useApi(id ? `/matters/${id}/questions` : null), ready = c && c.ai && c.ai_allowed && c.ready > 0;
  const why = !c ? "" : !c.ai ? "AI is not set up on this server." : !c.ai_allowed ? "AI is off for this case. A partner or senior advocate can allow it on the case’s Overview page." : !c.ready ? "No page in this case has been read yet. Add its papers first." : "";
  return <>
    <Head title="AI workspace" sub="Choose a case, then ask or start a piece of work. AI sees that case only" />
    {error && <Problem>{error}</Problem>}
    {!data ? !error && <Loading /> : !open.length ? <section className="panel"><Empty icon={Sparkles} title="No open case to work on"><p>AI works from the papers of one case at a time.</p>{lawyer && <div className="acts"><Link className="button primary" href="/cases?new=1">New case</Link></div>}</Empty></section> : <>
      <section className="asker" aria-label="Ask the papers"><form onSubmit={(e) => { e.preventDefault(); a.run(async () => { await api(`/matters/${id}/questions`, "POST", { question: text }); router.push(`/cases/${id}/ask`); }); }}>
        <h2><Sparkles size={20} aria-hidden="true" />What do you want to know from the papers?</h2>
        <textarea aria-label="Your question" rows={3} maxLength={1000} required disabled={!lawyer} value={text} placeholder="For example: When was the balance paid, and which paper shows it?" onChange={(e) => setText(e.target.value)} />
        <div className="row"><Select label="Case" value={id} onChange={(e) => setPick(e.target.value)}>{open.map((m) => <option key={m.id} value={m.id}>{m.title}{m.sample ? " (sample)" : m.case_number && `, ${m.case_number}`}</option>)}</Select><button className="primary" disabled={a.busy || !ready || !lawyer || !text.trim()}><Send size={16} />{a.busy ? "Please wait…" : "Ask"}</button></div>
        {(why || !lawyer) && <p className="note plain bar" role="status"><span>{!lawyer ? "Advocates can ask questions. You can read the answers in the case." : why}</span>{lawyer && why && c?.ai && <Link className="button slim" href={`/cases/${id}`}>Open the case</Link>}</p>}{a.note}
      </form></section>
      <ul className="cards">{TOOLS.map(([name, say, Icon, to, tile]) => <li key={name}><Link href={`/cases/${id}/${to}`}><span className={`tile ${tile}`} aria-hidden="true"><Icon size={19} /></span><span><b>{name}</b><span className="soft">{say}</span></span></Link></li>)}</ul>
      <p className="soft"><ShieldCheck size={15} aria-hidden="true" style={{ verticalAlign: "-3px", marginRight: 6 }} />Every statement names its page. AI can be wrong or miss something, so nothing is used until an advocate accepts it. For a question of law, use <Link href="/research">Legal research</Link>.</p>
    </>}
  </>;
}
