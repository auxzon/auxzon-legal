"use client";
import { ArrowLeftRight, GitCompareArrows } from "lucide-react";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { plural, useApi } from "@/lib/api";
import { noCase, useCase } from "@/lib/case";
import { words } from "@/lib/compare";
import { Empty, Head, Loading, Missing, Panel, Problem, Select } from "@/lib/ui";

interface Side { id: string; title: string; unread: number; unchecked: number }
interface Result { a: Side; b: Side; same: number; apart: boolean; changes: { before: string; after: string; from: number; to: number; near: string }[] }
export default function Page() { return <Suspense><Two /></Suspense>; }
/** What differs between two papers of one case, such as two versions of an agreement. No AI has a part in it. */
function Two() {
  const { id } = useParams<{ id: string }>(), get = useSearchParams(), router = useRouter(), { data: m, error } = useCase(id), [[a, b], setTwo] = useState([get.get("a") ?? "", get.get("b") ?? ""] as [string, string]), ready = a && b && a !== b;
  const r = useApi<Result>(ready ? `/matters/${id}/compare?a=${encodeURIComponent(a)}&b=${encodeURIComponent(b)}` : null), d = r.data && r.data.a.id === a && r.data.b.id === b ? r.data : undefined;
  if (!m) return error ? <Missing>{noCase(error)}</Missing> : <Loading />;
  const go = (a: string, b: string) => { setTwo([a, b]); router.replace(`/cases/${id}/documents/compare?a=${a}&b=${b}`, { scroll: false }); }, at = (x: Side, n: number) => <Link href={`/cases/${id}/documents/${x.id}?page=${n}`}>Page {n}</Link>;
  const pick = (label: string, value: string, set: (v: string) => void) => <Select label={label} value={value} onChange={(e) => set(e.target.value)}><option value="">Choose a paper</option>{m.documents.map((x: any) => <option key={x.id} value={x.id} disabled={x.pages === x.unread}>{x.title}{x.pages === x.unread ? " (not read)" : ""}</option>)}</Select>;
  const low = d && [d.a, d.b].filter((x) => x.unread || x.unchecked);
  return <>
    <Head title="Compare two papers" crumbs={[["/cases", "Cases"], [`/cases/${id}`, m.title], [`/cases/${id}/documents`, "Documents"]]} sub="Finds every change of words between two papers of this case, without AI" />
    <section className="panel pair"><div className="body">{pick("First paper", a, (v) => go(v, b))}<button className="icon" aria-label="Swap the two papers" title="Swap" disabled={!a || !b} onClick={() => go(b, a)}><ArrowLeftRight size={18} /></button>{pick("Second paper", b, (v) => go(a, v))}</div></section>
    {a && a === b ? <Problem>Choose two different papers.</Problem> : r.error && ready ? <Problem>{r.error}</Problem> : !ready ? <section className="panel"><Empty icon={GitCompareArrows} title="Choose two papers"><p>Use this for two versions of an agreement, or an agreement and the copy the other side relies on.</p></Empty></section> : !d ? <Loading rows={4} /> : <>
      {!!low?.length && <p className="note warnish">{low.map((x) => `${x.title}: ${[x.unread && `${plural(x.unread, "page")} not read and left out`, x.unchecked && `${plural(x.unchecked, "page")} read by AI and not checked`].filter(Boolean).join(", ")}.`).join(" ")} A difference may come from the reading and not from the paper.</p>}
      {d.apart ? <section className="panel"><Empty icon={GitCompareArrows} title="These papers have little in common"><p>No long passage is the same in both, so a list of differences would not help.</p></Empty></section>
        : !d.changes.length ? <section className="panel"><Empty icon={GitCompareArrows} title="No difference found"><p>The words are the same in both, apart from capitals, spacing and page numbers. Stamps, signatures and handwriting that were not read are not compared.</p></Empty></section>
        : <Panel title={`Differences in ${plural(d.changes.length, "place")}`} note={<><del>Only in {d.a.title}</del> <ins>Only in {d.b.title}</ins></>} flush>{d.changes.map((c, i) => <article key={i} className="entry change"><div>
          <p className="line soft"><b>{!c.before ? "Added" : !c.after ? "Taken out" : "Changed"}</b><span>{c.before && <>{at(d.a, c.from)} of the first</>}{c.before && c.after && ", "}{c.after && <>{at(d.b, c.to)} of the second</>}</span></p>
          {c.near && <p className="soft near">After: … {c.near}</p>}<p>{(!c.before ? [[1, c.after]] as const : !c.after ? [[-1, c.before]] as const : words(c.before, c.after)).map(([t, s], j) => (t ? (t > 0 ? <ins key={j}>{s}</ins> : <del key={j}>{s}</del>) : <span key={j}>{s}</span>))}</p></div></article>)}</Panel>}
      {!!d.changes.length && <p className="soft foot-note">A passage that was moved shows as taken out in one place and added in another. Capitals, spacing and page numbers are not counted.</p>}
    </>}
  </>;
}
