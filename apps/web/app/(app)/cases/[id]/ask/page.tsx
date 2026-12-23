"use client";
import { MessageSquareText, RotateCcw, Send, Trash2 } from "lucide-react";
import { useParams } from "next/navigation";
import { FormEvent, useEffect, useState } from "react";
import { day, plural, useApi, working } from "@/lib/api";
import { Source, Sources } from "@/lib/sources";
import { api, Badge, CaseTabs, Empty, Head, Loading, Menu, Panel, Problem, useAction, useMe, useTools } from "@/lib/ui";

interface Question { id: string; question: string; by: string; mine: boolean; at: string; status: "queued" | "running" | "done" | "failed"; message: string; withdrawn: boolean; read: number; total: number; old: boolean; lines: { kind: "fact" | "none"; text: string; sources: Source[] }[] | null }

export default function Ask() {
  const { id } = useParams<{ id: string }>(), me = useMe(), { toast, confirm } = useTools(), { data: c, error, reload } = useApi(`/matters/${id}/questions`), a = useAction(), [text, setText] = useState("");
  const lead = me.role === "partner" || me.role === "senior", lawyer = lead || me.role === "junior", list: Question[] = c?.questions ?? [], waiting = list.some((q) => working(q as any));
  useEffect(() => { if (!waiting) return; const t = setInterval(reload, 2000); return () => clearInterval(t); }, [waiting, reload]);
  if (error && !c) return <Problem>{error === "Not found." ? "This case does not exist, or you are not assigned to it." : error}</Problem>;
  if (!c) return <Loading />;
  const base = `/matters/${id}/questions`, can = lawyer && c.ai && c.ai_allowed;
  const ask = (e: FormEvent) => { e.preventDefault(); a.run(async () => { await api(base, "POST", { question: text }); setText(""); await reload(); }); };
  return <>
    <Head title={c.title} crumbs={[["/cases", "Cases"]]} sub={[c.case_number, c.court].filter(Boolean).join(", ")} />
    <CaseTabs id={id} />
    {!c.ai ? <p className="note plain">AI is not set up on this server.</p> : !c.ai_allowed ? <p className="note plain">AI is off for this case. A partner or senior advocate can allow it on the Documents page.</p> : !lawyer && <p className="note plain">You can read the answers here. Advocates can ask new questions.</p>}
    {can && <section className="panel"><form className="body ask" onSubmit={ask}><label htmlFor="ask">Ask about this case</label>
      <textarea id="ask" rows={2} maxLength={1000} required value={text} placeholder="For example: When was the mortgage released?" onChange={(e) => setText(e.target.value)} />
      <div><p className="soft">Answered only from this case, from {plural(c.ready, "page")}{c.unread > 0 && `. ${plural(c.unread, "page")} not read yet ${c.unread === 1 ? "is" : "are"} left out`}{c.kept > 0 && `. ${plural(c.kept, "paper")} kept from AI ${c.kept === 1 ? "is" : "are"} left out`}. The question and the pages go to the outside AI service. Each question stands on its own.</p>
        <button className="primary" disabled={a.busy || !c.ready || !text.trim()}><Send size={16} />{a.busy ? "Please wait…" : "Ask"}</button></div></form></section>}
    {a.note}
    {!list.length ? <Panel><Empty icon={MessageSquareText} title="No questions yet"><p>Questions and answers are kept here for the people on this case.</p></Empty></Panel>
      : <Panel flush><ul>{list.map((q) => { const busy = working(q as any), again = can && !busy, unsure = q.lines?.some((l) => l.kind === "fact" && !l.sources.some((s) => s.check !== "missing")); return <li key={q.id} className="entry"><div>
        <h3>{q.question}</h3><p className="line soft">{q.by}, {day(q.at)}{busy && <Badge tone="info" busy>{q.lines ? "Answering again" : "Answering"}</Badge>}{q.old && !busy && <Badge tone="warn">Papers changed since</Badge>}{unsure && <Badge tone="bad">Has an unsupported statement</Badge>}</p>
        {q.status === "failed" && <p className="bad-line" role="status">{q.lines ? "The new attempt failed" : "Not answered"}. {q.message}</p>}
        {q.withdrawn && !busy && <p className="soft">The answer was removed because a paper it rested on, or may have rested on, was deleted.{can && " You can ask again."}</p>}
        {q.lines && <ul className="answer">{q.lines.map((l, i) => <li key={i} className={l.kind}>{l.kind === "none" && <Badge>Not in the papers</Badge>}<p>{l.text}</p>{l.kind === "fact" && <Sources id={id} list={l.sources} />}</li>)}</ul>}
        {q.lines && q.status === "done" && q.message && <p className="soft">{q.message}</p>}
        {q.lines && q.read < q.total && <p className="soft small">A search chose {q.read} of {plural(q.total, "page")} for this answer. The other pages were not read.</p>}
      </div>{(again || q.mine || lead) && <span className="review"><Menu label={`Actions for: ${q.question}`} items={[...(again ? [{ label: "Ask again", icon: RotateCcw, run: () => a.run(async () => { await api(`${base}/${q.id}/again`, "POST"); await reload(); }) }] : []),
        ...(q.mine || lead ? [{ label: "Delete", icon: Trash2, danger: true, run: () => confirm({ title: "Delete this question?", body: "The question and its answer will be deleted for everyone on this case.", action: "Delete", run: async () => { await api(`${base}/${q.id}`, "DELETE"); await reload(); toast("Question deleted"); } }) }] : [])]} /></span>}</li>; })}</ul></Panel>}
    {c.more && <p className="center soft">Only the newest 100 questions are shown.</p>}
  </>;
}
