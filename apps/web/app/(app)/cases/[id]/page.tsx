"use client";
import { Ban, CloudUpload, Download, FileText, FolderOpen, Lock, Pencil, Quote, Sparkles, Trash2, UserMinus, UserPlus } from "lucide-react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { day, plural, reading, ROLE, Role, size, useApi, working } from "@/lib/api";
import { api, Avatar, Badge, CaseTabs, Dialog, Empty, Field, Form, Head, Loading, Menu, Panel, Problem, Select, Switch, useAction, useMe, useTools } from "@/lib/ui";

export default function Case() {
  const { id } = useParams<{ id: string }>(), me = useMe(), router = useRouter(), { toast, confirm } = useTools(), { data: m, error, reload } = useApi(`/matters/${id}`), lead = me.role === "partner" || me.role === "senior", lawyer = lead || me.role === "junior";
  const { data: team } = useApi(lead ? "/team" : null), [open, setOpen] = useState<"edit" | "person" | null>(null), up = useAction(), act = useAction(), file = useRef<HTMLInputElement>(null), [now, setNow] = useState(""), [over, setOver] = useState(false);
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
  const facts = [["Case number", m.case_number], ["Court", m.court], ["We act for", m.side], ["Opened here", day(m.created_at)]];
  return <>
    <Head title={m.title} crumbs={[["/cases", "Cases"]]} tags={<>{m.restricted && <Badge><Lock size={12} />Restricted</Badge>}<Badge tone={m.status === "open" ? "good" : "plain"}>{m.status === "open" ? "Open" : "Closed"}</Badge></>} sub={[m.case_number, m.court].filter(Boolean).join(", ")}>
      {lead && <button onClick={() => setOpen("edit")}><Pencil size={16} />Edit details</button>}
      <button className="primary" disabled={up.busy} onClick={() => file.current?.click()}><CloudUpload size={17} />Add documents</button>
    </Head>
    <input ref={file} type="file" hidden multiple aria-label="Add documents" accept=".pdf,.docx,.txt,image/jpeg,image/png,image/webp" onChange={(e) => e.target.files?.length && send([...e.target.files])} />
    <CaseTabs id={id} />
    {act.note}
    <div className="cols">
      <div>
        <section className={over ? "panel flush drop" : "panel flush"} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(false); }} onDrop={(e) => { e.preventDefault(); setOver(false); if (e.dataTransfer.files.length) send([...e.dataTransfer.files]); }}>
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
        <Panel title="AI">{!m.ai ? <p className="soft">AI is not set up on this server.</p> : lead
          ? <Switch label="Allow AI on this case" checked={m.ai_allowed} disabled={act.busy} hint="When you ask for a reading, a chronology, an answer or a draft, papers are sent to an outside AI service. Make sure your client has agreed. Papers kept from AI are never sent." onChange={(v) => act.run(async () => { await api(`/matters/${id}`, "PATCH", { aiAllowed: v }); await reload(); toast(v ? "AI is allowed on this case" : "AI is off for this case"); })} />
          : <p className="soft">{m.ai_allowed ? "Allowed. A partner or senior advocate can turn it off." : "Off. A partner or senior advocate can turn it on."}</p>}</Panel>
        <Panel title="People" flush note={m.restricted ? "Only these people can see this case" : "Partners can also see this case"} action={lead && !!others.length && <button className="icon" aria-label="Add someone to this case" title="Add someone" onClick={() => setOpen("person")}><UserPlus size={18} /></button>}>
          <ul className="list people">{m.people.map((p: any) => <li key={p.id}><Avatar name={p.name} off={!p.active} /><span><b>{p.name}</b><small>{ROLE[p.role as Role]}{!p.active && ", no longer active"}</small></span>
            {lead && <button className="icon" aria-label={`Remove ${p.name} from this case`} title="Remove" onClick={() => confirm({ title: "Remove from this case?", body: `${p.name} will be taken off this case.${p.role === "partner" && !m.restricted ? " As a partner they can still see it." : " They will no longer see it."}`, action: "Remove", run: async () => { await api(`/matters/${id}/people/${p.id}`, "DELETE"); if (p.id === me.id) router.push("/cases"); else { await reload(); toast(`${p.name} was removed`); } } })}><UserMinus size={17} /></button>}</li>)}</ul></Panel>
      </aside>
    </div>
    {open === "edit" && <Dialog title="Edit case details" onClose={() => setOpen(null)}><Form label="Save changes" onCancel={() => setOpen(null)} onDone={() => { setOpen(null); toast("Case details saved"); }} submit={async (v) => { await api(`/matters/${id}`, "PATCH", { ...v, restricted: v.restricted === "on" }); await reload(); }}>
      <div className="two"><Field wide label="Name of the case" name="title" defaultValue={m.title} maxLength={300} /><Field label="Case number" name="caseNumber" optional defaultValue={m.case_number} maxLength={100} /><Field label="We act for" name="side" optional defaultValue={m.side} maxLength={100} />
        <Field label="Court" name="court" optional defaultValue={m.court} maxLength={200} /><Select label="Status" name="status" defaultValue={m.status}><option value="open">Open</option><option value="closed">Closed</option></Select>
        <label className="field wide"><span>What the case is about<em> (optional)</em></span><textarea name="about" rows={4} maxLength={5000} defaultValue={m.about} /></label></div>
      <label className="switch"><input type="checkbox" role="switch" name="restricted" defaultChecked={m.restricted} /><span>Restricted<small>Only the people on this case can see it. Other partners cannot.</small></span></label>
    </Form></Dialog>}
    {open === "person" && <Dialog title="Add someone to this case" onClose={() => setOpen(null)}><Form label="Add to case" onCancel={() => setOpen(null)} onDone={() => { setOpen(null); toast("Added to the case"); }} submit={async (v) => { await api(`/matters/${id}/people`, "POST", v); await reload(); }}>
      <Select label="Person" name="userId">{others.map((p: any) => <option key={p.id} value={p.id}>{p.name}, {ROLE[p.role as Role].toLowerCase()}</option>)}</Select></Form></Dialog>}
  </>;
}
