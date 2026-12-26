"use client";
import { Briefcase, ChevronRight, Pencil, Trash2 } from "lucide-react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useState } from "react";
import { day, useApi } from "@/lib/api";
import { TALK } from "@/lib/desk";
import { short } from "@/lib/hearings";
import { money } from "@/lib/fees";
import { ClientFields, NameDialog } from "@/lib/conflict";
import { api, Badge, Empty, Head, Loading, Missing, Panel, useMe, useTools } from "@/lib/ui";

export default function Client() {
  const { id } = useParams<{ id: string }>(), me = useMe(), router = useRouter(), { toast, confirm } = useTools(), { data: c, error, reload } = useApi(`/clients/${id}`), { data: desk } = useApi(`/clients/${id}/desk`), [edit, setEdit] = useState(false), lead = me.role === "partner" || me.role === "senior";
  if (error) return <Missing>{error === "Not found." ? "This client does not exist, or you are on none of their cases." : error}</Missing>;
  if (!c) return <Loading />;
  return <>
    <Head title={c.name} crumbs={[["/clients", "Clients"]]} sub={`Added ${day(c.created_at)}`}>
      {lead && !c.cases.length && <button onClick={() => confirm({ title: "Delete this client?", body: `${c.name} and their contact details will be deleted for good.`, action: "Delete client", run: async () => { await api(`/clients/${id}`, "DELETE"); toast("Client deleted"); router.push("/clients"); } })}><Trash2 size={16} />Delete</button>}
      {(lead || me.role === "junior") && <button onClick={() => setEdit(true)}><Pencil size={16} />Edit details</button>}</Head>
    <div className="cols"><div><Panel title="Cases" flush>{c.cases.length ? <ul className="list">{c.cases.map((m: any) => <li key={m.id}><Link href={`/cases/${m.id}`}><span><b>{m.title}</b>{m.status === "closed" && <> <Badge>Closed</Badge></>}<small>{[m.case_number, m.court].filter(Boolean).join(", ") || "No case number"}</small></span>{m.next && <span className="when soft">Next hearing {day(m.next)}</span>}<ChevronRight size={16} /></Link></li>)}</ul> : <Empty icon={Briefcase} title="On no case yet">Open a case and add this client under Parties.</Empty>}</Panel>
      {!!desk?.contacts.length && <Panel title="Last calls and meetings" flush><ul className="list">{desk.contacts.map((x: any) => <li key={x.id}><Link href={`/cases/${x.matter_id}/contact/${x.id}`}><span><b>{x.subject}</b><small>{TALK[x.kind as "call"]}, {short(x.date)}, written by {x.by}</small></span><ChevronRight size={16} /></Link></li>)}</ul></Panel>}</div>
      <aside><Panel title="Details"><dl className="facts">{[["Phone", c.phone], ["Email", c.email], ["Address", c.address]].map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v || <span className="soft">Not entered</span>}</dd></div>)}</dl>{c.note && <p className="about">{c.note}</p>}</Panel>
        {desk?.fees && <Panel title="Fees"><dl className="facts"><div><dt>Still to be paid</dt><dd>{desk.fees.due ? money(desk.fees.due) : "Nothing"}</dd></div></dl><p className="about soft">On fee notes issued in the cases that you can open.</p></Panel>}</aside></div>
    {edit && <NameDialog title="Edit client" label="Save changes" save={(v) => api(`/clients/${id}`, "PATCH", v)} onClose={async (ok) => { setEdit(false); if (ok) { await reload(); toast("Client saved"); } }}><ClientFields v={c} /></NameDialog>}
  </>;
}
