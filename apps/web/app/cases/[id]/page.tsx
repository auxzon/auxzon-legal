"use client";
import { useParams } from "next/navigation";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { day, readState, ROLE, Role, size, useApi, working } from "@/lib/api";
import { api, Confirm, Field, Form, useAction, useMe } from "@/lib/ui";

export default function Case() {
  const { id } = useParams<{ id: string }>(), me = useMe(), { data: m, error, reload } = useApi(`/matters/${id}`), lead = me.role === "partner" || me.role === "senior";
  const { data: team } = useApi(lead ? "/team" : null), [edit, setEdit] = useState(false), up = useAction(), act = useAction(), file = useRef<HTMLInputElement>(null), [now, setNow] = useState("");
  const waiting = !!m?.documents.some((d: any) => working(d.job)), lawyer = lead || me.role === "junior";
  useEffect(() => { if (!waiting) return; const t = setInterval(reload, 2000); return () => clearInterval(t); }, [waiting, reload]);
  if (error) return <p className="error" role="alert">{error === "Not found." ? "This case does not exist, or you are not assigned to it." : error}</p>;
  if (!m) return <p className="soft">Loading…</p>;
  const send = (files: FileList) => up.run(async () => {
    const failed: string[] = [];
    for (const f of files) { if (f.size > 25 * 1024 * 1024) { failed.push(`${f.name}: larger than 25 MB.`); continue; } setNow(`Adding ${f.name}`); const b = new FormData(); b.set("file", f); try { await api(`/matters/${id}/documents`, "POST", b); } catch (e: any) { failed.push(`${f.name}: ${e.message}`); } }
    setNow(""); if (file.current) file.current.value = ""; await reload(); if (failed.length) throw new Error(failed.join(" "));
  });
  const others = team?.people.filter((p: any) => p.active && !m.people.some((x: any) => x.id === p.id)) ?? [];
  const unread = m.documents.filter((d: any) => d.unread && !d.no_ai).reduce((n: number, d: any) => n + d.unread, 0);
  return <>
    <div className="head"><div><h1>{m.title}</h1><p className="soft">{[m.case_number, m.court, m.side && "for the " + m.side.toLowerCase()].filter(Boolean).join(", ")}{m.restricted && <span className="tag">Restricted</span>}{m.status === "closed" && <span className="tag">Closed</span>}</p></div>{lead && <button onClick={() => setEdit(!edit)}>{edit ? "Close" : "Edit details"}</button>}</div>
    {m.about && !edit && <p style={{ whiteSpace: "pre-wrap", maxWidth: "68ch" }}>{m.about}</p>}
    {edit && <div className="panel"><Form label="Save" onDone={() => setEdit(false)} submit={async (v) => { await api(`/matters/${id}`, "PATCH", { ...v, restricted: v.restricted === "on" }); await reload(); }}>
      <Field label="Name of the case" name="title" defaultValue={m.title} maxLength={300} />
      <div className="two"><Field label="Case number" name="caseNumber" required={false} defaultValue={m.case_number} maxLength={100} /><Field label="Court" name="court" required={false} defaultValue={m.court} maxLength={200} /><Field label="We act for" name="side" required={false} defaultValue={m.side} maxLength={100} /><label className="field">Status<select name="status" defaultValue={m.status}><option value="open">Open</option><option value="closed">Closed</option></select></label></div>
      <label className="field">What the case is about<textarea name="about" rows={4} maxLength={5000} defaultValue={m.about} /></label>
      <label className="field"><input type="checkbox" name="restricted" defaultChecked={m.restricted} /> Restricted<small>Only the people listed below can see this case. Other partners cannot.</small></label>
    </Form></div>}

    <h2>AI on this case</h2>
    {!m.ai ? <p className="soft">AI is not set up on this server.</p> : <>
      {lead ? <label className="field"><input type="checkbox" checked={m.ai_allowed} disabled={act.busy} onChange={(e) => act.run(async () => { await api(`/matters/${id}`, "PATCH", { aiAllowed: e.target.checked }); await reload(); })} /> Allow AI on this case<small>Pages you ask it to read are sent to an outside AI service. Make sure your client has agreed. Papers marked “Keep from AI” are never sent.</small></label>
        : <p className="soft">{m.ai_allowed ? "Allowed. A partner or senior advocate can turn it off." : "Off. A partner or senior advocate can turn it on."}</p>}
      {m.ai_allowed && lawyer && !!unread && <button disabled={act.busy || waiting} onClick={() => act.run(async () => { await api(`/matters/${id}/read-scans`, "POST"); await reload(); })}>Read {unread} scanned page{unread > 1 && "s"} with AI</button>}
    </>}

    <h2>Documents</h2>{act.note}
    <div className="panel" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); send(e.dataTransfer.files); }}>
      <label className="field" style={{ margin: 0 }}>Add documents<small>PDF, Word, text or photos, up to 25 MB each. Files are encrypted before they are stored.</small><input ref={file} type="file" multiple disabled={up.busy} accept=".pdf,.docx,.txt,image/jpeg,image/png,image/webp" onChange={(e) => e.target.files?.length && send(e.target.files)} /></label>
      {now && <p role="status">{now}</p>}{up.note}
    </div>
    {m.documents.map((d: any) => <div className="row" key={d.id}><div><Link className="title" href={`/cases/${id}/documents/${d.id}`}>{d.title}</Link>{d.do_not_quote && <span className="tag">Do not quote</span>}{d.no_ai && <span className="tag">Keep from AI</span>}<small>{readState(d)}</small><small>{size(d.size)}, added by {d.uploaded_by} on {day(d.created_at)}</small></div>
      <div className="acts"><a className="button" href={`/api/matters/${id}/documents/${d.id}/file`}>Download</a>{lawyer && <><label><input type="checkbox" checked={d.do_not_quote} onChange={(e) => act.run(async () => { await api(`/matters/${id}/documents/${d.id}`, "PATCH", { doNotQuote: e.target.checked }); await reload(); })} /> Do not quote in court papers</label><label><input type="checkbox" checked={d.no_ai} onChange={(e) => act.run(async () => { await api(`/matters/${id}/documents/${d.id}`, "PATCH", { noAi: e.target.checked }); await reload(); })} /> Keep from AI</label></>}
        {lead && <Confirm label="Delete" ask="Delete for good?" act={async () => { await api(`/matters/${id}/documents/${d.id}`, "DELETE"); await reload(); }} />}</div></div>)}
    {!m.documents.length && <p className="soft">No documents yet.</p>}

    <h2>People on this case</h2>
    {m.people.map((p: any) => <div className="row" key={p.id}><div>{p.name}<small>{ROLE[p.role as Role]}{!p.active && ", no longer active"}</small></div>{lead && <Confirm label="Remove" ask="End their access?" act={async () => { await api(`/matters/${id}/people/${p.id}`, "DELETE"); if (p.id === me.id) location.href = "/cases"; else await reload(); }} />}</div>)}
    {!m.restricted && <p className="soft">Partners can also see this case.</p>}
    {lead && !!others.length && <Form label="Add to case" submit={async (v) => { await api(`/matters/${id}/people`, "POST", v); await reload(); }}><label className="field">Add someone<select name="userId">{others.map((p: any) => <option key={p.id} value={p.id}>{p.name}, {ROLE[p.role as Role].toLowerCase()}</option>)}</select></label></Form>}
  </>;
}
