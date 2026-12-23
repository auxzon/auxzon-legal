"use client";
import { Search, SearchX } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { FormEvent, useState } from "react";
import { plural, useApi } from "@/lib/api";
import { api, CaseTabs, Empty, Head, Loading, Panel, Problem, useAction } from "@/lib/ui";

interface Hit { doc: string; title: string; n: number; before: string; hit: string; after: string }
export default function Find() {
  const { id } = useParams<{ id: string }>(), { data: m, error } = useApi(`/matters/${id}`), a = useAction(), [r, setR] = useState<{ words: string; total: number; unread: number; hits: Hit[] }>();
  if (error && !m) return <Problem>{error === "Not found." ? "This case does not exist, or you are not assigned to it." : error}</Problem>;
  if (!m) return <Loading />;
  const go = (e: FormEvent<HTMLFormElement>) => { e.preventDefault(); const words = String(new FormData(e.currentTarget).get("words")); a.run(async () => { const found = await api<{ total: number; unread: number; hits: Hit[] }>(`/matters/${id}/search`, "POST", { words }); setR({ words, ...found }); }); };
  return <>
    <Head title={m.title} crumbs={[["/cases", "Cases"]]} sub={[m.case_number, m.court].filter(Boolean).join(", ")} />
    <CaseTabs id={id} />
    <form className="find" role="search" onSubmit={go}><div className="search"><Search size={16} aria-hidden="true" /><input name="words" type="search" required minLength={2} maxLength={200} aria-label="Words to find in this case" placeholder="Words in this case's papers, in English or Malayalam" /></div><button className="primary" disabled={a.busy}>{a.busy ? "Searching…" : "Search"}</button></form>
    {a.note}
    {!r ? <Panel><Empty icon={Search} title="Find a page by its words"><p>Shows pages that contain every word you type. Nothing is sent to AI.</p></Empty></Panel>
      : <Panel flush title={r.total ? plural(r.total, "page") + " found" : "Results"} note={[r.total > r.hits.length && `Showing the first ${r.hits.length}. Add a word to narrow it down.`, r.unread > 0 && `${plural(r.unread, "page")} not read yet could not be searched.`].filter(Boolean).join(" ")}>
        {r.hits.length ? <ul className="list hits">{r.hits.map((h) => <li key={`${h.doc}-${h.n}`}><Link href={`/cases/${id}/documents/${h.doc}?page=${h.n}`}><span><b>{h.title}, page {h.n}</b><small>{h.before}<mark className="spot">{h.hit}</mark>{h.after}</small></span></Link></li>)}</ul>
          : <Empty icon={SearchX} title={`No page contains “${r.words}”`}><p>Try fewer words, or only the beginning of a word.</p></Empty>}</Panel>}
  </>;
}
