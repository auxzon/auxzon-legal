"use client";
import { Check, ChevronDown, CircleSlash, Download, Landmark, MessageCircleQuestionMark, Pencil, Plus, SearchCheck, Shield, Sparkles, Swords, Undo2 } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { day, plural, useApi, working } from "@/lib/api";
import { CaseHead, noCase } from "@/lib/case";
import { Area, Entry, HeldBack, State, useCite } from "@/lib/entries";
import { Judgments, Sources } from "@/lib/sources";
import { api, Badge, Dialog, Empty, Field, Form, Loading, Menu, Panel, Problem, Select, Switch, useAction, useMe, useTools } from "@/lib/ui";

type Type = "Strength" | "Weakness" | "Argument" | "Gap" | "Question" | "Law";
/** For each kind: its button, the labels of its form, and what the reply is called on the screen. */
const KIND: Record<Type, { add: string; title: string; text: string; reply?: string; none: string }> = {
  Strength: { add: "Add strength", title: "What helps us", text: "Why it helps", none: "Nothing listed yet that helps us" },
  Weakness: { add: "Add weakness", title: "What hurts us", text: "Why it hurts", reply: "How to meet it", none: "Nothing listed yet that hurts us" },
  Argument: { add: "Add argument", title: "Their argument", text: "What it rests on", reply: "Possible answer", none: "No arguments listed yet" },
  Gap: { add: "Add gap", title: "What is not proved", text: "What the papers show now", reply: "What could prove it", none: "No gaps listed yet" },
  Question: { add: "Add question", title: "The question", text: "What it should bring out", none: "No questions yet" },
  Law: { add: "Add point of law", title: "The question of law", text: "Why it matters here", none: "No points of law listed yet" } };
const TABS: [string, Type[], typeof Shield][] = [["Our case", ["Strength", "Weakness"], Shield], ["Their arguments", ["Argument"], Swords], ["Still to prove", ["Gap"], SearchCheck], ["Witness questions", ["Question"], MessageCircleQuestionMark], ["Law to check", ["Law"], Landmark]];

export default function Strategy() {
  const { id } = useParams<{ id: string }>(), me = useMe(), { toast, confirm } = useTools(), { data: c, error, reload } = useApi(`/matters/${id}/strategy`), a = useAction(), lawyer = ["partner", "senior", "junior"].includes(me.role);
  const [tab, setTab] = useState(0), [only, setOnly] = useState("all"), [open, setOpen] = useState<{ type: Type; entry?: Entry } | "word" | null>(null), busy = working(c?.job);
  useEffect(() => { if (!busy) return; const t = setInterval(reload, 2000); return () => clearInterval(t); }, [busy, reload]);
  if (error && !c) return <Problem>{noCase(error)}</Problem>;
  if (!c) return <><CaseHead id={id} tab="Strategy" /><Loading /></>;
  const base = `/matters/${id}/strategy`, items: Entry[] = c.items, count = (k: Type[]) => items.filter((i) => k.includes(i.body.type as Type) && i.state !== "rejected").length, fresh = items.filter((i) => i.state === "new").length;
  const list = (k: Type) => items.filter((i) => i.body.type === k && (only === "all" ? i.state !== "rejected" : i.state === only)), [, types, Icon] = TABS[tab]!;
  const run = () => confirm({ title: items.length ? "Run the AI again?" : "Work out a strategy with AI?", safe: true, action: "Send to AI", run: async () => { await api(base + "/run", "POST"); await reload(); },
    body: <>We act for: <b>{c.side}</b>. The text of {plural(c.ready, "page")} and the chronology entries your team accepted will be sent to the outside AI service.{items.length > 0 && " Everything you have accepted, edited, rejected or added stays as it is. Only suggestions nobody has reviewed are replaced."}{c.unread > 0 && ` ${plural(c.unread, "page")} not read yet will be left out.`}{c.kept > 0 && ` ${plural(c.kept, "paper")} kept from AI will be left out.`}</> });
  const review = (e: Entry, state: Entry["state"], said: string) => a.run(async () => { await api(`${base}/entries/${e.id}`, "PATCH", { state }); await reload(); toast(said); });
  const row = (e: Entry) => { const k = KIND[e.body.type as Type]; return <li key={e.id} className="entry"><div>
    <h3>{e.body.title}</h3>{e.body.text && <p>{e.body.text}</p>}{k.reply && e.body.reply && <p className="meet"><b>{k.reply}:</b> {e.body.reply}</p>}
    <Sources id={id} list={e.sources} none={!e.held && (e.body.type === "Strength" || e.body.type === "Weakness" || e.body.type === "Argument")} /><HeldBack e={e} /><Judgments list={e.judgments} />
    <div className="foot-line"><State e={e} />{lawyer && <span className="review">{e.state === "new" && <button disabled={a.busy} onClick={() => review(e, "accepted", "Accepted")}><Check size={16} />Accept</button>}
      <Menu label={`Actions for ${e.body.title}`} items={[{ label: "Edit", icon: Pencil, run: () => setOpen({ type: e.body.type as Type, entry: e }) }, e.state === "rejected" ? { label: "Accept after all", icon: Undo2, run: () => review(e, "accepted", "Accepted") } : { label: "Reject", icon: CircleSlash, danger: true, run: () => review(e, "rejected", "Rejected. You can find it under “Rejected”.") }]} /></span>}</div></div></li>; };
  const none = (type: Type) => <Empty icon={Icon} title={only === "new" ? "Nothing left to review here" : only === "accepted" ? "Nothing accepted yet" : only === "rejected" ? "Nothing rejected" : KIND[type].none}>{only === "all" && lawyer && <button onClick={() => setOpen({ type })}><Plus size={16} />{KIND[type].add}</button>}</Empty>;
  const group = (type: Type) => { const l = list(type); return l.length ? <ul>{l.map(row)}</ul> : none(type); }, asks = list("Question"), who = [...new Set(asks.map((e) => `${e.body.basis}/${e.body.role || ""}`))].sort((x, y) => y.localeCompare(x));
  return <>
    <CaseHead id={id} tab="Strategy">
      {items.length > 0 && me.mayDownload && <button onClick={() => setOpen("word")}><Download size={16} />Export to Word</button>}
      {lawyer && c.ai && c.ai_allowed && c.side && <button className={items.length ? "ai" : "primary"} disabled={busy || a.busy || !c.ready} onClick={run}><Sparkles size={16} />{items.length ? "Run AI again" : "Make with AI"}</button>}
    </CaseHead>
    {a.note}
    {busy && <p className="note info" role="status"><Badge tone="info" busy>{c.job.total > 1 ? `Part ${c.job.done + 1} of ${c.job.total}` : "Working"}</Badge>The AI is working through the case. This can take several minutes. You can leave this page.</p>}
    {!busy && c.job?.status === "failed" && <p className="note bad" role="status">The last run did not finish. {c.job.message}</p>}
    {!busy && c.job?.status === "done" && c.job.message && <p className="note plain">Last run on {day(c.job.finished_at)}: {c.job.message}</p>}
    {!busy && c.changed && items.length > 0 && <p className="note plain">Papers were added or corrected after the last run. They may not be reflected here.</p>}
    {!c.side ? <p className="note plain">Strengths and weaknesses depend on your side. <Link href={`/cases/${id}`}>Write which side you act for</Link> in the case details first.</p>
      : !c.ai_allowed && <p className="note plain">AI is off for this case. {items.length ? "You can still review and add points." : "You can write the strategy by hand, or a partner or senior advocate can allow AI on the Overview page."}</p>}
    <div className="bar"><div className="seg" role="group" aria-label="Show">{TABS.map(([l, k], i) => <button key={l} aria-pressed={tab === i} onClick={() => setTab(i)}>{l}<span>{count(k)}</span></button>)}</div>
      <div className="acts"><span className="select"><select aria-label="Which points" value={only} onChange={(e) => setOnly(e.target.value)}><option value="all">All points</option><option value="new">To review ({fresh})</option><option value="accepted">Accepted</option><option value="rejected">Rejected</option></select><ChevronDown size={16} aria-hidden="true" /></span>
        {lawyer && tab > 0 && <button onClick={() => setOpen({ type: types[0]! })}><Plus size={16} />{KIND[types[0]!].add}</button>}</div></div>
    {tab === 0 ? <div className="halves">{types.map((t) => <Panel key={t} title={KIND[t].title} note={c.side && t === "Strength" ? `We act for: ${c.side}` : undefined} flush action={lawyer && <button onClick={() => setOpen({ type: t })}><Plus size={16} />{KIND[t].add}</button>}>{group(t)}</Panel>)}</div>
      : tab === 3 && asks.length ? who.map((w) => { const [side, ...name] = w.split("/"), l = asks.filter((e) => `${e.body.basis}/${e.body.role || ""}` === w); return <Panel key={w} title={name.join("/") || "Witness not named"} note={side === "ours" ? "Our witness" : "Their witness, for cross-examination"} flush><ul className="asks">{l.map(row)}</ul></Panel>; })
      : <Panel flush>{group(types[0]!)}</Panel>}
    <p className="soft foot-note">This helps you to think the case through. It does not predict the result, and it can miss points. It is for the office only: nothing here goes into a draft or to a client.</p>
    {open === "word" && <Export base={base} fresh={fresh} onClose={() => setOpen(null)} />}
    {open && open !== "word" && <Edit {...open} base={base} docs={c.documents} onClose={() => setOpen(null)} done={async () => { await reload(); toast(open.entry ? "Saved and accepted" : "Added"); setOpen(null); }} />}
  </>;
}

function Edit({ type, entry, base, docs, onClose, done }: { type: Type; entry?: Entry; base: string; docs: { id: string; title: string; pages: number }[]; onClose: () => void; done: () => Promise<void> }) {
  const b = entry?.body ?? {}, k = KIND[type], cite = useCite(docs), first = entry?.first;
  return <Dialog title={entry ? "Edit point" : k.add} onClose={onClose}><Form label={entry ? "Save and accept" : "Add"} onCancel={onClose} onDone={() => {}} submit={async (v) => { await api(entry ? `${base}/entries/${entry.id}` : `${base}/entries`, entry ? "PATCH" : "POST", { ...cite.take(v), ...(!entry && { type }) }); await done(); }}>
    {type === "Question" && <div className="two"><Field label="Witness" name="role" optional maxLength={300} defaultValue={b.role} /><Select label="Whose witness" name="basis" defaultValue={b.basis ?? "theirs"}><option value="theirs">Theirs, cross-examination</option><option value="ours">Ours</option></Select></div>}
    <Area name="title" label={k.title} rows={2} max={600} value={b.title} /><Area name="text" label={k.text} rows={3} optional value={b.text} />{k.reply && <Area name="reply" label={k.reply} rows={3} optional value={b.reply} />}
    {first && <details><summary>What the AI first wrote</summary><p className="soft">{[first.title, first.text, first.reply].filter(Boolean).join(" ")}</p></details>}{cite.box}
  </Form></Dialog>;
}
function Export({ base, fresh, onClose }: { base: string; fresh: number; onClose: () => void }) {
  const [all, setAll] = useState(false);
  return <Dialog title="Export to Word" onClose={onClose}><div className="fields"><p className="soft">A confidential note for the office, with every accepted point and its source. Words from a “Do not quote” paper are left out.</p>
    {fresh > 0 && <Switch label="Include points nobody has reviewed" hint={`${plural(fresh, "point")} to review. They will be marked “Not reviewed”.`} checked={all} onChange={setAll} />}</div>
    <div className="foot"><button onClick={onClose}>Cancel</button><a className="button primary" href={`/api${base}/word?unreviewed=${all ? 1 : 0}`} onClick={onClose}><Download size={16} />Download</a></div></Dialog>;
}
