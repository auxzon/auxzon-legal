"use client";
import { BadgeCheck, RotateCcw, Sparkles, Trash2 } from "lucide-react";
import Link from "next/link";
import { useEffect } from "react";
import { day, Job, plural, useApi, working } from "./api";
import { api, Badge, Menu, Panel, Problem, useAction, useMe, useTools } from "./ui";

interface Line { k: string; text: string; sources: { page: number; quote: string; check: "found" | "ai" | "missing" }[] }
interface Made { at: string; by: string; unread: number; checker: string | null; checked_at: string | null; lines: Line[] }
const PARTS = [["about", "What it is"], ["fact", "Facts"], ["issue", "Questions before the court"], ["held", "What the court decided"], ["reason", "Reasons"], ["result", "Order"], ["cites", "Judgments and provisions it deals with"]] as const;

/** AI's summary of one judgment. It is a way into the judgment, and never takes its place. */
export function Digest({ item, ai, ready }: { item: string; ai: boolean; ready: boolean }) {
  const base = `/library/${item}/summary`, me = useMe(), { toast, confirm } = useTools(), a = useAction(), { data: d, error, reload } = useApi<{ job: Job | null; made: Made | null }>(base), busy = working(d?.job), lawyer = !me.supportUntil && ["partner", "senior", "junior"].includes(me.role), m = d?.made;
  useEffect(() => { if (!busy) return; const t = setInterval(reload, 1500); return () => clearInterval(t); }, [busy, reload]);
  if (!d) return error ? <Problem>{error}</Problem> : null; if (!m && !busy && !(lawyer && ai && ready)) return null;
  const make = () => confirm({ title: m ? "Summarise it again?" : "Summarise this judgment with AI?", safe: true, action: "Send to AI", body: <>The text of this judgment will be sent to the outside AI service. Nothing from your cases is sent.{m && " The new summary replaces this one."}</>, run: async () => { await api(base, "POST"); await reload(); } });
  const check = () => confirm({ title: "Mark this summary as checked?", safe: true, action: "Mark as checked", body: "Do this only if you have read the judgment and the summary agrees with it. Your name is shown to the firm.", run: async () => { try { await api(`${base}/checked`, "POST", { at: m!.at }); toast("Marked as checked"); } finally { await reload(); } } });
  return <Panel title="Summary" note={m ? <>Made by AI for {m.by}, {day(m.at)}. Read the judgment before you rely on it</> : "What it decided and why, with the page for each point"} action={lawyer && (m ? <span className="acts">{!m.checker && !busy && <button onClick={check}><BadgeCheck size={16} />Mark summary as checked</button>}<Menu label="Actions for this summary" items={[...(ai ? [{ label: "Summarise again", icon: RotateCcw, run: make }] : []), { label: "Delete", icon: Trash2, danger: true, run: () => confirm({ title: "Delete this summary?", body: "Only the summary is deleted. The judgment stays.", action: "Delete summary", run: async () => { await api(base, "DELETE"); await reload(); toast("Summary deleted"); } }) }]} /></span> : !busy && <button className="ai" disabled={a.busy} onClick={make}><Sparkles size={16} />Summarise with AI</button>)}>
    {a.note}{busy && <p className="note info" role="status">AI is summarising this judgment. You can leave this page.</p>}{!busy && d.job?.status === "failed" && <Problem>{d.job.message}</Problem>}
    {m && <><p className="tags">{m.checker ? <Badge tone="good">Checked by {m.checker}, {day(m.checked_at!)}</Badge> : <Badge tone="warn">Not checked by an advocate</Badge>}</p>{m.unread > 0 && <p className="note warnish">{plural(m.unread, "page")} had not been read when this was made. Read {m.unread === 1 ? "it" : "them"} and summarise again.</p>}
      <dl className="reading">{PARTS.map(([k, l]) => { const own = m.lines.map((x, i) => ({ ...x, i })).filter((x) => x.k === k); return own.length ? <div key={k}><dt>{l}</dt><dd>{own.map((x) => <div key={x.i} className="dir"><p>{x.text}</p><ul className="src">{x.sources.map((s, j) => <li key={j}><Link href={`/library/${item}?page=${s.page}&from=summary.${x.i}.${j}`}>Page {s.page}</Link><Badge tone={s.check === "found" ? "good" : s.check === "ai" ? "info" : "bad"}>{s.check === "found" ? "Quote found" : s.check === "ai" ? "Found in AI reading" : "Quote not found"}</Badge><q>{s.quote}</q></li>)}</ul></div>)}</dd></div> : null; })}</dl></>}
    {!m && !busy && <p className="soft">AI reads the judgment and lists the facts, the questions, the decision, the reasons and the order. An advocate then compares it with the judgment.</p>}</Panel>;
}
