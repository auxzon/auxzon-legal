"use client";
import { FilePen, Search } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { day, useApi, working } from "@/lib/api";
import { Badge, Empty, Head, Loading, Problem, useMe } from "@/lib/ui";

const DraftState = ({ d }: { d: any }) => working(d) ? <Badge tone="info" busy>Drafting</Badge> : !d.n ? <Badge tone="bad">Not finished</Badge> : d.approved_by ? <Badge tone="good">Approved</Badge> : <Badge tone="warn">{d.ever ? "Changed since approval" : "Not approved"}</Badge>;
const VIEWS: [string, (d: any) => boolean][] = [["All", () => true], ["To approve", (d) => !!d.n && !d.approved_by && !working(d)], ["Approved", (d) => !!d.approved_by], ["Started by you", (d) => d.mine]];
export default function Drafts() {
  const me = useMe(), { data, error } = useApi<any[]>("/drafts"), [view, setView] = useState(0), [find, setFind] = useState(""), w = find.trim().toLowerCase(), list = data?.filter((d) => VIEWS[view]![1](d) && `${d.label} ${d.matter} ${d.by}`.toLowerCase().includes(w));
  return <>
    <Head title="Drafts" sub={me.role === "partner" ? "Court papers, notices, agreements, opinions and briefs in every case you can open" : "Court papers, notices, agreements, opinions and briefs in your cases"} />
    {error && <Problem>{error}</Problem>}
    {!data ? !error && <Loading /> : !data.length ? <section className="panel"><Empty icon={FilePen} title="No drafts yet"><p>A draft starts inside a case, once events in its chronology are accepted.</p><div className="acts"><Link className="button primary" href="/cases">Choose a case</Link></div></Empty></section> : <>
      <div className="bar"><div className="seg" role="group" aria-label="Which drafts">{VIEWS.map(([l, f], i) => <button key={l} aria-pressed={view === i} onClick={() => setView(i)}>{l} <span>{data.filter(f).length}</span></button>)}</div>
        <label className="search"><Search size={16} aria-hidden="true" /><input type="search" aria-label="Filter this list" placeholder="Filter by document, case or person" value={find} onChange={(e) => setFind(e.target.value)} /></label></div>
      <div className="grid"><table className="listed brief"><thead><tr><th>Document</th><th>Version</th><th>Started by</th><th>Last saved</th><th>Status</th></tr></thead><tbody>{list!.map((d) => <tr key={d.id}>
        <td className="main"><span className="file tile teal" aria-hidden="true"><FilePen size={17} /></span><Link href={`/cases/${d.matter_id}/drafts/${d.id}`}>{d.label}</Link>{d.sample && <Badge tone="info">Sample</Badge>}<small>{d.matter}</small></td>
        <td data-l="Version" className="when">{d.n ? `${d.n}, ${d.origin === "ai" ? "by AI" : `by ${d.saved_by}`}` : <span className="soft">None</span>}</td><td data-l="Started by">{d.mine ? "You" : d.by}</td><td data-l="Last saved" className="when">{day(d.saved_at)}</td><td data-l="Status"><DraftState d={d} /></td></tr>)}</tbody></table>
        {!list!.length && <Empty icon={Search} title="No draft matches">Try fewer words, or choose All.</Empty>}</div>
    </>}
  </>;
}
