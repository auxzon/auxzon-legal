"use client";
import { BadgeCheck, Download, Pencil, RotateCcw, Sparkles, Trash2 } from "lucide-react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";
import { day, plural, useApi, working } from "@/lib/api";
import { Book, BookDialog, Checked, force, onDay } from "@/lib/library";
import { Digest } from "@/lib/digest";
import { api, Badge, Head, Loading, Menu, Panel, Problem, useAction, useMe, useTools } from "@/lib/ui";
import { blank, marked, Pager, Picture } from "@/lib/viewer";

export default function Page() { return <Suspense><Item /></Suspense>; }
function Item() {
  const { item } = useParams<{ item: string }>(), base = `/library/${item}`, me = useMe(), router = useRouter(), q = useSearchParams(), { toast, confirm } = useTools(), a = useAction(), [edit, setEdit] = useState(false);
  const { data: d, error, reload } = useApi<Book & { ai: boolean; list: { n: number; how: string }[] }>(base), busy = working(d?.job);
  useEffect(() => { if (!busy) return; const t = setInterval(reload, 1500); return () => clearInterval(t); }, [busy, reload]);
  if (error && !d) return <Problem>{error === "Not found." ? "This file does not exist, or nobody has checked it yet." : error}</Problem>;
  if (!d) return <Loading />;
  const lead = me.role === "partner" || me.role === "senior", may = lead || (d.mine && me.role === "junior"), n = Math.min(Math.max(1, Math.trunc(Number(q.get("page"))) || 1), d.list.length || 1), here = d.list[n - 1], from = q.get("from"), picture = d.mime === "application/pdf" || d.mime.startsWith("image/"), act = d.kind === "act";
  const check = () => confirm({ title: "Mark this file as checked?", safe: true, action: "Mark as checked", body: <>Do this only if you have compared the file with its source, and the name, {act ? "number and dates" : "court, date and citation"} above are right. Everyone in the firm can then read it, and it counts as a verified authority in research answers. Your name is shown.{d.unread > 0 && <> <b>{plural(d.unread, "page")} not read yet. If AI reads {d.unread === 1 ? "it" : "them"} later, the file has to be checked again.</b></>}</>,
    run: async () => { try { await api(`${base}/check`, "POST", { rev: d.rev }); toast("Marked as checked"); } finally { await reload(); } } });
  const read = () => a.run(async () => { await api(`${base}/read`, "POST"); await reload(); });
  return <>
    <Head title={d.title} crumbs={[["/library", "Judgments and Acts"]]} tags={<><Badge>{act ? "Act or rules" : "Judgment"}</Badge><Checked x={d} /></>} sub={[d.court, onDay(d.date), d.citation, act && force(d)].filter(Boolean).join(", ") || undefined}>
      {me.mayDownload && <a className="button" href={`/api${base}/file`}><Download size={16} />Download</a>}
      {may && d.unread > 0 && d.ai && picture && <button className="ai" disabled={busy || a.busy} onClick={read}><Sparkles size={16} />Read {plural(d.unread, "page")} with AI</button>}
      {lead && !d.checker && d.pages > d.unread && !busy && <button className="primary" onClick={check}><BadgeCheck size={16} />Mark as checked</button>}
      {may && <Menu label="Actions for this file" items={[{ label: "Edit details", icon: Pencil, run: () => setEdit(true) }, ...(lead || !d.checker ? [{ label: "Delete", icon: Trash2, danger: true, run: () => confirm({ title: `Delete ${d.title}?`, body: "The file will be deleted for the whole firm. Research answers that quote it will say that it is gone. This cannot be undone.", action: "Delete", run: async () => { await api(base, "DELETE"); toast("File deleted"); router.push("/library"); } }) }] : [])]} />}</Head>
    {a.note}
    {d.later && <p className="note bad"><b>Later:</b> {d.later}</p>}
    {!d.checker && !busy && d.pages > 0 && <p className="note warnish">{lead ? "Nobody has compared this file with its source. Until you check it, only partners, senior advocates and the person who added it can see it." : "Only you, partners and senior advocates can see this until one of them checks it."}</p>}
    {!d.list.length && (busy ? <Loading rows={3} /> : <div className="note bad"><p>{d.job?.message || "This file could not be read."}</p>{may && <p style={{ marginTop: 10 }}><button disabled={a.busy} onClick={read}><RotateCcw size={16} />Try reading it again</button></p>}</div>)}
    {here && <div className={picture ? "viewer" : "viewer one"}><Pager n={n} pages={d.list} go={(p) => router.replace(`/library/${item}?page=${p}`, { scroll: false })} />{picture && <Picture key={n} src={`/api${base}/pages/${n}/picture`} n={n} />}<Words key={`${n}-${here.how}-${from}`} base={base} n={n} from={from} /></div>}
    {!act && d.pages > 0 && <Digest item={item} ai={d.ai} ready={d.pages > d.unread} />}
    <Panel title="Details"><dl className="facts wide-facts">{([["Subject", d.subject], ["Where the file is from", d.source], ["Added by", `${d.by}, ${day(d.at)}`], ["Checked by", d.checker && `${d.checker}, ${day(d.checkedAt!)}`]] as [string, string | null][]).filter(([, v]) => v).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl></Panel>
    {edit && <BookDialog old={d} onClose={async (x) => { setEdit(false); if (x) { await reload(); toast("Saved. It has to be checked again."); } }} />}
  </>;
}
function Words({ base, n, from }: { base: string; n: number; from: string | null }) {
  const { data: p, error } = useApi<{ how: string; text: string; mark?: [number, number] | null }>(`${base}/pages/${n}${from ? `?from=${encodeURIComponent(from)}` : ""}`), spot = useRef<HTMLElement>(null), at = p?.mark;
  useEffect(() => { spot.current?.scrollIntoView({ block: "center" }); }, [at?.[0]]);
  if (error && !p) return <Problem>{error}</Problem>;
  if (!p) return <section className="words"><Loading rows={4} /></section>;
  return <section className="words" aria-label={`Text of page ${n}`}><div className="how"><Badge tone={blank(p.how) ? "warn" : p.how === "ai" ? "info" : "good"}>{blank(p.how) ? "Not read" : p.how === "ai" ? "Read by AI" : "From the file"}</Badge><span>{blank(p.how) ? "This page is a picture and has not been read." : p.how === "ai" ? "Compare it with the page before you quote it." : "This text was stored in the file itself."}</span></div>
    {at === null && <p className="note bad">The quoted words are not on this page as it reads now.</p>}
    {p.text ? <div className="text">{at ? <>{marked(p.text.slice(0, at[0]))}<mark ref={spot} className="spot">{p.text.slice(...at)}</mark>{marked(p.text.slice(at[1]))}</> : marked(p.text)}</div> : <p className="text soft">{blank(p.how) ? "There is no text for this page yet." : "Nothing is written on this page."}</p>}</section>;
}
