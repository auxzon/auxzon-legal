"use client";
import { Archive, Ban, Camera, CloudUpload, Download, FileText, FolderOpen, LifeBuoy, Lock, Pencil, Quote, Sparkles, Trash2, UserMinus, UserPlus, X } from "lucide-react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { day, moment, plural, reading, ROLE, Role, size, useApi, working } from "@/lib/api";
import { ClientFields, NameDialog } from "@/lib/conflict";
import { api, Avatar, Badge, CaseTabs, Dialog, Empty, Field, Form, Head, Loading, Menu, Panel, Problem, Select, Switch, WithCode, useAction, useMe, useTools } from "@/lib/ui";

export default function Case() {
  const { id } = useParams<{ id: string }>(), me = useMe(), router = useRouter(), { toast, confirm } = useTools(), { data: m, error, reload } = useApi(`/matters/${id}`), lead = me.role === "partner" || me.role === "senior", lawyer = lead || me.role === "junior";
  const { data: team } = useApi(lead ? "/team" : null), { data: clients, reload: listed } = useApi<any[]>(lawyer && !me.supportUntil ? "/clients" : null), [open, setOpen] = useState<"edit" | "client" | "known" | "opponent" | "person" | "delete" | "support" | null>(null), up = useAction(), act = useAction(), file = useRef<HTMLInputElement>(null), [now, setNow] = useState(""), [over, setOver] = useState(false);
  const waiting = !!m?.documents.some((d: any) => working(d.job));
  useEffect(() => { if (!waiting) return; const t = setInterval(reload, 2000); return () => clearInterval(t); }, [waiting, reload]);
  if (error && !m) return <Problem>{error === "Not found." ? "This case does not exist, or you are not assigned to it." : error}</Problem>;
  if (!m) return <Loading />;
  const send = (files: File[]) => up.run(async () => {
    const failed: string[] = [];
    for (const [i, f] of files.entries()) {
      if (f.size > 25 * 1024 * 1024) { failed.push(`${f.name}: larger than 25 MB.`); continue; }
      setNow(`Adding ${i + 1} of ${files.length}: ${f.name}`);
      const b = new FormData(); b.set("file", f);
      try { await api(`/matters/${id}/documents`, "POST", b); } catch (e: any) { failed.push(`${f.name}: ${e.message}`); }
    }
    setNow(""); if (file.current) file.current.value = "";
    await reload(); if (failed.length < files.length) toast(`${plural(files.length - failed.length, "document")} added`);
    if (failed.length) throw new Error(failed.join(" "));
  });
  const patch = (d: any, b: object, said: string) => act.run(async () => { await api(`/matters/${id}/documents/${d.id}`, "PATCH", b); await reload(); toast(said); });
  const others = team?.people.filter((p: any) => p.active && !m.people.some((x: any) => x.id === p.id)) ?? [];
  const unread = m.documents.filter((d: any) => !d.no_ai).reduce((n: number, d: any) => n + d.unread, 0), pages = m.documents.reduce((n: number, d: any) => n + d.pages, 0);
  const known = clients?.filter((c) => !m.parties.some((p: any) => p.client_id === c.id)) ?? [], added = async (ok?: string) => { setOpen(null); if (ok) { await Promise.all([reload(), listed()]); toast("Added to the case"); } };
  const facts = [["Case number", m.case_number], ["Court", m.court], ["We act for", m.side], ["Opened here", day(m.created_at)]];
  return <>
    <Head title={m.title} crumbs={[["/cases", "Cases"]]} tags={<>{m.sample && <Badge tone="info">Sample</Badge>}{m.restricted && <Badge><Lock size={12} />Restricted</Badge>}<Badge tone={m.status === "open" ? "good" : "plain"}>{m.status === "open" ? "Open" : "Closed"}</Badge></>} sub={[m.case_number, m.court].filter(Boolean).join(", ")}>
      {lead && !m.sample && <button onClick={() => setOpen("edit")}><Pencil size={16} />Edit details</button>}
      {!me.supportUntil && !m.sample && <Link className="button" href={`/cases/${id}/scan`}><Camera size={17} />Scan pages</Link>}
      {!me.supportUntil && !m.sample && <button className="primary" disabled={up.busy} onClick={() => file.current?.click()}><CloudUpload size={17} />Add documents</button>}
    </Head>
    {m.delete_after && <div className="note warnish bar"><span><b>This case will be deleted for good on {day(m.delete_after)}.</b> {m.delete_by ?? "A partner"} asked for this.{me.role !== "partner" && " A partner can stop it."}</span>{me.role === "partner" && <button disabled={act.busy} onClick={() => act.run(async () => { await api(`/matters/${id}/delete/cancel`, "POST"); await reload(); toast("The case will be kept"); })}>Keep this case</button>}</div>}
    {m.sample && <div className="note info bar"><span><b>Everything in this case is invented.</b> The chronology, answer and draft were written by hand in advance, not by AI. Try the pages above, and create your own case for real work.</span>{lead && !me.supportUntil && <button onClick={() => confirm({ title: "Delete the sample case?", body: "It is deleted at once, with anything your team added to it. You can add a fresh one later.", action: "Delete sample case", run: async () => { await api(`/matters/${id}/remove-sample`, "POST"); toast("Sample case deleted"); router.push("/cases"); } })}>Delete sample case</button>}</div>}
    <input ref={file} type="file" hidden multiple aria-label="Add documents" accept=".pdf,.docx,.txt,image/jpeg,image/png,image/webp" onChange={(e) => e.target.files?.length && send([...e.target.files])} />
    <CaseTabs id={id} />
    {act.note}
    <div className="cols">
      <div>
        <section className={over ? "panel flush drop" : "panel flush"} onDragOver={(e) => { e.preventDefault(); if (!m.sample) setOver(true); }} onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(false); }} onDrop={(e) => { e.preventDefault(); setOver(false); if (e.dataTransfer.files.length && !m.sample) send([...e.dataTransfer.files]); }}>
          <header><div><h2>Documents</h2><p className="soft">{m.documents.length ? `${plural(m.documents.length, "document")}, ${plural(pages, "page")}` : "PDF, Word, text or photos, up to 25 MB each"}</p></div>
            {m.ai && m.ai_allowed && lawyer && !!unread && <button className="ai" disabled={act.busy || waiting} onClick={() => act.run(async () => { await api(`/matters/${id}/read-scans`, "POST"); await reload(); })}><Sparkles size={16} />Read {plural(unread, "page")} with AI</button>}</header>
          {(now || up.note) && <div className="strip">{now && <p role="status">{now}</p>}{up.note}</div>}
          {m.documents.length ? <div className="grid"><table><thead><tr><th>Name</th><th className="num">Pages</th><th>Reading</th><th>Added</th><th><span className="hide">Actions</span></th></tr></thead><tbody>{m.documents.map((d: any) => { const r = reading(d), base = `/matters/${id}/documents/${d.id}`; return <tr key={d.id}>
            <td className="main"><FileText size={18} className="file" aria-hidden="true" /><Link href={`/cases/${id}/documents/${d.id}`}>{d.title}</Link>{d.do_not_quote && <Badge>Do not quote</Badge>}{d.no_ai && <Badge>Kept from AI</Badge>}<small>{d.filename.split(".").at(-1)!.toUpperCase()}, {size(d.size)}</small></td>
            <td data-l="Pages" className="num">{d.pages || <span className="soft">None</span>}</td>
            <td data-l="Reading"><Badge tone={r.tone} busy={working(d.job)}>{r.label}</Badge>{d.job?.kind === "transcribe" && working(d.job) && d.job.total > 0 && <progress aria-label={`AI reading ${d.title}`} max={d.job.total} value={d.job.done} />}{r.note && <small>{r.note}</small>}</td>
            <td data-l="Added" className="when">{day(d.created_at)}<small>{d.uploaded_by}</small></td>
            <td className="end"><Menu label={`Actions for ${d.title}`} items={[{ label: "Download", icon: Download, href: `/api${base}/file` },
              ...(lawyer ? [{ label: "Do not quote in court papers", icon: Quote, checked: d.do_not_quote, run: () => patch(d, { doNotQuote: !d.do_not_quote }, d.do_not_quote ? "This paper may be quoted" : "Marked “Do not quote”") }, { label: "Keep from AI", icon: Ban, checked: d.no_ai, run: () => patch(d, { noAi: !d.no_ai }, d.no_ai ? "AI may read this paper if the case allows it" : "This paper is kept from AI") }] : []),
              ...(lead ? [{ label: "Delete", icon: Trash2, danger: true, run: () => confirm({ title: "Delete this document?", body: <><b>{d.title}</b> and the text read from it will be deleted for good. Drafts that rest on it stay, and are marked.</>, action: "Delete document", run: async () => { await api(base, "DELETE"); await reload(); toast("Document deleted"); } }) }] : [])]} /></td>
          </tr>; })}</tbody></table></div>
            : <Empty icon={FolderOpen} title="No documents yet"><p>Drop files here, or choose them from your computer.</p><button disabled={up.busy} onClick={() => file.current?.click()}><CloudUpload size={16} />Choose files</button></Empty>}
        </section>
      </div>
      <aside>
        <Panel title="Details"><dl className="facts">{facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v || <span className="soft">Not entered</span>}</dd></div>)}</dl>{m.about && <p className="about">{m.about}</p>}</Panel>
        {!me.supportUntil && <Panel title="Parties" flush action={lawyer && !m.sample && <Menu label="Add a party" items={[{ label: "New client", icon: UserPlus, run: () => setOpen("client") }, ...(known.length ? [{ label: "Existing client", icon: UserPlus, run: () => setOpen("known") }] : []), { label: "Opponent", icon: UserPlus, run: () => setOpen("opponent") }]} />}>
          {m.parties.length ? <ul className="list people">{m.parties.map((p: any) => <li key={p.id}><span>{p.client_id ? <Link href={`/clients/${p.client_id}`}><b>{p.name}</b></Link> : <b>{p.name}</b>}<small>{p.client_id ? "Our client" : "Opponent"}{p.phone && `, ${p.phone}`}</small></span>
            {lawyer && !m.sample && <button className="icon" aria-label={`Remove ${p.name}`} title="Remove" onClick={() => confirm({ title: "Remove from this case?", body: <><b>{p.name}</b> will be taken off this case.{p.client_id && (m.restricted ? " If they are on no other case, their contact details are deleted, so that the name is not shown outside this restricted case." : " Their contact details are kept under Clients.")}</>, action: "Remove", run: async () => { await api(`/matters/${id}/parties/${p.id}`, "DELETE"); await Promise.all([reload(), listed()]); toast(`${p.name} was removed`); } })}><X size={17} /></button>}</li>)}</ul>
            : <p className="soft pad">{lawyer ? "Add the client and the opponents, so that conflict checks can find them." : "No parties entered."}</p>}</Panel>}
        <Panel title="AI">{!m.ai ? <p className="soft">AI is not set up on this server.</p> : lead
          ? <Switch label="Allow AI on this case" checked={m.ai_allowed} disabled={act.busy} hint="When you ask for a reading, a chronology, an answer or a draft, papers are sent to an outside AI service. Make sure your client has agreed. Papers kept from AI are never sent." onChange={(v) => act.run(async () => { await api(`/matters/${id}`, "PATCH", { aiAllowed: v }); await reload(); toast(v ? "AI is allowed on this case" : "AI is off for this case"); })} />
          : <p className="soft">{m.ai_allowed ? "Allowed. A partner or senior advocate can turn it off." : "Off. A partner or senior advocate can turn it on."}</p>}</Panel>
        <Panel title="People" flush note={m.restricted ? "Only these people can see this case" : "Partners can also see this case"} action={lead && !!others.length && <button className="icon" aria-label="Add someone to this case" title="Add someone" onClick={() => setOpen("person")}><UserPlus size={18} /></button>}>
          <ul className="list people">{m.people.map((p: any) => <li key={p.id}><Avatar name={p.name} off={!p.active} /><span><b>{p.name}</b><small>{ROLE[p.role as Role]}{!p.active && ", no longer active"}</small></span>
            {lead && <button className="icon" aria-label={`Remove ${p.name} from this case`} title="Remove" onClick={() => confirm({ title: "Remove from this case?", body: `${p.name} will be taken off this case.${p.role === "partner" && !m.restricted ? " As a partner they can still see it." : " They will no longer see it."}`, action: "Remove", run: async () => { await api(`/matters/${id}/people/${p.id}`, "DELETE"); if (p.id === me.id) router.push("/cases"); else { await reload(); toast(`${p.name} was removed`); } } })}><UserMinus size={17} /></button>}</li>)}</ul></Panel>
        {lead && <Panel title="Data and access" flush><ul className="list set tight">
          <li><span><b>Download everything</b><small>Papers, dates, drafts, chronology and answers in one ZIP file, not encrypted.</small></span><a className="button icon" aria-label="Download everything in this case" title="Download" href={`/api/matters/${id}/export`}><Download size={17} /></a></li>
          {me.role === "partner" && <li><span><b>Support access</b><small>{m.support_until ? `Auxzon support can look at this case until ${moment(m.support_until)}.` : "Off. Our support team cannot open this case."}</small></span>{m.support_until ? <button disabled={act.busy} onClick={() => act.run(async () => { await api(`/matters/${id}/support`, "DELETE"); await reload(); toast("Support access ended"); })}>End</button> : <button className="icon" aria-label="Allow support access" title="Allow" onClick={() => setOpen("support")}><LifeBuoy size={17} /></button>}</li>}
          {me.role === "partner" && !m.delete_after && !m.sample && <li><span><b>Delete this case</b><small>{m.status === "closed" ? "Takes effect after 7 days." : "Close the case first."}</small></span><button className="icon" disabled={m.status !== "closed"} aria-label="Delete this case" title="Delete" onClick={() => setOpen("delete")}><Trash2 size={17} /></button></li>}
        </ul></Panel>}
      </aside>
    </div>
    {open === "edit" && <Dialog title="Edit case details" onClose={() => setOpen(null)}><Form label="Save changes" onCancel={() => setOpen(null)} onDone={() => { setOpen(null); toast("Case details saved"); }} submit={async (v) => { await api(`/matters/${id}`, "PATCH", { ...v, restricted: v.restricted === "on" }); await reload(); }}>
      <div className="two"><Field wide label="Name of the case" name="title" defaultValue={m.title} maxLength={300} /><Field label="Case number" name="caseNumber" optional defaultValue={m.case_number} maxLength={100} /><Field label="We act for" name="side" optional defaultValue={m.side} maxLength={100} />
        <Field label="Court" name="court" optional defaultValue={m.court} maxLength={200} /><Select label="Status" name="status" defaultValue={m.status}><option value="open">Open</option><option value="closed">Closed</option></Select>
        <label className="field wide"><span>What the case is about<em> (optional)</em></span><textarea name="about" rows={4} maxLength={5000} defaultValue={m.about} /></label></div>
      <label className="switch"><input type="checkbox" role="switch" name="restricted" defaultChecked={m.restricted} /><span>Restricted<small>Only the people on this case can see it. Other partners cannot.</small></span></label>
    </Form></Dialog>}
    {open === "client" && <NameDialog title="New client for this case" label="Check and add" save={(v) => api("/clients", "POST", { ...v, matterId: id })} onClose={added}><ClientFields /></NameDialog>}
    {open === "known" && <NameDialog title="Add an existing client" label="Check and add" save={(v) => api(`/matters/${id}/parties`, "POST", v)} onClose={added}><Select label="Client" name="clientId">{known.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></NameDialog>}
    {open === "opponent" && <NameDialog title="Add an opponent" label="Check and add" save={(v) => api(`/matters/${id}/parties`, "POST", v)} onClose={added}><Field label="Full name" name="name" minLength={2} maxLength={200} autoFocus hint="Checked against the firm’s clients." /></NameDialog>}
    {open === "delete" && <WithCode title="Delete this case?" label="Delete in 7 days" onClose={() => setOpen(null)} run={async () => { await api(`/matters/${id}/delete`, "POST"); await reload(); toast("The case will be deleted in 7 days"); }}>
      <p><b>{m.title}</b> and everything in it will be deleted for good after 7 days. Until then any partner who can see it can stop this. People on the case get an email.{m.parties.some((p: any) => p.client_id) && " Its clients are deleted too, unless they are on another case."}</p><p className="soft">Download everything first if you may need it. The activity log keeps the names of the case and its papers.</p></WithCode>}
    {open === "support" && <WithCode title="Let Auxzon support look at this case?" label="Allow access" onClose={() => setOpen(null)} run={async (v) => { await api(`/matters/${id}/support`, "POST", { hours: Number(v.hours) }); await reload(); toast("Support can look at this case now"); }}
      extra={<Select label="For how long" name="hours" defaultValue="4"><option value="1">1 hour</option><option value="4">4 hours</option><option value="24">1 day</option><option value="72">3 days</option></Select>}>
      <p>Our support team can open the papers, dates, drafts and answers of <b>this case only</b>. They do not see who the parties are, except where a paper or the case’s name says so. They can change nothing. What they open is in your activity log, and you can end this at any time.</p><p className="soft">Do this only if you contacted us for help and your duty to your client allows it.</p></WithCode>}
    {open === "person" && <Dialog title="Add someone to this case" onClose={() => setOpen(null)}><Form label="Add to case" onCancel={() => setOpen(null)} onDone={() => { setOpen(null); toast("Added to the case"); }} submit={async (v) => { await api(`/matters/${id}/people`, "POST", v); await reload(); }}>
      <Select label="Person" name="userId">{others.map((p: any) => <option key={p.id} value={p.id}>{p.name}, {ROLE[p.role as Role].toLowerCase()}</option>)}</Select></Form></Dialog>}
  </>;
}
