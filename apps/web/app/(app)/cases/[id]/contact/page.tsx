"use client";
import { Lock, MessagesSquare, Plus } from "lucide-react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { plural, useApi, working } from "@/lib/api";
import { CaseHead, noCase, useCase } from "@/lib/case";
import { ClientParts, Contact, ContactDialog, Summed, TALK } from "@/lib/desk";
import { short } from "@/lib/hearings";
import { Badge, Empty, Loading, Problem, useMe } from "@/lib/ui";

export default function Contacts() {
  const { id } = useParams<{ id: string }>(), me = useMe(), router = useRouter(), { data: m } = useCase(id), { data, error, reload } = useApi<{ contacts: Contact[]; clients: any[] }>(`/matters/${id}/contacts`), [add, setAdd] = useState(false), busy = data?.contacts.some((c) => working({ status: c.job } as any));
  useEffect(() => { if (!busy) return; const t = setInterval(reload, 2000); return () => clearInterval(t); }, [busy, reload]);
  if (error) return <Problem>{noCase(error)}</Problem>;
  if (!m || !data) return <><CaseHead id={id} tab="Client" /><Loading /></>;
  return <>
    <CaseHead id={id} tab="Client">{!me.supportUntil && <button className="primary" onClick={() => setAdd(true)}><Plus size={17} />Record a call or meeting</button>}</CaseHead>
    <ClientParts id={id} at="contact" />
    {data.contacts.length ? <div className="grid"><table className="listed"><thead><tr><th>About</th><th>Kind</th><th>Date</th><th>With</th><th>Written by</th><th>AI summary</th></tr></thead><tbody>{data.contacts.map((c) => <tr key={c.id}>
      <td className="main"><Link href={`/cases/${id}/contact/${c.id}`}>{c.subject}</Link>{c.lawyers_only && <> <Badge><Lock size={12} />Lawyers only</Badge></>}{c.start && <small className="one-line">{c.start}</small>}</td><td data-l="Kind">{TALK[c.kind]}</td><td data-l="Date" className="when">{short(c.date)}</td><td data-l="With">{[c.client, c.who].filter(Boolean).join(", ") || "Client removed"}</td><td data-l="Written by">{c.by}</td><td data-l="AI summary"><Summed c={c} /></td></tr>)}</tbody></table></div>
      : <section className="panel"><Empty icon={MessagesSquare} title="No calls or meetings yet">{!me.supportUntil && "Keep a record of what the client told you, what you advised and what comes next."}</Empty></section>}
    {!!data.contacts.length && <p className="soft foot-note">{plural(data.contacts.length, "record")}. Everyone on the case can read them, except those marked for lawyers only.</p>}
    {add && <ContactDialog id={id} clients={data.clients} onClose={(c) => { setAdd(false); if (c) router.push(`/cases/${id}/contact/${c}`); }} />}
  </>;
}
