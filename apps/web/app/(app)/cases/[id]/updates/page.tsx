"use client";
import { Mail, Plus } from "lucide-react";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { day, useApi, working } from "@/lib/api";
import { short } from "@/lib/hearings";
import { CaseTabs, Empty, Head, Loading, Problem, useMe } from "@/lib/ui";
import { LANG, State, UpdateDialog } from "@/lib/updates";

export default function Page() { return <Suspense><Updates /></Suspense>; }
function Updates() {
  const { id } = useParams<{ id: string }>(), me = useMe(), router = useRouter(), hearing = useSearchParams().get("hearing") ?? undefined, { data: m } = useApi(`/matters/${id}`), { data, error, reload } = useApi(`/matters/${id}/updates`), [add, setAdd] = useState(!!hearing), busy = data?.updates.some((u: any) => working({ status: u.job } as any) || u.status === "sending");
  useEffect(() => { if (!busy) return; const t = setInterval(reload, 2000); return () => clearInterval(t); }, [busy, reload]);
  if (error) return <Problem>{error === "Not found." ? "This case does not exist, or you are not assigned to it." : error}</Problem>;
  if (!m || !data) return <Loading />;
  const lawyer = !me.supportUntil && ["partner", "senior", "junior"].includes(me.role);
  return <>
    <Head title={m.title} crumbs={[["/cases", "Cases"]]} sub="Messages to the client about this case">{lawyer && <button className="primary" onClick={() => setAdd(true)}><Plus size={17} />New update</button>}</Head>
    <CaseTabs id={id} />
    {data.updates.length ? <div className="grid"><table className="listed"><thead><tr><th>Client</th><th>About</th><th>Language</th><th>Written</th><th>Status</th></tr></thead><tbody>{data.updates.map((u: any) => <tr key={u.id}>
      <td className="main"><Link href={`/cases/${id}/updates/${u.id}`}>{u.client ?? "Client removed"}</Link></td><td data-l="About">{u.date ? `Hearing on ${short(u.date)}` : "Something else"}</td><td data-l="Language">{LANG[u.lang as "en"]}</td><td data-l="Written">{day(u.created_at)}, {u.by}</td><td data-l="Status"><span className="tags"><State u={u} /></span></td></tr>)}</tbody></table></div>
      : <section className="panel"><Empty icon={Mail} title="No updates yet">{lawyer && "Tell the client what happened at a hearing and what comes next."}</Empty></section>}
    {add && lawyer && <UpdateDialog id={id} data={data} hearing={data.hearings.some((h: any) => h.id === hearing) ? hearing : undefined} onClose={(u) => { setAdd(false); if (u) router.push(`/cases/${id}/updates/${u}`); else if (hearing) router.replace(`/cases/${id}/updates`); }} />}
  </>;
}
