"use client";
import Link from "next/link";
import { useState } from "react";
import { api, plural, Tone, useApi } from "./api";
import { InLibrary, useMatches } from "./library";
import type { Line, Made } from "./papers";
import { Sources } from "./sources";
import { Badge, Dialog, Form, Loading, Panel, Problem, Select } from "./ui";

export interface DraftKind { kind: string; label: string; answers: string | null; outside: boolean; alone: boolean; outline: string }
/** Every kind of document, in two groups. */
export const Kinds = ({ list }: { list: DraftKind[] }) => <>{([["For court", false], ["Outside court", true]] as const).map(([l, o]) => { const some = list.filter((k) => k.outside === o); return !!some.length && <optgroup key={l} label={l}>{some.map((k) => <option key={k.kind} value={k.kind}>{k.label}</option>)}</optgroup>; })}</>;

/** Asks for a check of a draft that was written elsewhere. `doc` is left out where the paper still has to be chosen. */
export function StartCheck({ id, doc, onClose, done }: { id: string; doc?: string; onClose: () => void; done: (doc: string) => unknown }) {
  const { data: f, error } = useApi<{ kinds: DraftKind[] }>("/formats"), { data: c, error: wrong } = useApi<any>(`/matters/${id}/drafts`), [kind, setKind] = useState(""), [pick, setPick] = useState(doc ?? "");
  const now = f?.kinds.find((k) => k.kind === (kind || "written_statement")), papers = c?.documents.filter((d: any) => !d.no_ai && d.pages > d.unread) ?? [], others = papers.filter((d: any) => d.id !== pick && !d.unread && !d.own_draft);
  return <Dialog title="Check a draft" onClose={onClose}>{!f || !c || !now ? error || wrong ? <Problem>{error || wrong}</Problem> : <Loading rows={3} />
    : !doc && !papers.length ? <p>Add the draft to this case’s <Link href={`/cases/${id}/documents`}>documents</Link> first, as a Word or PDF file. Then come back here.</p>
    : <Form label="Send to AI" onCancel={onClose} submit={async (v) => { await api(`/matters/${id}/documents/${pick}/check`, "POST", { as: now.kind, ...(now.answers && { answers: v.answers }) }); await done(pick); }}>
      {!doc && <><Select label="The draft" required value={pick} onChange={(e) => setPick(e.target.value)}><option value="" disabled>Choose a document</option>{papers.map((d: any) => <option key={d.id} value={d.id}>{d.title}</option>)}</Select><p className="soft">Not in the list? <Link href={`/cases/${id}/documents`}>Add it to the documents</Link> first.</p></>}
      <Select label="What it is meant to be" value={now.kind} onChange={(e) => setKind(e.target.value)}><Kinds list={f.kinds} /></Select>
      {now.answers && (others.length ? <Select key={now.kind + pick} label={`The ${now.answers} being answered`} name="answers" required defaultValue=""><option value="" disabled>Choose a document</option>{others.map((d: any) => <option key={d.id} value={d.id}>{d.title}</option>)}</Select> : <p className="note plain">No other document can be used as the {now.answers}. It must be fully read and not kept from AI.</p>)}
      {!c.accepted && <p className="note warnish">No event is accepted in this case yet, so AI has nothing to compare the facts with. <Link href={`/cases/${id}/chronology`}>Accept events first</Link> for a useful check.</p>}
      <p className="soft">These go to the outside AI service: the draft, {plural(c.accepted, "accepted event")}, the accepted parties and disputes{now.answers ? `, and the ${now.answers}` : ""}. From now on the draft counts as your own paper: it is left out of the chronology, the strategy and answers.</p>
    </Form>}</Dialog>;
}

const TYPE: Record<string, string> = { differs: "Differs from the papers", unsupported: "Nothing supports it", harm: "May hurt our client", unanswered: "Not answered", confidential: "Gives away a confidential point", law: "Law to check", unclear: "Unclear" }, ORDER = ["high", "medium", "low"];
export const LEVEL: Record<string, [Tone, string]> = { high: ["bad", "Serious"], medium: ["warn", "Look at"], low: ["plain", "Good to know"] };
/** What the check found, most serious first, each with the draft's words and what they were compared with. */
export function Checked({ id, doc, m }: { id: string; doc: string; m: Made }) {
  const of = (k: Line["k"]) => m.lines.filter((l) => l.k === k), faults = of("fault").sort((a, b) => ORDER.indexOf(a.level!) - ORDER.indexOf(b.level!)), absent = of("absent"), named = of("judgment"), types = Object.keys(TYPE).filter((t) => faults.some((l) => l.type === t)), [only, setOnly] = useState(""), got = useMatches(named.map((l) => ({ cite: l.text })));
  if (of("none").length) return null;
  const from = (l: Line) => { const mine = l.sources.filter((s) => s.doc === doc), rest = l.sources.filter((s) => s.doc !== doc); return <>{!!mine.length && <><p className="lead">In the draft</p><Sources id={id} list={mine} /></>}{!!rest.length && <><p className="lead">In the papers</p><Sources id={id} list={rest} /></>}{!l.sources.length && <Sources id={id} list={[]} />}</>; };
  return <>
    <Panel title="Points to look at" flush>{!faults.length ? <p className="entry">AI pointed out nothing. That does not mean that the draft is right, so read it as you always would.</p> : <>
      {types.length > 1 && <div className="bar inset"><div className="seg" role="group" aria-label="Which points"><button aria-pressed={!only} onClick={() => setOnly("")}>All <span>{faults.length}</span></button>{types.map((t) => <button key={t} aria-pressed={only === t} onClick={() => setOnly(t)}>{TYPE[t]} <span>{faults.filter((l) => l.type === t).length}</span></button>)}</div></div>}
      {faults.filter((l) => !only || l.type === only).map((l, i) => { const [tone, say] = LEVEL[l.level ?? "medium"]!; return <article key={i} className="entry"><div><div className="line"><h3>{l.title}</h3><Badge tone={tone}>{say}</Badge><Badge>{TYPE[l.type!]}</Badge></div><p>{l.text}</p>{l.ask && <p className="todo"><b>What to do:</b> {l.ask}</p>}{from(l)}</div></article>; })}</>}</Panel>
    {!!absent.length && <Panel title="Not found in this draft" note="Parts of the standard outline that AI did not find. Look for them yourself" flush>{absent.map((l, i) => <article key={i} className="entry"><div><h3>{l.title}</h3><p>{l.text}</p></div></article>)}</Panel>}
    <Panel title="Judgments named in the draft" note="Found by the app, not by AI. One written in an unusual way can be missed" flush>{named.length ? named.map((l, i) => <article key={i} className="entry"><div><div className="line"><h3>{l.text}</h3><Badge tone="warn">Not verified</Badge></div><p className="soft">{got?.[i] ? <InLibrary m={got[i]!} /> : "Open it and check that it exists and says this."}</p><Sources id={id} list={l.sources} /></div></article>) : <p className="entry soft">None found.</p>}</Panel>
  </>;
}
