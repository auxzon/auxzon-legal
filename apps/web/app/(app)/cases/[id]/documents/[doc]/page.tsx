"use client";
import { BookOpenText, CalendarSearch, ChevronLeft, ChevronRight, Download, FileSearch, GitCompareArrows, ListChecks, Tag, RotateCcw, Sparkles, LoaderCircle } from "lucide-react";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";
import { day, plural, reading, Tone, useApi, working } from "@/lib/api";
import { Kind, Review, TYPES } from "@/lib/papers";
import { api, Badge, Dialog, Form, Head, Loading, Problem, Select, useAction, useMe, useTools, useUnsaved } from "@/lib/ui";

const HOW: Record<string, [Tone, string, string]> = {
  file: ["good", "From the file", "This text was stored in the file itself."], ai: ["info", "Read by AI", "Compare it with the page before relying on it."],
  scan: ["warn", "Not read", "This page is a picture and has not been read."], font: ["warn", "Not read", "This page uses an old font that turns into wrong letters, so its text cannot be used. AI can read it from the picture."],
};
/** Words the AI could not read stand out, so they are checked first. */
const marked = (t: string) => t.split(/(\[unclear\])/i).map((x, i) => (i % 2 ? <mark key={i} className="unclear">{x}</mark> : x));
const blank = (how: string) => how === "scan" || how === "font";
export default function Page() { return <Suspense><Paper /></Suspense>; }
function Paper() {
  const { id, doc } = useParams<{ id: string; doc: string }>(), me = useMe(), router = useRouter(), base = `/matters/${id}/documents/${doc}`;
  const { data: d, error, reload } = useApi(base), a = useAction(), [editing, setEditing] = useState(false), [typing, setTyping] = useState(false), { toast } = useTools(), lawyer = ["partner", "senior", "junior"].includes(me.role), busy = working(d?.job);
  const n = Math.min(Math.max(1, Math.trunc(Number(useSearchParams().get("page"))) || 1), d?.pages.length || 1), here = d?.pages[n - 1], source = useSearchParams().get("source"), asked = useSearchParams().get("view"), view = asked === "summary" || asked === "clauses" ? asked : "pages";
  useEffect(() => { if (!busy) return; const t = setInterval(reload, 2000); return () => clearInterval(t); }, [busy, reload]);
  if (error && !d) return <Problem>{error === "Not found." ? "This document does not exist, or you are not assigned to its case." : error}</Problem>;
  if (!d) return <Loading />;
  const go = (p: number) => router.replace(`/cases/${id}/documents/${doc}?page=${p}`, { scroll: false }), picture = d.mime === "application/pdf" || d.mime.startsWith("image/");
  const read = (pages?: number[]) => api(base + "/read", "POST", pages ? { pages } : {}).then(reload);
  const count = (f: (how: string) => boolean) => d.pages.filter((p: any) => f(p.how)).length, unread = count(blank), ai = d.ai && d.ai_allowed && !d.no_ai && lawyer && picture;
  const r = reading({ pages: d.pages.length, unread, unchecked: count((h) => h === "ai"), job: d.job });
  return <>
    <Head title={d.title} crumbs={[["/cases", "Cases"], [`/cases/${id}`, d.matter]]} tags={<>{d.type && <Badge>{d.type}</Badge>}<Badge tone={r.tone} busy={busy}>{r.label}</Badge>{d.do_not_quote && <Badge>Do not quote</Badge>}{d.no_ai && <Badge>Kept from AI</Badge>}</>} sub={r.note}>
      {d.ai && d.ai_allowed && !d.no_ai && lawyer && !me.supportUntil && d.pages.length > unread && ["", "Order", "Judgment", "Court process", "Other"].includes(d.type) && <button className="ai" disabled={busy || a.busy} title="AI looks for the next date and directions in this order" onClick={() => a.run(async () => { await api(base + "/order", "POST"); router.push(`/cases/${id}/hearings`); })}><CalendarSearch size={16} />Read as an order</button>}
      <Link className="button" href={`/cases/${id}/documents/compare?a=${doc}&b=`}><GitCompareArrows size={16} />Compare</Link>
      <a className="button" href={`/api${base}/file`}><Download size={16} />Download</a>
      {ai && unread > 0 && <button className="ai" disabled={busy || a.busy} onClick={() => a.run(() => read())}><Sparkles size={16} />Read {plural(unread, "page")} with AI</button>}
    </Head>
    {a.note}
    <div className="bar"><nav className="seg" aria-label="Parts of this paper">{([["pages", "Pages", BookOpenText], ["summary", "Summary", FileSearch], ["clauses", "Clause review", ListChecks]] as const).map(([k, l, Icon]) => <button key={k} aria-pressed={view === k} disabled={editing && k !== "pages"} onClick={() => router.replace(`/cases/${id}/documents/${doc}${k === "pages" ? "" : `?view=${k}`}`, { scroll: false })}><Icon size={15} aria-hidden="true" />{l}</button>)}</nav>
      {lawyer && !me.supportUntil && <button className="quiet" onClick={() => setTyping(true)}><Tag size={15} />{d.type ? d.type_ai ? "Type chosen by AI. Check it" : "Change the type" : "Set the type"}</button>}</div>
    {typing && <Dialog title="What kind of paper is this?" onClose={() => setTyping(false)}><Form label="Save" onCancel={() => setTyping(false)} submit={async ({ type }) => { await api(base, "PATCH", { type }); await reload(); setTyping(false); toast("Type saved"); }}><Select label="Type" name="type" defaultValue={d.type}><option value="">Not set</option>{TYPES.map((t) => <option key={t}>{t}</option>)}</Select><p className="soft">What you choose stays, also when AI reads the paper again.</p></Form></Dialog>}
    {view !== "pages" && <Review key={view} id={id} doc={doc} kind={view as Kind} done={reload} off={!d.ai ? "AI is not set up on this server." : !d.ai_allowed ? "AI is off for this case. A partner or senior advocate can allow it on the case’s Overview page." : d.no_ai ? "This paper is kept from AI." : d.pages.length === unread ? "No page of this paper has been read yet. Read it first." : ""} />}
    {view === "pages" && !d.pages.length && (busy ? <Loading rows={3} /> : <button onClick={() => a.run(() => api(base + "/retry", "POST").then(reload))}><RotateCcw size={16} />Try reading it again</button>)}
    {view === "pages" && here && <div className={picture ? "viewer" : "viewer one"}>
      <div className="tools"><nav className="pager" aria-label="Pages"><button className="icon" aria-label="Previous page" disabled={editing || n <= 1} onClick={() => go(n - 1)}><ChevronLeft size={18} /></button>
        <label>Page <select aria-label="Page" disabled={editing} value={n} onChange={(e) => go(Number(e.target.value))}>{d.pages.map((p: any) => <option key={p.n} value={p.n}>{p.n}{blank(p.how) ? ", not read" : p.how === "ai" ? ", to check" : ""}</option>)}</select> of {d.pages.length}</label>
        <button className="icon" aria-label="Next page" disabled={editing || n >= d.pages.length} onClick={() => go(n + 1)}><ChevronRight size={18} /></button></nav></div>
      {picture && <Picture key={n} src={`/api${base}/pages/${n}/picture`} n={n} />}
      <Text key={`${n}-${here.how}-${source}`} source={source} base={base} n={n} edit={lawyer} again={ai && !busy && !blank(here.how) ? () => read([n]) : undefined} done={reload} onEdit={setEditing} />
    </div>}
  </>;
}

function Picture({ src, n }: { src: string; n: number }) {
  const [state, setState] = useState<"wait" | "here" | "gone">("wait"), [again, setAgain] = useState(0), img = useRef<HTMLImageElement>(null);
  useEffect(() => { if (img.current?.complete && img.current.naturalWidth) setState("here"); }, []); // it can arrive before the page is ready to notice
  return <div className={`desk ${state}`}>{state === "gone" ? <p>The picture of this page could not be shown.<button onClick={() => { setState("wait"); setAgain(again + 1); }}>Try again</button></p>
    : <img ref={img} src={again ? `${src}?again=${again}` : src} alt={`Page ${n} as it looks in the file`} onLoad={() => setState("here")} onError={() => setState("gone")} />}{state === "wait" && <p role="status"><LoaderCircle size={16} className="spin" aria-hidden="true" />Loading the page</p>}</div>;
}
function Text({ base, n, source, edit, again, done, onEdit }: { onEdit: (on: boolean) => void; base: string; n: number; source: string | null; edit: boolean; again?: () => Promise<unknown>; done: () => Promise<unknown> }) {
  const { data: p, error, reload } = useApi(`${base}/pages/${n}${source ? `?source=${encodeURIComponent(source)}` : ""}`), { toast, confirm } = useTools(), [draft, setDraft] = useState<string | null>(null), [old, setOld] = useState(false), a = useAction(), spot = useRef<HTMLElement>(null), changed = draft !== null && draft !== p?.text, at: [number, number] | null | undefined = p?.mark;
  useUnsaved(changed); useEffect(() => { onEdit(draft !== null); return () => onEdit(false); }, [draft !== null]);
  useEffect(() => { spot.current?.scrollIntoView({ block: "center" }); }, [at?.[0]]);
  if (error && !p) return <Problem>{error}</Problem>;
  if (!p) return <section className="words"><Loading rows={4} /></section>;
  const unread = blank(p.how), [tone, label, say] = p.how === "person" ? ["good", "Checked", `Checked by ${p.by} on ${day(p.at)}.`] as [Tone, string, string] : HOW[p.how]!;
  const save = () => a.run(async () => { await api(`${base}/pages/${n}`, "PATCH", { text: draft }); setDraft(null); toast(`Page ${n} saved as checked`); await reload(); await done(); });
  return <section className="words" aria-label={`Text of page ${n}`}>
    <div className="how"><Badge tone={tone}>{label}</Badge><span>{say}</span></div>
    {at === null && draft === null && <p className="note bad">The quoted words are not on this page as it reads now.</p>}
    {draft !== null ? <textarea aria-label={`Text of page ${n}`} maxLength={100000} value={draft} autoFocus onChange={(e) => setDraft(e.target.value)} />
      : p.text ? <div className="text">{old && <p className="soft">Text before correction</p>}{old || !at ? marked(old ? p.before : p.text) : <>{marked(p.text.slice(0, at[0]))}<mark ref={spot} className="spot">{p.text.slice(...at)}</mark>{marked(p.text.slice(at[1]))}</>}</div> : <p className="text soft">{unread ? "There is no text for this page yet." : "Nothing is written on this page."}</p>}
    {a.note}
    <div className="foot">{draft !== null ? <><button onClick={() => setDraft(null)}>Cancel</button><button className="primary" disabled={a.busy} onClick={save}>{a.busy ? "Please wait…" : "Save as checked"}</button></> : <>
      {p.before !== null && <button onClick={() => setOld(!old)}>{old ? "Show the checked text" : "Show the text before correction"}</button>}
      {again && !old && <button onClick={() => confirm({ title: "Read this page with AI?", body: "The text shown now will be replaced by a new AI reading. You will need to check it again.", action: "Read with AI", safe: true, run: again })}>{p.how === "ai" ? "Read again with AI" : "Read with AI"}</button>}
      {edit && !old && <button className={p.how === "ai" ? "primary" : ""} onClick={() => setDraft(p.text)}>{unread ? "Type it in" : p.how === "ai" ? "Check or correct" : "Correct"}</button>}</>}</div>
  </section>;
}
