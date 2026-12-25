"use client";
import { Check, FileSearch, RotateCcw, Sparkles, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { api, day, plural, useApi, working } from "./api";
import { Checked, LEVEL, StartCheck } from "./check";
import { Judgments, Source, Sources } from "./sources";
import { Badge, Empty, Loading, Menu, Panel, Problem, useAction, useMe, useTools } from "./ui";

/** The kinds of paper, in the words the server knows. */
export const TYPES = ["Plaint", "Petition", "Written statement", "Reply or objection", "Affidavit", "Application", "Order", "Judgment", "Court process", "Notice", "Reply notice", "Agreement", "Deed or will", "Receipt", "Bank record", "Land or revenue record", "Medical record", "Police record", "Letter or email", "Messages", "Identity paper", "Photograph", "Client's note", "Other"];
export type Kind = "summary" | "clauses" | "check";
export interface Line { k: "type" | "about" | "key" | "missing" | "clause" | "absent" | "none" | "fault" | "judgment"; type?: string; text: string; level?: "high" | "medium" | "low"; title?: string; ask?: string; sources: Source[]; judgments: string[] }
export interface Made { id: string; look: { as: string; answers: string; entries: number } | null; lines: Line[]; state: "new" | "checked"; by: string | null; checked_at: string | null; at: string; unread: number; changed: boolean }
type Side = { job: { status: string; done: number; total: number; message: string } | null; made: Made | null };
const WORDS = { summary: ["Summary", "Summarise with AI", "Summarising this paper", "What the paper is, what it says and what seems to be missing from it."], clauses: ["Clause review", "Review the clauses with AI", "Looking at the clauses", "For an agreement or a deed: clauses that may cause trouble, and usual clauses that are not there."],
  check: ["Draft check", "Check this draft with AI", "Checking this draft", "For a draft of yours that was written elsewhere: what differs from the papers, what nothing supports, what may hurt your client and what is left out."] } as const;

/** The summary or the clause review of one paper. AI suggests it, and an advocate says that they have checked it. */
export function Review({ id, doc, kind, off, done }: { id: string; doc: string; kind: Kind; off: string; done: () => Promise<unknown> }) {
  const me = useMe(), { toast, confirm } = useTools(), a = useAction(), [ask, setAsk] = useState(false), at = `/matters/${id}/documents/${doc}`, { data, error, reload } = useApi<Record<Kind, Side>>(`${at}/reviews`), x = data?.[kind], busy = working(x?.job as any), lawyer = !me.supportUntil && ["partner", "senior", "junior"].includes(me.role), [name, go, doing, about] = WORDS[kind];
  useEffect(() => { if (!busy) return; const t = setInterval(reload, 2000); return () => { clearInterval(t); void done(); }; }, [busy, reload]);
  if (error && !data) return <Problem>{error}</Problem>;
  if (!x) return <Loading rows={4} />;
  const run = () => kind === "check" ? setAsk(true) : a.run(async () => { await api(`${at}/${kind}`, "POST"); await reload(); }), m = x.made, of = (k: Line["k"]) => m?.lines.filter((l) => l.k === k) ?? [], wait = busy && <p className="note info" role="status">{doing}. {x.job!.total > 1 && `Part ${x.job!.done + 1} of ${x.job!.total}. `}You can leave this page.</p>;
  const failed = x.job?.status === "failed" && <Problem>{x.job.message}</Problem>, notes = <>{wait}{failed}{a.note}{ask && <StartCheck id={id} doc={doc} onClose={() => setAsk(false)} done={async () => { setAsk(false); await reload(); await done(); }} />}</>;
  if (!m) return <>{notes}<Panel title={name} flush><Empty icon={FileSearch} title={busy ? "This takes a minute or two" : kind === "summary" ? "No summary yet" : kind === "check" ? "Not checked yet" : "Not reviewed yet"}><p>{about}</p>{!busy && (off || !lawyer ? <p className="soft">{off || "An advocate on the case can ask for it."}</p> : <button className="ai" disabled={a.busy} onClick={run}><Sparkles size={16} />{go}</button>)}</Empty></Panel></>;
  const list = (k: Line["k"]) => of(k).map((l, i) => <div key={i} className="dir"><p>{l.text}</p><Judgments list={l.judgments} /><Sources id={id} list={l.sources} none={k !== "missing"} /></div>);
  const actions = lawyer && !busy && <div className="review">{m.state === "new" && <button className="primary" disabled={a.busy} onClick={() => a.run(async () => { await api(`/matters/${id}/reviews/${m.id}/checked`, "POST"); await reload(); toast("Marked as checked"); })}><Check size={16} />I have checked this</button>}
    <Menu label={`Actions for the ${name.toLowerCase()}`} items={[...(off ? [] : [{ label: "Run AI again", icon: RotateCcw, run: () => kind === "check" ? setAsk(true) : confirm({ title: `Replace this ${name.toLowerCase()}?`, body: "AI writes a new one. It takes the place of this one and has to be checked again.", action: "Run AI again", safe: true, run: async () => { await api(`${at}/${kind}`, "POST"); await reload(); } }) }]), { label: "Delete", icon: Trash2, danger: true, run: () => confirm({ title: `Delete this ${name.toLowerCase()}?`, body: "The paper itself stays as it is.", action: "Delete", run: async () => { await api(`/matters/${id}/reviews/${m.id}`, "DELETE"); await reload(); await done(); toast("Deleted"); } }) }]} /></div>;
  const none = of("none")[0], clauses = of("clause"), absent = of("absent");
  return <>{notes}
    <Panel title={name} note={m.state === "checked" ? `Written by AI on ${day(m.at)}. Checked by ${m.by} on ${day(m.checked_at!)}.` : `Written by AI on ${day(m.at)}. ${kind === "check" ? "Look at each point yourself before you change the draft." : "Compare it with the paper before you rely on it."}`} action={actions}>
      {m.changed && <p className="note warnish">The text of this paper was changed after this was written. Check it again, or run AI again.</p>}
      {m.unread > 0 && <p className="note warnish">{plural(m.unread, "page")} of this paper {m.unread === 1 ? "was" : "were"} not read and {m.unread === 1 ? "is" : "are"} left out.</p>}
      {kind === "summary" ? <dl className="reading">
        {!!of("about").length && <div><dt>What it is</dt><dd>{list("about")}</dd></div>}
        {!!of("key").length && <div><dt>What it says</dt><dd>{list("key")}</dd></div>}
        <div><dt>Seems to be missing</dt><dd>{of("missing").length ? list("missing") : <p className="soft">AI found nothing. Look at the paper yourself.</p>}</dd></div>
      </dl> : none ? <p>{none.text}</p> : kind === "check" ? <><p>{of("about")[0]?.text}</p><p className="soft">{m.look && `Checked as: ${m.look.as}${m.look.answers ? `, answering ${m.look.answers}` : ""}, against ${plural(m.look.entries, "accepted entry", "accepted entries")}. `}AI can miss a mistake, and it does not check the law. The file itself is not changed.</p></> : <p className="soft">{m.state === "checked" ? "" : "AI points out what to look at. "}It does not check the law on any clause, and can miss one.</p>}
    </Panel>
    {kind === "check" ? <Checked id={id} doc={doc} m={m} /> : <>
    {!!clauses.length && <Panel title="Clauses to look at" flush>{clauses.map((l, i) => { const [tone, say] = LEVEL[l.level ?? "medium"]!; return <article key={i} className="entry"><div><div className="line"><h3>{l.title}</h3><Badge tone={tone}>{say}</Badge></div><p>{l.text}</p>{l.ask && <p className="todo"><b>What to do:</b> {l.ask}</p>}<Judgments list={l.judgments} /><Sources id={id} list={l.sources} /></div></article>; })}</Panel>}
    {!!absent.length && <Panel title="Not found in this paper" note="Usual clauses that AI did not find. Look for them yourself before you say so to anyone" flush>{absent.map((l, i) => <article key={i} className="entry"><div><h3>{l.title}</h3><p>{l.text}</p><Judgments list={l.judgments} /></div></article>)}</Panel>}</>}
  </>;
}
