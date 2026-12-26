"use client";
import { Languages, LibraryBig, Plus, Search, SearchX, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { FormEvent, useState } from "react";
import { useApi } from "@/lib/api";
import { EntryDialog, KIND } from "@/lib/knowledge";
import { api, Badge, Empty, Head, Loading, Panel, Problem, useAction, useMe, useTools } from "@/lib/ui";

interface Hit { doc: string; before: string; hit: string; after: string }
export default function Knowledge() {
  const me = useMe(), router = useRouter(), { toast } = useTools(), { data, error } = useApi<{ entries: any[] }>("/knowledge"), [add, setAdd] = useState(false), [kind, setKind] = useState("all"), [r, setR] = useState<{ words: string; total: number; hits: Hit[] } | null>(null), a = useAction(), lawyer = ["partner", "senior", "junior"].includes(me.role);
  const all = data?.entries ?? [], of = (k: string) => (k === "all" ? all : all.filter((e) => e.kind === k)), go = (e: FormEvent<HTMLFormElement>) => { e.preventDefault(); const words = String(new FormData(e.currentTarget).get("words")); a.run(async () => setR({ words, ...(await api<{ total: number; hits: Hit[] }>("/knowledge/search", "POST", { words })) })); };
  const button = lawyer && <button className="primary" onClick={() => setAdd(true)}><Plus size={17} />Add entry</button>, tags = (e: any) => <span className="tags">{!e.approver && <Badge tone="warn">Waiting for a partner</Badge>}{e.kind === "judgment" && <Badge tone={e.checker ? "good" : "bad"}>{e.checker ? "Checked against source" : "Not checked"}</Badge>}</span>;
  return <>
    <Head title="Knowledge base" sub="Paragraphs, checklists, research and judgments for everyone in the firm"><Link className="button" href="/knowledge/terms"><Languages size={16} />Words for translation</Link>{button}</Head>
    {error && !data && <Problem>{error}</Problem>}
    {!data ? !error && <Loading /> : !all.length ? <section className="panel"><Empty icon={LibraryBig} title="Nothing here yet">{lawyer ? <><p>Add what your firm uses again and again, with client details taken out. A partner approves each entry before others can see it.</p>{button}</> : "Entries appear here once a partner approves them."}</Empty></section> : <>
      <form className="find" role="search" onSubmit={go}><div className="search"><Search size={16} aria-hidden="true" /><input name="words" type="search" required minLength={2} maxLength={200} aria-label="Words to find in the knowledge base" placeholder="Words in any entry, in English or Malayalam" /></div><button className="primary" disabled={a.busy}>{a.busy ? "Searching…" : "Search"}</button></form>{a.note}
      {r ? <Panel flush title={r.total ? `${r.total === 1 ? "1 entry" : `${r.total} entries`} found` : "Results"} note={r.total > r.hits.length ? `Showing the first ${r.hits.length}. Add a word to narrow it down.` : undefined} action={<button onClick={() => setR(null)}><X size={16} />Show all entries</button>}>
        {r.hits.length ? <ul className="list hits">{r.hits.map((h) => { const e = all.find((x) => x.id === h.doc); return <li key={h.doc}><Link href={`/knowledge/${h.doc}`}><span><b>{e?.title ?? "New entry"}</b>{e && <> {tags(e)}</>}<small>{h.before}<mark className="spot">{h.hit}</mark>{h.after}</small></span></Link></li>; })}</ul> : <Empty icon={SearchX} title={`No entry contains “${r.words}”`}><p>Try fewer words, or only the beginning of a word.</p></Empty>}</Panel>
        : <><div className="bar kinds"><div className="seg" role="group" aria-label="Which entries">{[["all", "All"], ...Object.entries(KIND)].filter(([k]) => k === "all" || of(k!).length).map(([k, l]) => <button key={k} aria-pressed={kind === k} onClick={() => setKind(k!)}>{l} <span>{of(k!).length}</span></button>)}</div></div>
          <div className="grid"><table className="listed"><thead><tr><th>Title</th><th>Kind</th><th>Added by</th><th>Status</th></tr></thead><tbody>{of(kind).map((e) => <tr key={e.id}><td className="main"><Link href={`/knowledge/${e.id}`}>{e.title}</Link></td><td data-l="Kind">{KIND[e.kind]}</td><td data-l="Added by">{e.by}</td><td data-l="Status">{e.approver && e.kind !== "judgment" ? <span className="tags"><Badge tone="good">Approved</Badge></span> : tags(e)}</td></tr>)}</tbody></table></div></>}</>}
    {add && <EntryDialog onClose={(id) => { setAdd(false); if (id) { toast(me.role === "partner" ? "Added. Read it and approve it." : "Added. A partner must approve it before others see it."); router.push(`/knowledge/${id}`); } }} />}
  </>;
}
