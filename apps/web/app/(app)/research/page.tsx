"use client";
import { BookMarked, Copy, NotebookPen, RotateCcw, Scale, Send, ShieldCheck, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { day, plural, Tone, useApi, working } from "@/lib/api";
import { EntryDialog } from "@/lib/knowledge";
import { about, Held } from "@/lib/library";
import { api, Badge, Empty, Head, Loading, Menu, Panel, Problem, useAction, useMe, useTools } from "@/lib/ui";

interface Passage { doc: string; page: number; quote: string; title: string; line: string; later: string; checked: boolean; check: "found" | "ai" | "missing" | "gone" }
interface Line { kind: "law" | "view" | "lead" | "none"; text: string; judgments: string[]; sources: Passage[] }
interface Question { id: string; question: string; at: string; status: "queued" | "running" | "done" | "failed"; message: string; read: number; total: number; old: boolean; lines: Line[] | null }
const there = (s: Passage) => s.check === "found" || s.check === "ai", solid = (l: Line) => l.sources.some((s) => there(s) && s.checked);
/** The three labels never mix: words of a checked file, the AI's own reasoning, and everything still to be looked up. */
const tag = (s: Passage, kind: Line["kind"]): [Tone, string, string] => (s.check === "gone" ? ["plain", "No longer in the library", "The file was deleted, or it has to be checked again."] : s.check === "missing" ? ["bad", "Passage not found", "These words are not on the page. Do not rely on this."] : kind !== "law" ? ["plain", "Mentioned here", "This page only mentions it. Look it up before you rely on it."] : s.checked ? ["good", "Verified authority", "These words are on this page of a file that an advocate compared with its source."] : ["warn", "Unverified lead", "Nobody has compared this file with its source yet."]);
const plain = (q: Question) => q.lines!.map((l) => `${l.kind === "view" ? "AI analysis: " : l.kind === "none" ? "Not in the library: " : l.kind === "law" && solid(l) ? "" : "Unverified lead: "}${l.text}${l.sources.filter(there).map((s) => `\n  “${s.quote}” (${s.title}${s.line && `. ${s.line}`}, page ${s.page}${s.checked ? "" : ", file not checked"})`).join("")}`).join("\n\n");

export default function Research() {
  const me = useMe(), router = useRouter(), { toast, confirm } = useTools(), { data: d, error, reload } = useApi<{ ai: boolean; files: number; ready: number; unread: number; more: boolean; questions: Question[] }>("/research"), a = useAction(), [text, setText] = useState(""), [note, setNote] = useState<Question | null>(null), lawyer = ["partner", "senior", "junior"].includes(me.role), list = d?.questions ?? [], waiting = list.some((q) => working(q as any));
  useEffect(() => { if (!waiting) return; const t = setInterval(reload, 2000); return () => clearInterval(t); }, [waiting, reload]);
  const send = async (sure = false): Promise<void> => {
    const r = await api("/research", "POST", { question: text, sure });
    if (r.names) return confirm({ title: "This question names someone from your cases", safe: true, action: "Ask it as it is", body: <>It has <b>{r.names.join(", ")}</b>. A question of law rarely needs a name, and the question goes to the outside AI service. Cancel to take the name out.</>, run: () => send(true) });
    setText(""); await reload();
  };
  return <>
    <Head title="Legal research" sub="Ask a question of law. The answer comes only from the judgments and Acts in your firm’s library"><Link className="button" href="/library"><BookMarked size={16} />Judgments and Acts</Link></Head>
    {error && !d && <Problem>{error}</Problem>}
    {!d ? !error && <Loading /> : !lawyer ? <section className="panel"><Empty icon={Scale} title="Advocates can ask questions of law"><p>You can read the judgments and Acts in the library.</p></Empty></section> : <>
      {!d.ai && <p className="note plain">AI is not set up on this server. You can still search the library by words.</p>}
      {d.ready ? <section className="asker" aria-label="Ask a question of law"><form onSubmit={(e) => { e.preventDefault(); a.run(() => send()); }}>
        <h2><Scale size={20} aria-hidden="true" />What is the question of law?</h2>
        <textarea aria-label="Your question" rows={3} maxLength={1500} required minLength={8} disabled={!d.ai} value={text} placeholder="For example: Is time of the essence in an agreement to sell land, and what must the buyer plead?" onChange={(e) => setText(e.target.value)} />
        <div className="row"><p className="soft">Looks in {plural(d.ready, "page")} of {plural(d.files, "file")}.{d.unread > 0 && ` ${plural(d.unread, "scanned page")} not read yet ${d.unread === 1 ? "is" : "are"} left out.`} The question and the pages go to the outside AI service. Leave out clients’ names.</p><button className="primary" disabled={a.busy || !d.ai || !text.trim()}><Send size={16} />{a.busy ? "Please wait…" : "Ask"}</button></div>{a.note}
      </form></section> : <section className="panel"><Empty icon={BookMarked} title="The library has nothing to answer from yet"><p>Add the judgments and Acts your firm relies on. Research answers come from them and from nothing else.</p><Link className="button primary" href="/library">Open the library</Link></Empty></section>}
      {!!list.length && <Panel flush title="Your questions" note="Only you see these"><ul>{list.map((q) => { const busy = working(q as any); return <li key={q.id} className="entry law"><div>
        <h2>{q.question}</h2><p className="line soft">{day(q.at)}{busy && <Badge tone="info" busy>{q.lines ? "Answering again" : "Answering"}</Badge>}{q.old && !busy && <Badge tone="warn">Files were added since</Badge>}</p>
        {q.status === "failed" && <p className="bad-line" role="status">{q.lines ? "The new attempt failed" : "Not answered"}. {q.message}</p>}
        {q.lines && <ul className="answer">{q.lines.map((l, i) => <li key={i} className={l.kind}>
          {l.kind === "view" ? <Badge tone="info">AI analysis</Badge> : l.kind === "none" ? <Badge>Not in the library</Badge> : (l.kind === "lead" || !l.sources.some(there)) && <Badge tone="warn">Unverified lead</Badge>}
          <p>{l.text}</p>{l.kind === "law" && !l.sources.some(there) && <p className="soft">No passage in the library was found for this. Do not rely on it.</p>}
          {!!l.sources.length && <ul className="passages">{l.sources.map((s, n) => { const [tone, label, say] = tag(s, l.kind); return <li key={n}><blockquote>{s.quote}</blockquote><p className="from">{s.check === "gone" ? <span>{s.title}, page {s.page}</span> : <Link href={`/library/${s.doc}?page=${s.page}&from=${q.id}.${i}.${n}`}>{s.title}, page {s.page}</Link>}{about(s) && <span className="soft">{about(s)}</span>}</p>{s.later && <p className="bad-line"><b>Note by the firm:</b> {s.later}</p>}
            <p className="from"><Badge tone={tone}><span title={say}>{label}</span></Badge>{s.check === "ai" && <Badge tone="info"><span title="Compare them with the picture of the page.">Page read by AI</span></Badge>}{there(s) && <button className="quiet" onClick={() => a.run(async () => { await navigator.clipboard.writeText(`“${s.quote}” (${s.title}${s.line && `. ${s.line}`}, page ${s.page})`); toast("Passage copied"); })}><Copy size={14} />Copy</button>}</p></li>; })}</ul>}
          {!!l.judgments.length && l.kind !== "law" && <p className="src"><Held cites={l.judgments} /></p>}</li>)}</ul>}
        {q.lines && q.status === "done" && q.message && <p className="soft">{q.message}</p>}
        {q.lines && q.read < q.total && <p className="soft small">A word search chose {q.read} of {plural(q.total, "page")} for this answer. The other pages were not read.</p>}
      </div>{!busy && <span className="review"><Menu label={`Actions for: ${q.question}`} items={[...(q.lines ? [{ label: "Save as a research note", icon: NotebookPen, run: () => setNote(q) }] : []), ...(d.ai ? [{ label: "Ask again", icon: RotateCcw, run: () => a.run(async () => { await api(`/research/${q.id}/again`, "POST"); await reload(); }) }] : []),
        { label: "Delete", icon: Trash2, danger: true, run: () => confirm({ title: "Delete this question?", body: "The question and its answer will be deleted.", action: "Delete", run: async () => { await api(`/research/${q.id}`, "DELETE"); await reload(); toast("Question deleted"); } }) }]} /></span>}</li>; })}</ul></Panel>}
      {d.more && <p className="center soft">Only your newest 100 questions are shown.</p>}
      {d.ready > 0 && <p className="soft"><ShieldCheck size={15} aria-hidden="true" style={{ verticalAlign: "-3px", marginRight: 6 }} />AI writes the sentences and can be wrong or miss a decision. The passages are the authority. Read each one in its place, and check whether it was later overruled, before you rely on it.</p>}
    </>}
    {note && <EntryDialog start={{ kind: "note", title: note.question.slice(0, 160), source: "Legal research, answered from the firm’s library", text: plain(note) }} onClose={(id) => { setNote(null); if (id) { toast("Saved to the knowledge base"); router.push(`/knowledge/${id}`); } }} />}
  </>;
}
