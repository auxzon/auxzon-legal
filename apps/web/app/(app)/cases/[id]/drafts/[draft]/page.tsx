"use client";
import { ArrowDown, ArrowUp, BadgeCheck, Download, FileText, GitCompareArrows, Pencil, Plus, RotateCcw, Trash2, X } from "lucide-react";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { day, ROLE, Role, useApi, working } from "@/lib/api";
import { Compare } from "@/lib/compare";
import { Source, Sources } from "@/lib/sources";
import { api, Badge, CaseTabs, Head, Loading, Menu, Problem, Select, useAction, useMe, useTools } from "@/lib/ui";

interface Line { id: string; k: string; text: string; sources: Source[]; lost: number }
interface Version { n: number; origin: "ai" | "person"; as_role: Role; by: string; created_at: string; approved_by: string | null; approved_at: string | null }
const KIND: [string, string][] = [["para", "Numbered paragraph"], ["plain", "Unnumbered line"], ["head", "Heading"], ["title", "Title"], ["right", "Line on the right"], ["gap", "Gap to complete"]];
const who = (v: Version) => (v.origin === "ai" ? `AI, asked by ${v.by}` : `${v.by}, ${ROLE[v.as_role].toLowerCase()}`);

export default function Draft() {
  const { id, draft } = useParams<{ id: string; draft: string }>(), router = useRouter(), me = useMe(), { toast, confirm } = useTools(), [v, setV] = useState(0), [against, setAgainst] = useState(0), [edit, setEdit] = useState<{ base: number; lines: Line[] } | null>(null), a = useAction();
  const base = `/matters/${id}/drafts/${draft}`, { data: d, error, reload } = useApi(base + (v ? `?v=${v}` : "")), { data: old } = useApi(against ? `${base}?v=${against}` : null), busy = working(d?.job), dirty = !!edit;
  useEffect(() => { if (!busy) return; const t = setInterval(reload, 2000); return () => clearInterval(t); }, [busy, reload]);
  useEffect(() => { if (!dirty) return; const f = (e: BeforeUnloadEvent) => e.preventDefault(); addEventListener("beforeunload", f); return () => removeEventListener("beforeunload", f); }, [dirty]);
  if (error && !d) return <Problem>{error === "Not found." ? "This draft does not exist, or you are not assigned to the case." : error}</Problem>;
  if (!d) return <Loading />;
  const c = d.matter, versions: Version[] = d.versions, last = versions[0]?.n ?? 0, cur = versions.find((x) => x.n === d.n), newest = d.n === last, lead = me.role === "partner" || me.role === "senior", lawyer = lead || me.role === "junior", ever = versions.some((x) => x.approved_by), lines: Line[] = d.lines;
  const unsourced = lines.filter((l) => l.k === "para" && !l.sources.length).length, numbers = new Map(lines.filter((l) => l.k === "para").map((l, i) => [l.id, i + 1]));
  const approve = () => confirm({ title: `Approve version ${d.n}?`, safe: true, action: "Approve", body: <>Your name will be recorded as the advocate who approved this text.{unsourced > 0 && <> <b>{unsourced === 1 ? "1 paragraph names no source." : `${unsourced} paragraphs name no source.`}</b> Check that {unsourced === 1 ? "it states" : "they state"} no fact that needs one.</>} Any later change makes a new version that is not approved.</>, run: async () => { await api(`${base}/versions/${d.n}/approve`, "POST"); await reload(); toast("Approved"); } });
  const save = () => a.run(async () => { await api(`${base}/versions`, "POST", { base: edit!.base, lines: edit!.lines.map((l) => ({ id: l.id, k: l.k, text: l.text, src: l.sources.map((s) => s.id) })) }); setEdit(null); setV(0); await reload(); toast("Saved as a new version"); });
  return <>
    <Head title={d.label} crumbs={[["/cases", "Cases"], [`/cases/${id}`, c.title], [`/cases/${id}/drafts`, "Drafts"]]} sub={`Format: ${d.format_name}${d.answers ? `. Answers: ${d.answers}` : ""}`} tags={cur && !edit && (cur.approved_by ? <Badge tone="good">Approved by {cur.approved_by}</Badge> : <Badge tone="warn">Not approved</Badge>)}>
      {!edit && <>
        {cur && <a className="button" href={`/api${base}/word?v=${d.n}`}><Download size={16} />Word</a>}
        {cur && newest && !against && lawyer && <button onClick={() => { setEdit({ base: d.n, lines }); }}><Pencil size={16} />Edit</button>}
        {cur && newest && !against && lead && !cur.approved_by && <button className="primary" disabled={!!d.stops.length} onClick={approve}><BadgeCheck size={16} />Approve</button>}
        <Menu label="More actions for this draft" items={[...(cur ? [{ label: "Word with sources, for the office", icon: FileText, href: `/api${base}/word?v=${d.n}&notes=1` }] : []), ...(lead || (d.mine && !ever) ? [{ label: "Delete draft", icon: Trash2, danger: true, run: () => confirm({ title: "Delete this draft?", body: "All its versions will be deleted for everyone.", action: "Delete", run: async () => { await api(base, "DELETE"); router.push(`/cases/${id}/drafts`); toast("Draft deleted"); } }) }] : [])]} /></>}
    </Head>
    <CaseTabs id={id} />
    {!edit && a.note}
    {busy && <p className="note info" role="status"><Badge tone="info" busy>Drafting</Badge>The AI is writing the first draft. This can take several minutes. You can leave this page.</p>}
    {!busy && !cur && <div className="note bad"><p>The draft was not written. {d.job?.message}</p>{lawyer && c.ai_allowed && <p style={{ marginTop: 10 }}><button disabled={a.busy} onClick={() => a.run(async () => { await api(base + "/again", "POST"); await reload(); })}><RotateCcw size={16} />Try again</button></p>}</div>}
    {cur && d.job?.message && d.n === 1 && !edit && <p className="note plain">{d.job.message}</p>}
    {cur && !edit && !newest && <p className="note plain">You are reading version {d.n}. The newest is version {last}.</p>}
    {cur && !edit && newest && !cur.approved_by && d.stops.length > 0 && <p className="note warnish">Before approval: {d.stops.join(", ")}.</p>}
    {cur && <div className="cols draft">
      <section className="panel"><div className="body">{edit ? <><Editor lines={edit.lines} set={(l) => setEdit({ ...edit, lines: l })} /><div className="savebar">{a.note}<button onClick={() => confirm({ title: "Discard your changes?", body: "What you changed since you started editing will be lost.", action: "Discard", run: async () => setEdit(null) })}>Cancel</button><button className="primary" disabled={a.busy} onClick={save}>{a.busy ? "Saving…" : "Save new version"}</button></div></>
        : against ? old?.n === against ? <Compare from={old.lines} to={lines} /> : <Loading />
        : <div className="sheetish">{lines.map((l) => <div key={l.id} className={`ln k-${l.k}`}>{l.k === "gap" ? <p><Badge tone="warn">To complete</Badge> {l.text}</p> : <p>{l.k === "para" && <span className="no">{numbers.get(l.id)}.</span>}{l.text}</p>}
          {l.k === "para" && <Shown id={id} l={l} />}</div>)}</div>}</div></section>
      <aside><section className="panel"><header><h2>Versions</h2></header><div className="body"><ul className="vers">{versions.map((x) => <li key={x.n}><button aria-current={x.n === d.n ? "true" : undefined} disabled={!!edit} onClick={() => { setAgainst(0); setV(x.n === last ? 0 : x.n); }}><span><b>Version {x.n}</b><small>{who(x)}<br />{day(x.created_at)}</small></span>{x.approved_by && <Badge tone="good">Approved</Badge>}</button></li>)}</ul>
        {versions.length > 1 && !edit && <Select label="Compare with" value={against} onChange={(e) => setAgainst(Number(e.target.value))}><option value={0}>Do not compare</option>{versions.filter((x) => x.n !== d.n).map((x) => <option key={x.n} value={x.n}>Version {x.n}</option>)}</Select>}
        {against > 0 && <p className="soft key"><GitCompareArrows size={14} /> <ins>Added</ins> and <del>removed</del> since version {against}</p>}</div></section>
        {d.note && <section className="panel"><header><h2>Instructions given</h2></header><div className="body"><p className="long">{d.note}</p></div></section>}</aside>
    </div>}
  </>;
}
/** Sources are folded away so the draft reads as a document, except where something is wrong. */
function Shown({ id, l }: { id: string; l: Line }) {
  const bad = l.lost > 0 || l.sources.some((s) => s.check === "missing" || s.doNotQuote);
  if (!l.sources.length && !l.lost) return <p className="nosrc">No source</p>;
  return <details open={bad}><summary>{l.sources.length === 1 ? "1 source" : `${l.sources.length} sources`}</summary>{l.lost > 0 && <p><Badge tone="bad">A paper it rested on was deleted</Badge></p>}<Sources id={id} list={l.sources} none={false} /></details>;
}

function Editor({ lines, set }: { lines: Line[]; set: (l: Line[]) => void }) {
  const fresh = useRef(""), put = (i: number, l: Partial<Line>) => set(lines.map((x, j) => (j === i ? { ...x, ...l } : x)));
  const move = (i: number, by: number) => { const l = [...lines], [x] = l.splice(i, 1); l.splice(i + by, 0, x!); set(l); };
  const add = (i: number) => { const l = [...lines]; fresh.current = "p" + crypto.getRandomValues(new Uint32Array(2)).reduce((s, n) => s + n.toString(36), ""); l.splice(i + 1, 0, { id: fresh.current, k: "para", text: "", sources: [], lost: 0 }); set(l); };
  return <ul className="edit">{lines.map((l, i) => <li key={l.id} className={`k-${l.k}`}>
    <div className="row"><select aria-label={`Kind of line ${i + 1}`} value={l.k} onChange={(e) => put(i, { k: e.target.value })}>{KIND.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select><span>
      <button type="button" className="icon" aria-label={`Move line ${i + 1} up`} disabled={!i} onClick={() => move(i, -1)}><ArrowUp size={16} /></button><button type="button" className="icon" aria-label={`Move line ${i + 1} down`} disabled={i === lines.length - 1} onClick={() => move(i, 1)}><ArrowDown size={16} /></button>
      <button type="button" className="icon" aria-label={`Remove line ${i + 1}`} disabled={lines.length === 1} onClick={() => set(lines.filter((_, j) => j !== i))}><Trash2 size={16} /></button><button type="button" className="icon" aria-label={`Add a paragraph after line ${i + 1}`} onClick={() => add(i)}><Plus size={16} /></button></span></div>
    <textarea aria-label={`Text of line ${i + 1}`} value={l.text} autoFocus={l.id === fresh.current} maxLength={20000} rows={1} onChange={(e) => put(i, { text: e.target.value })} />
    {l.k === "para" && l.sources.length > 0 && <ul className="chips">{l.sources.map((s) => <li key={s.id}><Badge tone={s.check === "missing" || s.doNotQuote ? "bad" : "plain"}>{s.title}, page {s.page}</Badge><button type="button" className="icon" aria-label={`Remove the source ${s.title}, page ${s.page}`} onClick={() => put(i, { sources: l.sources.filter((x) => x.id !== s.id) })}><X size={14} /></button></li>)}</ul>}
  </li>)}</ul>;
}
