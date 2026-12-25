"use client";
import { BookMarked, Plus, Scale, Search, SearchX, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { FormEvent, useEffect, useState } from "react";
import { plural, useApi, working } from "@/lib/api";
import { Book, BookDialog, Checked, force, onDay } from "@/lib/library";
import { api, Empty, Head, Loading, Panel, Problem, Select, useAction, useMe, useTools } from "@/lib/ui";

interface Hit { doc: string; n: number; before: string; hit: string; after: string }
interface Found { words: string; total: number; files: number; unread: number; hits: Hit[] }
const flat = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").trim();
export default function Library() {
  const me = useMe(), router = useRouter(), { toast } = useTools(), { data, error, reload } = useApi<{ items: Book[] }>("/library"), a = useAction(), lawyer = ["partner", "senior", "junior"].includes(me.role);
  const [add, setAdd] = useState(false), [kind, setKind] = useState("all"), [court, setCourt] = useState(""), [year, setYear] = useState(""), [name, setName] = useState(""), [most, setMost] = useState(100), [r, setR] = useState<Found | null>(null);
  const all = data?.items ?? [], busy = all.some((x) => working(x.job)), when = (x: Book) => (x.date || x.from).slice(0, 4), of = (k: string) => all.filter((x) => k === "all" || (k === "check" ? !x.checker : x.kind === k));
  useEffect(() => { if (!busy) return; const t = setInterval(reload, 2000); return () => clearInterval(t); }, [busy, reload]);
  const w = flat(name).split(" ").filter(Boolean), few = of(kind).filter((x) => (!court || x.court === court) && (!year || when(x) === year)), rows = few.filter((x) => { const t = ` ${flat(`${x.title} ${x.citation} ${x.subject}`)}`; return w.every((y) => t.includes(` ${y}`)); });
  const list = (f: (x: Book) => string) => [...new Set(all.map(f).filter(Boolean))].sort(), at = new Map(all.map((x) => [x.id, x]));
  const go = (e: FormEvent) => { e.preventDefault(); a.run(async () => setR({ words: name, ...(await api<Omit<Found, "words">>("/library/search", "POST", { words: name, only: few.map((x) => x.id) })) })); };
  const button = lawyer && <button className="primary" onClick={() => setAdd(true)}><Plus size={17} />Add a file</button>, clear = () => { setR(null); setName(""); };
  return <>
    <Head title="Judgments and Acts" sub="Your firm’s own law library. Drafts are checked against it, and questions of law are answered from it">{lawyer && all.length > 0 && <Link className="button" href="/research"><Scale size={16} />Legal research</Link>}{button}</Head>
    {error && !data && <Problem>{error}</Problem>}
    {!data ? !error && <Loading /> : !all.length ? <section className="panel"><Empty icon={BookMarked} title="The library is empty">{lawyer ? <><p>Add the judgments and Acts your firm relies on, as files from a source you may use. The app comes with none of its own.</p>{button}</> : "Judgments and Acts appear here once an advocate has added and checked them."}</Empty></section> : <>
      <form className="find" role="search" onSubmit={go}><div className="search"><Search size={16} aria-hidden="true" /><input type="search" value={name} onChange={(e) => { setName(e.target.value); setR(null); }} required minLength={2} maxLength={200} aria-label="Name, citation or words" placeholder="Name, citation or subject. Press Search to look inside the files" /></div><button className="primary" disabled={a.busy}>{a.busy ? "Searching…" : "Search"}</button></form>{a.note}
      <div className="bar kinds"><div className="seg" role="group" aria-label="Which files">{[["all", "All"], ["judgment", "Judgments"], ["act", "Acts and rules"], ["check", "To check"]].filter(([k]) => k === "all" || of(k!).length).map(([k, l]) => <button key={k} aria-pressed={kind === k} onClick={() => { setKind(k!); setR(null); }}>{l} <span>{of(k!).length}</span></button>)}</div>
        <div className="acts picks"><Select label="Court" value={court} onChange={(e) => { setCourt(e.target.value); setR(null); }}><option value="">Any court</option>{list((x) => x.court).map((c) => <option key={c}>{c}</option>)}</Select><Select label="Year" value={year} onChange={(e) => { setYear(e.target.value); setR(null); }}><option value="">Any year</option>{list(when).reverse().map((y) => <option key={y}>{y}</option>)}</Select></div></div>
      {r ? <Panel flush title={r.total ? `${plural(r.total, "page")} in ${plural(r.files, "file")}` : "Results"} note={[r.total > r.hits.length && `Showing the first ${r.hits.length}. Add a word to narrow it down.`, r.unread > 0 && `${plural(r.unread, "scanned page")} not read yet could not be searched.`].filter(Boolean).join(" ") || undefined} action={<button onClick={clear}><X size={16} />Show all files</button>}>
        {r.hits.length ? <ul className="list hits">{r.hits.map((h) => { const x = at.get(h.doc); return <li key={h.doc + h.n}><Link href={`/library/${h.doc}?page=${h.n}`}><span><b>{x?.title ?? "New file"}, page {h.n}</b>{x && <span className="soft"> {[x.court, onDay(x.date), x.citation].filter(Boolean).join(", ")}</span>}<small>{h.before}<mark className="spot">{h.hit}</mark>{h.after}</small></span></Link></li>; })}</ul> : <Empty icon={SearchX} title={`No page contains “${r.words}”`}><p>Try fewer words, or only the beginning of a word. The library has only what your firm added.</p></Empty>}</Panel>
        : !rows.length ? <section className="panel"><Empty icon={SearchX} title="No file has this name, citation or subject"><p>Press Search to look for the words inside the files, or choose another court or year.</p></Empty></section>
        : <><div className="grid"><table className="listed"><thead><tr><th>Name</th><th>Court</th><th>Date</th><th>Added by</th><th>Status</th></tr></thead><tbody>{rows.slice(0, most).map((x) => <tr key={x.id}><td className="main"><Link href={`/library/${x.id}`}>{x.title}</Link>{(x.citation || x.subject) && <small>{[x.citation, x.subject].filter(Boolean).join(". ")}</small>}{x.later && <small className="bad-line">{x.later}</small>}</td>
          <td data-l="Court">{x.kind === "act" ? "Act or rules" : x.court}</td><td data-l="Date">{x.kind === "act" ? force(x) || "Not given" : onDay(x.date)}</td><td data-l="Added by">{x.by}</td><td data-l="Status"><Checked x={x} /></td></tr>)}</tbody></table></div>
          {rows.length > most && <p className="center"><button onClick={() => setMost(most + 200)}>Show more ({rows.length - most} left)</button></p>}</>}</>}
    {add && <BookDialog onClose={(id) => { setAdd(false); if (id) { toast("Added. It is being read now."); router.push(`/library/${id}`); } }} />}
  </>;
}
