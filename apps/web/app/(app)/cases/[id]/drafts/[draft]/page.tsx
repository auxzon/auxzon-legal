"use client";
import { ArrowDown, ArrowUp, BadgeCheck, Check, Scale, Download, FileText, GitCompareArrows, MessageSquare, Pencil, Plus, RotateCcw, Trash2, X } from "lucide-react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { day, plural, ROLE, Role, useApi, working } from "@/lib/api";
import { Compare } from "@/lib/compare";
import { InLibrary, Match, useMatches } from "@/lib/library";
import { Source, Sources } from "@/lib/sources";
import { api, Badge, Dialog, Field, Form, Head, Loading, Menu, Missing, Problem, Select, Switch, useAction, useMe, useTools, useUnsaved } from "@/lib/ui";

interface Line { id: string; k: string; text: string; sources: Source[]; lost: number }
interface Cited { line: string; text: string; state: "none" | "changed" | "verified"; by?: string; at?: string; source?: string }
interface Version { n: number; origin: "ai" | "person"; as_role: Role; by: string; created_at: string; approved_by: string | null; approved_at: string | null }
interface Comment { id: string; line: string; text: string; by: string; mine: boolean; at: string; resolved_at: string | null; resolved_by: string | null }
const KIND: [string, string][] = [["para", "Numbered paragraph"], ["plain", "Unnumbered line"], ["head", "Heading"], ["title", "Title"], ["right", "Line on the right"], ["gap", "Gap to complete"]];
const who = (v: Version) => (v.origin === "ai" ? `AI, asked by ${v.by}` : `${v.by}, ${ROLE[v.as_role].toLowerCase()}`);

export default function Draft() {
  const { id, draft } = useParams<{ id: string; draft: string }>(), router = useRouter(), me = useMe(), { toast, confirm } = useTools(), [v, setV] = useState(0), [against, setAgainst] = useState(0), [edit, setEdit] = useState<{ was: Line[]; base: number; lines: Line[] } | null>(null), [closed, setClosed] = useState(false), [on, setOn] = useState<string | null>(null), a = useAction();
  const base = `/matters/${id}/drafts/${draft}`, { data: d, error, reload } = useApi(base + (v ? `?v=${v}` : "")), { data: old } = useApi(against ? `${base}?v=${against}` : null), busy = working(d?.job);
  useEffect(() => { if (!busy) return; const t = setInterval(reload, 2000); return () => clearInterval(t); }, [busy, reload]);
  useUnsaved(!!edit && JSON.stringify(edit.lines) !== JSON.stringify(edit.was));
  if (error && !d) return <Missing>{error === "Not found." ? "This draft does not exist, or you are not assigned to the case." : error}</Missing>;
  if (!d) return <Loading />;
  const c = d.matter, versions: Version[] = d.versions, last = versions[0]?.n ?? 0, cur = versions.find((x) => x.n === d.n), newest = d.n === last, lead = me.role === "partner" || me.role === "senior", lawyer = lead || me.role === "junior", ever = versions.some((x) => x.approved_by), lines: Line[] = d.lines, comments: Comment[] = d.comments, left = comments.filter((x) => !x.resolved_at).length, shown = comments.filter((x) => closed || !x.resolved_at), here = new Set(lines.map((l) => l.id)), gone = shown.filter((x) => !here.has(x.line));
  const talk = (list: Comment[]) => list.length > 0 && <Talk list={list} base={base} lawyer={lawyer} reload={reload} />;
  const judged: Cited[] = d.cited, open = judged.filter((x) => x.state !== "verified");
  const unsourced = lines.filter((l) => l.k === "para" && !l.sources.length).length, numbers = new Map(lines.filter((l) => l.k === "para").map((l, i) => [l.id, i + 1]));
  const approve = () => confirm({ title: `Approve version ${d.n}?`, safe: true, action: "Approve", body: <>Your name will be recorded as the advocate who approved this text.{unsourced > 0 && <> <b>{unsourced === 1 ? "1 paragraph names no source." : `${unsourced} paragraphs name no source.`}</b> Check that {unsourced === 1 ? "it states" : "they state"} no fact that needs one.</>}{open.length > 0 && <> <b>{open.length === 1 ? "1 cited judgment is" : `${open.length} cited judgments are`} not verified:</b> {open.slice(0, 5).map((x) => x.text).join("; ")}{open.length > 5 && ` and ${open.length - 5} more`}. The activity log will show this.</>}{left > 0 && <> <b>{plural(left, "comment")} not resolved.</b></>} Any later change makes a new version that is not approved.</>, run: async () => { await api(`${base}/versions/${d.n}/approve`, "POST", { unverified: open.length }); await reload(); toast("Approved"); } });
  const save = () => a.run(async () => { await api(`${base}/versions`, "POST", { base: edit!.base, lines: edit!.lines.map((l) => ({ id: l.id, k: l.k, text: l.text, src: l.sources.map((s) => s.id) })) }); setEdit(null); setV(0); await reload(); toast("Saved as a new version"); });
  return <>
    <Head title={d.label} crumbs={[["/cases", "Cases"], [`/cases/${id}`, c.title], [`/cases/${id}/drafts`, "Drafts"]]} sub={`Format: ${d.format_name}${d.answers ? `. Answers: ${d.answers}` : ""}`} tags={cur && !edit && (cur.approved_by ? <Badge tone="good">Approved by {cur.approved_by}</Badge> : <Badge tone="warn">Not approved</Badge>)}>
      {!edit && <>
        {cur && me.mayDownload && <a className="button" href={`/api${base}/word?v=${d.n}`}><Download size={16} />Word</a>}
        {cur && me.mayDownload && <a className="button" href={`/api${base}/pdf?v=${d.n}`}><Download size={16} />PDF</a>}
        {cur && newest && !against && lawyer && <button onClick={() => { setEdit({ was: lines, base: d.n, lines }); }}><Pencil size={16} />Edit</button>}
        {cur && newest && !against && lead && !cur.approved_by && <button className="primary" disabled={!!d.stops.length} onClick={approve}><BadgeCheck size={16} />Approve</button>}
        {((cur && me.mayDownload) || lead || (d.mine && !ever)) && <Menu label="More actions for this draft" items={[...(cur && me.mayDownload ? [{ label: "Word with sources, for the office", icon: FileText, href: `/api${base}/word?v=${d.n}&notes=1` }, { label: "PDF with sources, for the office", icon: FileText, href: `/api${base}/pdf?v=${d.n}&notes=1` }] : []), ...(lead || (d.mine && !ever) ? [{ label: "Delete draft", icon: Trash2, danger: true, run: () => confirm({ title: "Delete this draft?", body: "All its versions will be deleted for everyone.", action: "Delete", run: async () => { await api(base, "DELETE"); router.push(`/cases/${id}/drafts`); toast("Draft deleted"); } }) }] : [])]} />}</>}
    </Head>
    {!edit && a.note}
    {busy && <p className="note info" role="status"><Badge tone="info" busy>Drafting</Badge>The AI is writing the first draft. This can take several minutes. You can leave this page.</p>}
    {!busy && !cur && <div className="note bad"><p>The draft was not written. {d.job?.message}</p>{lawyer && c.ai_allowed && <p style={{ marginTop: 10 }}><button disabled={a.busy} onClick={() => a.run(async () => { await api(base + "/again", "POST"); await reload(); })}><RotateCcw size={16} />Try again</button></p>}</div>}
    {cur && d.job?.message && d.n === 1 && !edit && <p className="note plain">{d.job.message}</p>}
    {cur && !edit && !newest && <p className="note plain">You are reading version {d.n}. The newest is version {last}.</p>}
    {cur && !edit && newest && !cur.approved_by && d.stops.length > 0 && <p className="note warnish">Before approval: {d.stops.join(", ")}.</p>}
    {cur && !edit && newest && !cur.approved_by && open.length > 0 && <p className="note warnish">{open.length === 1 ? "1 cited judgment is" : `${open.length} cited judgments are`} not verified. Open each judgment itself before you rely on it.</p>}
    {cur && <div className="cols draft">
      <section className="panel"><div className="body">{edit ? <><Editor id={id} base={base} comments={comments.filter((x) => !x.resolved_at)} lines={edit.lines} set={(l) => setEdit({ ...edit, lines: l })} /><div className="savebar">{a.note}<button onClick={() => confirm({ title: "Discard your changes?", body: "What you changed since you started editing will be lost.", action: "Discard", run: async () => setEdit(null) })}>Cancel</button><button className="primary" disabled={a.busy} onClick={save}>{a.busy ? "Saving…" : "Save new version"}</button></div></>
        : against ? old?.n === against ? <Compare from={old.lines} to={lines} /> : <Loading />
        : <div className="sheetish">{lines.map((l) => <div key={l.id} className={`ln k-${l.k}`}>{l.k === "gap" ? <p><Badge tone="warn">To complete</Badge> {l.text}</p> : <p>{l.k === "para" && <span className="no">{numbers.get(l.id)}.</span>}{l.text}</p>}
          {l.k === "para" && <Shown id={id} l={l} />}
          {judged.filter((x) => x.line === l.id && x.state !== "verified").map((x) => <p key={x.text} className="nosrc">Not verified: {x.text}</p>)}
          {newest && <button className="icon say" aria-label={`Comment on: ${l.text.slice(0, 60)}`} title="Comment" onClick={() => setOn(l.id)}><MessageSquare size={16} /></button>}{talk(shown.filter((x) => x.line === l.id))}</div>)}</div>}</div></section>
      <aside><section className="panel"><header><h2>Versions</h2></header><div className="body"><ul className="vers">{versions.map((x) => <li key={x.n}><button aria-current={x.n === d.n ? "true" : undefined} disabled={!!edit} onClick={() => { setAgainst(0); setV(x.n === last ? 0 : x.n); }}><span><b>Version {x.n}</b><small>{who(x)}<br />{day(x.created_at)}</small></span>{x.approved_by && <Badge tone="good">Approved</Badge>}</button></li>)}</ul>
        {versions.length > 1 && !edit && <Select label="Compare with" value={against} onChange={(e) => setAgainst(Number(e.target.value))}><option value={0}>Do not compare</option>{versions.filter((x) => x.n !== d.n).map((x) => <option key={x.n} value={x.n}>Version {x.n}</option>)}</Select>}
        {against > 0 && <p className="soft key"><GitCompareArrows size={14} /> <ins>Added</ins> and <del>removed</del> since version {against}</p>}</div></section>
        {!edit && !against && <section className="panel"><header><h2>Judgments cited</h2></header><div className="body">{judged.length ? <Judged list={judged} lines={lines} n={d.n} base={base} lawyer={lawyer && newest} numbers={numbers} reload={reload} /> : <p className="soft">None found.</p>}
          <p className="soft key">Found by the way reports are usually cited. One written another way can be missed, so read the draft too.</p></div></section>}
        <section className="panel"><header><h2>Comments</h2></header><div className="body"><p className="soft">{left ? `${plural(left, "comment")} not resolved` : comments.length ? "All comments are resolved." : newest ? "None yet. Use the comment button beside a paragraph." : "None yet."}</p>
          {comments.length > left && <Switch label="Show resolved" checked={closed} onChange={setClosed} />}{gone.length > 0 && <><p className="soft key">On paragraphs not in this version:</p>{talk(gone)}</>}</div></section>
        {d.note && <section className="panel"><header><h2>Instructions given</h2></header><div className="body"><p className="long">{d.note}</p></div></section>}</aside>
    </div>}
    {on && <Dialog title="Comment" onClose={() => setOn(null)}><Form label="Add comment" onCancel={() => setOn(null)} submit={async (x) => { await api(`${base}/comments`, "POST", { line: on, text: x.text }); setOn(null); await reload(); }}>
      <p className="soft long clip">{lines.find((l) => l.id === on)?.text}</p><label className="field"><span>Your comment</span><textarea name="text" rows={4} required maxLength={4000} autoFocus /><small>Everyone on this case can read it. It is not sent to AI and is not in the Word or PDF file.</small></label></Form></Dialog>}
  </>;
}
/** Sources are folded away so the draft reads as a document, except where something is wrong. */
function Shown({ id, l }: { id: string; l: Line }) {
  const bad = l.lost > 0 || l.sources.some((s) => s.check === "missing" || s.doNotQuote);
  if (!l.sources.length && !l.lost) return <p className="nosrc">No source</p>;
  return <details open={bad}><summary>{l.sources.length === 1 ? "1 source" : `${l.sources.length} sources`}</summary>{l.lost > 0 && <p><Badge tone="bad">A paper it rested on was deleted</Badge></p>}<Sources id={id} list={l.sources} none={false} /></details>;
}

/** Only an advocate who opened the judgment can mark it. The app says what the firm's library holds, and no more. */
function Judged({ list, lines, n, base, lawyer, numbers, reload }: { list: Cited[]; lines: Line[]; n: number; base: string; lawyer: boolean; numbers: Map<string, number>; reload: () => Promise<unknown> }) {
  const { toast, confirm } = useTools(), [on, setOn] = useState<Cited | null>(null), what = (x: Cited) => ({ n, line: x.line, cite: x.text }), text = new Map(lines.map((l) => [l.id, l.text])), got = useMatches(list.map((x) => ({ cite: x.text, text: text.get(x.line) }))), here = on && got?.[list.indexOf(on)];
  return <><ul className="talk">{list.map((x, i) => <li key={x.line + x.text}><p className="long">{x.text}</p><small>{numbers.has(x.line) ? `Paragraph ${numbers.get(x.line)}. ` : ""}{x.state === "verified" ? `Verified by ${x.by}, ${day(x.at!)}. Read in: ${x.source}` : x.state === "changed" ? "The paragraph changed after this was verified. Check it again." : "No advocate has verified this yet."}</small>{got?.[i] && <small className="lib"><InLibrary m={got[i]!} /><Quotes m={got[i]!} /></small>}
    <span style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 4 }}>{x.state === "verified" ? <Badge tone="good">Verified</Badge> : <Badge tone="warn">Not verified</Badge>}{lawyer && (x.state !== "verified" ? <button className="quiet" onClick={() => setOn(x)}><Scale size={14} />Verify</button>
      : <button className="quiet" onClick={() => confirm({ title: "Mark as not verified?", body: x.text, action: "Mark as not verified", run: async () => { await api(`${base}/judgments/undo`, "POST", what(x)); await reload(); } })}>Undo</button>)}</span></li>)}</ul>
    {on && <Dialog title="Verify this judgment" onClose={() => setOn(null)}><Form label="Mark as verified" onCancel={() => setOn(null)} submit={async (v) => { await api(`${base}/judgments`, "POST", { ...what(on), source: v.source }); setOn(null); await reload(); toast("Marked as verified"); }}>
      <p className="long"><b>{on.text}</b></p><p>Do this only if you have opened the judgment itself, and it says what this paragraph says it does. Your name is recorded.</p>
      {here && <p className="soft"><InLibrary m={here} /></p>}<Field label="Where did you read it?" name="source" maxLength={500} autoFocus defaultValue={here?.state === "same" ? `Our library: ${[here.title, here.line].filter(Boolean).join(", ")}`.slice(0, 500) : undefined} hint="For example the court’s website, or the report and page." /></Form></Dialog>}</>;
}
/** Words the paragraph puts in quotation marks, looked for in the judgment itself. */
const Quotes = ({ m }: { m: Match }) => <>{m.quotes?.map((q, i) => { const short = q.words.length > 70 ? `${q.words.slice(0, 70)}…` : q.words; return <span key={i} className={q.page ? undefined : "bad-line"}>{q.page ? <>“{short}” is on <Link href={`/library/${m.id}?page=${q.page}`}>page {q.page}</Link>.</> : <>“{short}” was not found in it{m.unread ? `. ${plural(m.unread, "page")} of it not read yet` : ""}.</>}</span>; })}</>;
function Talk({ list, base, lawyer, reload }: { list: Comment[]; base: string; lawyer: boolean; reload: () => Promise<unknown> }) {
  const a = useAction(), { confirm } = useTools();
  return <ul className="talk">{list.map((c) => <li key={c.id}><p className="long">{c.text}</p><small>{c.by}, {day(c.at)}{c.resolved_at && `. Resolved${c.resolved_by ? ` by ${c.resolved_by}` : ""}`}</small>
    <span>{lawyer && !c.resolved_at && <button className="quiet" disabled={a.busy} onClick={() => a.run(async () => { await api(`${base}/comments/${c.id}/resolve`, "POST"); await reload(); })}><Check size={14} />Resolve</button>}
      {c.mine && <button className="quiet" onClick={() => confirm({ title: "Delete your comment?", body: "It will be deleted for everyone.", action: "Delete", run: async () => { await api(`${base}/comments/${c.id}`, "DELETE"); await reload(); } })}>Delete</button>}</span></li>)}{a.note && <li>{a.note}</li>}</ul>;
}
/** The words are looked for on the page before the source is taken. */
function AddSource({ id, base, onClose, add }: { id: string; base: string; onClose: () => void; add: (s: Source) => void }) {
  const { data, error } = useApi<{ documents: { id: string; title: string; pages: number; do_not_quote: boolean }[] }>(`/matters/${id}`), [doc, setDoc] = useState(""), docs = data?.documents.filter((x) => !x.do_not_quote && x.pages > 0) ?? [], now = docs.find((x) => x.id === doc) ?? docs[0];
  return <Dialog title="Add a source" onClose={onClose}>{!data ? error ? <Problem>{error}</Problem> : <Loading rows={3} /> : !now ? <p>This case has no paper that can be quoted.</p>
    : <Form label="Add source" onCancel={onClose} submit={async (v) => { add(await api(`${base}/sources`, "POST", { doc: now.id, page: Number(v.page), quote: v.quote })); onClose(); }}>
      <Select label="Paper" value={now.id} onChange={(e) => setDoc(e.target.value)}>{docs.map((x) => <option key={x.id} value={x.id}>{x.title}</option>)}</Select>
      <Field key={now.id} label="Page" name="page" type="number" min={1} max={now.pages} defaultValue={1} hint={`${plural(now.pages, "page")} in this paper`} />
      <label className="field"><span>Words on the page</span><textarea name="quote" rows={3} required maxLength={1000} /><small>Copy them exactly from the page text. Papers marked “Do not quote” are not listed. <a href={`/cases/${id}/documents/${now.id}`} target="_blank" rel="noreferrer">Open this paper in a new tab</a></small></label></Form>}</Dialog>;
}
function Editor({ id, base, comments, lines, set }: { id: string; base: string; comments: Comment[]; lines: Line[]; set: (l: Line[]) => void }) {
  const fresh = useRef(""), [src, setSrc] = useState<string | null>(null), put = (i: number, l: Partial<Line>) => set(lines.map((x, j) => (j === i ? { ...x, ...l } : x)));
  const move = (i: number, by: number) => { const l = [...lines], [x] = l.splice(i, 1); l.splice(i + by, 0, x!); set(l); };
  const add = (i: number) => { const l = [...lines]; fresh.current = "p" + crypto.getRandomValues(new Uint32Array(2)).reduce((s, n) => s + n.toString(36), ""); l.splice(i + 1, 0, { id: fresh.current, k: "para", text: "", sources: [], lost: 0 }); set(l); };
  return <><ul className="edit">{lines.map((l, i) => <li key={l.id} className={`k-${l.k}`}>
    <div className="row"><select aria-label={`Kind of line ${i + 1}`} value={l.k} onChange={(e) => put(i, { k: e.target.value })}>{KIND.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select><span>
      <button type="button" className="icon" aria-label={`Move line ${i + 1} up`} disabled={!i} onClick={() => move(i, -1)}><ArrowUp size={16} /></button><button type="button" className="icon" aria-label={`Move line ${i + 1} down`} disabled={i === lines.length - 1} onClick={() => move(i, 1)}><ArrowDown size={16} /></button>
      <button type="button" className="icon" aria-label={`Remove line ${i + 1}`} disabled={lines.length === 1} onClick={() => set(lines.filter((_, j) => j !== i))}><Trash2 size={16} /></button><button type="button" className="icon" aria-label={`Add a paragraph after line ${i + 1}`} onClick={() => add(i)}><Plus size={16} /></button></span></div>
    <textarea aria-label={`Text of line ${i + 1}`} value={l.text} autoFocus={l.id === fresh.current} maxLength={20000} rows={1} onChange={(e) => put(i, { text: e.target.value })} />
    {comments.filter((c) => c.line === l.id).map((c) => <p key={c.id} className="memo"><MessageSquare size={14} /> <b>{c.by}:</b> {c.text}</p>)}
    {l.k === "para" && <ul className="chips">{l.sources.map((s) => <li key={s.id}><Badge tone={s.check === "missing" || s.doNotQuote ? "bad" : "plain"}>{s.title}, page {s.page}</Badge><button type="button" className="icon" aria-label={`Remove the source ${s.title}, page ${s.page}`} onClick={() => put(i, { sources: l.sources.filter((x) => x.id !== s.id) })}><X size={14} /></button></li>)}<li><button type="button" className="quiet" onClick={() => setSrc(l.id)}><Plus size={14} />Add source</button></li></ul>}
  </li>)}</ul>
    {src && <AddSource id={id} base={base} onClose={() => setSrc(null)} add={(s) => set(lines.map((x) => (x.id === src ? { ...x, sources: [...x.sources, s] } : x)))} />}</>;
}
