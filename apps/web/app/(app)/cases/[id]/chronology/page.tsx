"use client";
import { CalendarDays, Check, ChevronDown, CircleSlash, Download, FileText, ListChecks, Pencil, Plus, Scale, Sparkles, Undo2, Users } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { day, plural, Tone, useApi, working } from "@/lib/api";
import { api, Badge, CaseTabs, Dialog, Empty, Field, Form, Head, Loading, Menu, Panel, Problem, Select, Switch, useAction, useMe, useTools } from "@/lib/ui";

type Kind = "event" | "point" | "party" | "dispute" | "summary";
interface Source { id: string; doc: string; title: string; page: number; quote: string; check: "found" | "ai" | "missing"; doNotQuote: boolean }
interface Entry { id: string; kind: Kind; body: Record<string, string>; first: Record<string, string> | null; origin: "ai" | "person"; state: "new" | "accepted" | "rejected"; by: string | null; at: string | null; dateSeen: boolean; sources: Source[] }
const BASIS: [string, string][] = [["record", "On record"], ["ours", "Our side"], ["theirs", "Other side"], ["both", "Both sides"], ["unclear", "Not clear"]];
const TYPE: [string, string, Tone][] = [["Deadline", "Deadline, to be confirmed", "bad"], ["Contradiction", "Contradiction", "warn"], ["Weakness", "Weakness", "warn"], ["Missing", "Missing paper", "info"], ["Handling", "Handle with care", "plain"]];
const CHECK: Record<Source["check"], [Tone, string, string]> = { found: ["good", "Quote found", "These words are on the page."], ai: ["info", "Found in AI reading", "These words are in the AI's reading of a scan. Compare them with the page picture."], missing: ["bad", "Quote not found", "These words are not on the page. Do not rely on this source."] };
const ADD: Record<Kind, string> = { event: "Add event", point: "Add point", party: "Add party", dispute: "Add dispute", summary: "Write summary" };
const TABS: [string, Kind[]][] = [["Events", ["event"]], ["Points to check", ["point"]], ["Parties and disputes", ["party", "dispute"]], ["Summary", ["summary"]]];
const show = (d?: string) => (d ? day(d + "T00:00:00") : "Undated");

export default function Chronology() {
  const { id } = useParams<{ id: string }>(), me = useMe(), { toast, confirm } = useTools(), { data: c, error, reload } = useApi(`/matters/${id}/chronology`), a = useAction(), lawyer = ["partner", "senior", "junior"].includes(me.role);
  const [tab, setTab] = useState(0), [only, setOnly] = useState("all"), [open, setOpen] = useState<{ kind: Kind; entry?: Entry } | "word" | null>(null), busy = working(c?.job);
  useEffect(() => { if (!busy) return; const t = setInterval(reload, 2000); return () => clearInterval(t); }, [busy, reload]);
  if (error && !c) return <Problem>{error === "Not found." ? "This case does not exist, or you are not assigned to it." : error}</Problem>;
  if (!c) return <Loading />;
  const base = `/matters/${id}/chronology`, items: Entry[] = c.items, count = (k: Kind[]) => items.filter((i) => k.includes(i.kind) && i.state !== "rejected").length, fresh = items.filter((i) => i.state === "new").length;
  const list = (k: Kind) => items.filter((i) => i.kind === k && (only === "all" ? i.state !== "rejected" : i.state === only));
  const run = () => confirm({ title: items.length ? "Run the AI again?" : "Make a chronology with AI?", safe: true, action: "Send to AI", run: async () => { await api(base + "/run", "POST"); await reload(); },
    body: <>The text of {plural(c.ready, "page")} will be sent to the outside AI service.{items.length > 0 && " Everything you have accepted, edited, rejected or added stays as it is. Only suggestions nobody has reviewed are replaced."}{c.unread > 0 && ` ${plural(c.unread, "page")} not read yet will be left out.`}{c.kept > 0 && ` ${plural(c.kept, "paper")} kept from AI will be left out.`}</> });
  const review = (e: Entry, state: Entry["state"], said: string) => a.run(async () => { await api(`${base}/entries/${e.id}`, "PATCH", { state }); await reload(); toast(said); });
  const act = (e: Entry) => lawyer && <span className="review">
    {e.state === "new" && <button disabled={a.busy} onClick={() => review(e, "accepted", "Accepted")}><Check size={16} />Accept</button>}
    <Menu label={`Actions for ${e.body.title ?? e.body.text}`} items={[{ label: "Edit", icon: Pencil, run: () => setOpen({ kind: e.kind, entry: e }) },
      ...(e.state === "rejected" ? [{ label: "Accept after all", icon: Undo2, run: () => review(e, "accepted", "Accepted") }] : [{ label: "Reject", icon: CircleSlash, danger: true, run: () => review(e, "rejected", "Rejected. You can find it under “Rejected”.") }])]} /></span>;
  const none = (icon: any, title: string, kind: Kind) => <Empty icon={icon} title={only === "new" ? "Nothing left to review here" : only === "rejected" ? "Nothing rejected" : title}>{only === "all" && lawyer && <button onClick={() => setOpen({ kind })}><Plus size={16} />{ADD[kind]}</button>}</Empty>;
  const block = (e: Entry, tags: React.ReactNode, title: string, more?: React.ReactNode) => <li key={e.id} className="entry"><div><p className="line">{tags}<State e={e} /></p><h3>{title}</h3>{more}<Sources id={id} e={e} /></div>{act(e)}</li>;
  const adding = TABS[tab]![1][0]!;
  return <>
    <Head title={c.title} crumbs={[["/cases", "Cases"]]} sub={[c.case_number, c.court].filter(Boolean).join(", ")}>
      {items.length > 0 && <button onClick={() => setOpen("word")}><Download size={16} />Export to Word</button>}
      {lawyer && c.ai && c.ai_allowed && <button className={items.length ? "ai" : "primary"} disabled={busy || a.busy || !c.ready} onClick={run}><Sparkles size={16} />{items.length ? "Run AI again" : "Make with AI"}</button>}
    </Head>
    <CaseTabs id={id} />
    {a.note}
    {busy && <p className="note info" role="status"><Badge tone="info" busy>{c.job.total > 1 ? `Part ${c.job.done + 1} of ${c.job.total}` : "Working"}</Badge>The AI is reading the case. This can take several minutes. You can leave this page.</p>}
    {!busy && c.job?.status === "failed" && <p className="note bad" role="status">The last run did not finish. {c.job.message}</p>}
    {!busy && c.job?.status === "done" && c.job.message && <p className="note plain">Last run on {day(c.job.finished_at)}: {c.job.message}</p>}
    {!busy && c.changed && items.length > 0 && <p className="note plain">Papers were added or corrected after the last run. They may not be reflected here.</p>}
    {!c.ai_allowed && <p className="note plain">AI is off for this case. {items.length ? "You can still review and add entries." : "You can build the chronology by hand, or a partner or senior advocate can allow AI on the Documents page."}</p>}
    <div className="bar"><div className="seg" role="group" aria-label="Show">{TABS.map(([l, k], i) => <button key={l} aria-pressed={tab === i} onClick={() => setTab(i)}>{l}<span>{count(k)}</span></button>)}</div>
      <div className="acts"><span className="select"><select aria-label="Which entries" value={only} onChange={(e) => setOnly(e.target.value)}><option value="all">All entries</option><option value="new">To review ({fresh})</option><option value="accepted">Accepted</option><option value="rejected">Rejected</option></select><ChevronDown size={16} aria-hidden="true" /></span>
        {lawyer && <button onClick={() => setOpen({ kind: adding })}><Plus size={16} />{ADD[adding]}</button>}</div></div>
    {tab === 0 && (list("event").length ? <div className="grid"><table className="chron"><thead><tr><th>Date</th><th>Event</th><th>Asserted by</th><th>Review</th>{lawyer && <th><span className="hide">Actions</span></th>}</tr></thead><tbody>{list("event").map((e) => <tr key={e.id}>
      <td className="when date"><b>{show(e.body.date)}</b>{!e.dateSeen && <Badge tone="warn">Check date</Badge>}</td>
      <td className="what"><p>{e.body.text}</p><Sources id={id} e={e} /></td>
      <td data-l="Asserted by" className="when">{BASIS.find(([k]) => k === e.body.basis)?.[1]}</td><td data-l="Review"><State e={e} /></td>{lawyer && <td className="acting">{act(e)}</td>}</tr>)}</tbody></table></div>
      : <section className="panel">{none(CalendarDays, "No events yet", "event")}</section>)}
    {tab === 1 && <Panel flush>{list("point").length ? <ul>{list("point").map((e) => { const [, l, t] = TYPE.find(([k]) => k === e.body.type) ?? TYPE[1]!; return block(e, <Badge tone={t}>{l}</Badge>, e.body.title!, <p>{e.body.text}</p>); })}</ul> : none(ListChecks, "No points to check yet", "point")}</Panel>}
    {tab === 2 && <><Panel title="Parties" flush>{list("party").length ? <ul>{list("party").map((e) => block(e, null, e.body.text!, e.body.role && <p className="soft">{e.body.role}</p>))}</ul> : none(Users, "No parties listed yet", "party")}</Panel>
      <Panel title="Facts in dispute" flush action={lawyer && <button onClick={() => setOpen({ kind: "dispute" })}><Plus size={16} />{ADD.dispute}</button>}>{list("dispute").length ? <ul>{list("dispute").map((e) => block(e, null, e.body.text!, <dl className="sides"><div><dt>Our side</dt><dd>{e.body.ours || "Not stated"}</dd></div><div><dt>Other side</dt><dd>{e.body.theirs || "Not stated"}</dd></div></dl>))}</ul> : none(Scale, "No disputed facts listed yet", "dispute")}</Panel></>}
    {tab === 3 && <Panel flush>{list("summary").length ? <ul>{list("summary").map((e) => block(e, null, "Summary of the case", <p className="long">{e.body.text}</p>))}</ul> : none(FileText, "No summary yet", "summary")}</Panel>}
    {open === "word" && <Export base={base} fresh={fresh} onClose={() => setOpen(null)} />}
    {open && open !== "word" && <Edit {...open} base={base} docs={c.documents} onClose={() => setOpen(null)} done={async () => { await reload(); toast(open.entry ? "Saved and accepted" : "Added"); setOpen(null); }} />}
  </>;
}

const State = ({ e }: { e: Entry }) => <span className="state"><Badge tone={e.state === "new" ? "warn" : e.state === "accepted" ? "good" : "plain"}>{e.state === "new" ? "To review" : e.state === "accepted" ? "Accepted" : "Rejected"}</Badge>{e.by && <small>{e.first ? "Edited by " : e.origin === "person" ? "By " : ""}{e.by}</small>}</span>;
function Sources({ id, e }: { id: string; e: Entry }) {
  if (!e.sources.length) return e.kind === "summary" || (e.kind === "point" && e.body.type === "Missing") ? null : <p className="src"><Badge tone="warn">No source</Badge></p>;
  return <ul className="src">{e.sources.map((s) => { const [tone, label, say] = CHECK[s.check]; return <li key={s.id}><Link href={`/cases/${id}/documents/${s.doc}?page=${s.page}&source=${s.id}`}>{s.title}, page {s.page}</Link><Badge tone={tone}><span title={say}>{label}</span></Badge>{s.doNotQuote && <Badge>Do not quote</Badge>}<q>{s.quote}</q></li>; })}</ul>;
}

function Edit({ kind, entry, base, docs, onClose, done }: { kind: Kind; entry?: Entry; base: string; docs: { id: string; title: string; pages: number }[]; onClose: () => void; done: () => Promise<void> }) {
  const b = entry?.body ?? {}, [cite, setCite] = useState(false), first = entry?.first, papers = docs.filter((d) => d.pages);
  const area = (name: string, label: string, rows: number, optional = false) => <label className="field"><span>{label}{optional && <em> (optional)</em>}</span><textarea name={name} rows={rows} required={!optional} maxLength={4000} defaultValue={b[name]} /></label>;
  return <Dialog title={entry ? "Edit entry" : ADD[kind]} onClose={onClose}><Form label={entry ? "Save and accept" : "Add"} onCancel={onClose} onDone={() => {}} submit={async (v) => {
    const { doc, page, quote, ...body } = v;
    await api(entry ? `${base}/entries/${entry.id}` : `${base}/entries`, entry ? "PATCH" : "POST", { ...body, ...(!entry && { kind }), ...(cite && { sources: [{ doc, page: Number(page), quote }] }) }); await done();
  }}>
    {kind === "event" && <><div className="two"><Field label="Date" name="date" type="date" optional defaultValue={b.date} /><Select label="Asserted by" name="basis" defaultValue={b.basis ?? "record"}>{BASIS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></div>{area("text", "What happened", 3)}</>}
    {kind === "point" && <><Select label="Kind" name="type" defaultValue={b.type ?? "Weakness"}>{TYPE.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select><Field label="Short title" name="title" maxLength={300} defaultValue={b.title} />{area("text", "Explanation", 4)}</>}
    {kind === "party" && <><Field label="Name" name="text" maxLength={300} defaultValue={b.text} /><Field label="Role" name="role" optional maxLength={300} defaultValue={b.role} hint="For example: Plaintiff, or Witness to the agreement" /></>}
    {kind === "dispute" && <>{area("text", "Question in dispute", 2)}{area("ours", "What our side says", 2, true)}{area("theirs", "What the other side says", 2, true)}</>}
    {kind === "summary" && area("text", "Summary", 10)}
    {first && <details><summary>What the AI first wrote</summary><p className="soft">{[first.date && show(first.date), first.title, first.text].filter(Boolean).join(". ")}</p></details>}
    {cite ? <fieldset><legend>Source</legend><div className="two"><Select label="Document" name="doc">{papers.map((d) => <option key={d.id} value={d.id}>{d.title}</option>)}</Select><Field label="Page" name="page" type="number" min={1} defaultValue={1} /></div>
      <Field label="Exact words on the page" name="quote" maxLength={1000} hint="Copy them from the page text. They are checked when you save." /></fieldset>
      : papers.length > 0 && <div><button type="button" onClick={() => setCite(true)}><Plus size={16} />Add a source</button></div>}
  </Form></Dialog>;
}
function Export({ base, fresh, onClose }: { base: string; fresh: number; onClose: () => void }) {
  const [full, setFull] = useState(false), [all, setAll] = useState(false);
  return <Dialog title="Export to Word" onClose={onClose}><div className="fields">
    <Select label="What to export" value={full ? "1" : ""} onChange={(e) => setFull(!!e.target.value)}><option value="">List of dates</option><option value="1">Full case note, for the office only</option></Select>
    <p className="soft">{full ? "Includes the summary, disputes, weaknesses and other points to check. It is confidential." : "Dates and events only. Events that rest on a “Do not quote” paper are left out."}</p>
    {fresh > 0 && <Switch label="Include entries nobody has reviewed" hint={`${plural(fresh, "entry", "entries")} to review. They will be marked “Not reviewed”.`} checked={all} onChange={setAll} />}</div>
    <div className="foot"><button onClick={onClose}>Cancel</button><a className="button primary" href={`/api${base}/word?full=${full ? 1 : 0}&unreviewed=${all ? 1 : 0}`} onClick={onClose}><Download size={16} />Download</a></div></Dialog>;
}
