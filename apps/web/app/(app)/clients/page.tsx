"use client";
import { Contact, Plus, Search, ShieldQuestion } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useApi } from "@/lib/api";
import { ClientFields, Found, Matches, NameDialog } from "@/lib/conflict";
import { api, Dialog, Empty, Field, Form, Head, Loading, Problem, useMe } from "@/lib/ui";

export default function Clients() {
  const me = useMe(), router = useRouter(), { data, error } = useApi<any[]>("/clients"), [open, setOpen] = useState<"add" | "check" | null>(null), [find, setFind] = useState(""), [found, setFound] = useState<Found | null>(null), lawyer = ["partner", "senior", "junior"].includes(me.role);
  const list = data?.filter((c) => [c.name, c.phone, c.email].join(" ").toLowerCase().includes(find.trim().toLowerCase())), button = lawyer && <button className="primary" onClick={() => setOpen("add")}><Plus size={17} />New client</button>;
  return <>
    <Head title="Clients" sub={me.role === "partner" ? "Clients of every case you can open" : "Clients of the cases you are on"}>{lawyer && <button onClick={() => { setFound(null); setOpen("check"); }}><ShieldQuestion size={17} />Conflict check</button>}{button}</Head>
    {error && <Problem>{error}</Problem>}
    {!data ? !error && <Loading /> : !data.length ? <section className="panel"><Empty icon={Contact} title="No clients yet">{lawyer ? <><p>Each new name is checked against the firm’s clients, opponents and cases.</p>{button}</> : "Clients of your cases are listed here."}</Empty></section> : <>
      <div className="bar"><label className="search"><Search size={16} aria-hidden="true" /><input type="search" aria-label="Filter this list" placeholder="Filter by name, phone or email" value={find} onChange={(e) => setFind(e.target.value)} /></label></div>
      <div className="grid"><table><thead><tr><th>Name</th><th>Phone</th><th>Email</th><th className="num">Open cases</th><th className="num">All cases</th></tr></thead><tbody>{list!.map((c) => <tr key={c.id}><td className="main"><Link href={`/clients/${c.id}`}>{c.name}</Link></td><td data-l="Phone" className="when">{c.phone || <span className="soft">Not entered</span>}</td><td data-l="Email">{c.email || <span className="soft">Not entered</span>}</td><td data-l="Open cases" className="num">{c.open}</td><td data-l="All cases" className="num">{c.cases}</td></tr>)}</tbody></table>
        {!list!.length && <Empty icon={Search} title="No client matches">Try fewer letters.</Empty>}</div></>}
    {open === "add" && <NameDialog title="New client" label="Check and add" save={(v) => api("/clients", "POST", v)} onClose={(id) => id ? router.push(`/clients/${id}`) : setOpen(null)}><ClientFields /></NameDialog>}
    {open === "check" && <Dialog title="Conflict check" onClose={() => setOpen(null)}><Form label="Check" onCancel={() => setOpen(null)} submit={async (v) => setFound(await api("/conflicts", "POST", v))}>
      <p className="soft">Looks for this name, and close spellings of it, in the whole firm. Each check is written to the activity log.</p><Field label="Full name" name="name" minLength={2} maxLength={200} autoFocus onChange={() => setFound(null)} />{found && <Matches found={found} />}</Form></Dialog>}
  </>;
}
