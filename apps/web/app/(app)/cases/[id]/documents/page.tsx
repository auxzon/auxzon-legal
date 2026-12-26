"use client";
import { Ban, Camera, CloudUpload, Download, FilePen, FileSearch, FileText, FolderOpen, GitCompareArrows, Quote, Sparkles, Trash2 } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { day, plural, reading, size, working } from "@/lib/api";
import { CaseHead, noCase, useCase, useUpload } from "@/lib/case";
import { api, Badge, Empty, Loading, Menu, Problem, useAction, useMe, useTools } from "@/lib/ui";

export default function Documents() {
  const { id } = useParams<{ id: string }>(), me = useMe(), { toast, confirm } = useTools(), { data: m, error, reload } = useCase(id), up = useUpload(id, reload), act = useAction(), [over, setOver] = useState(false), lead = me.role === "partner" || me.role === "senior", lawyer = lead || me.role === "junior";
  const waiting = !!m?.documents.some((d: any) => working(d.job) || d.thinking), bare = m?.documents.filter((d: any) => !d.summary && !d.no_ai && !d.own_draft && !d.thinking && d.pages > d.unread).length ?? 0;
  useEffect(() => { if (!waiting) return; const t = setInterval(reload, 2000); return () => clearInterval(t); }, [waiting, reload]);
  if (!m) return error ? <Problem>{noCase(error)}</Problem> : <><CaseHead id={id} tab="Documents" /><Loading /></>;
  const patch = (d: any, b: object, said: string) => act.run(async () => { await api(`/matters/${id}/documents/${d.id}`, "PATCH", b); await reload(); toast(said); });
  const unread = m.documents.filter((d: any) => !d.no_ai).reduce((n: number, d: any) => n + d.unread, 0), pages = m.documents.reduce((n: number, d: any) => n + d.pages, 0);
  return <>
    <CaseHead id={id} tab="Documents">{up.may && !m.sample && <><Link className="button" href={`/cases/${id}/scan`}><Camera size={17} />Scan pages</Link><button className="primary" disabled={up.busy} onClick={up.choose}><CloudUpload size={17} />Add documents</button></>}</CaseHead>
    {up.input}{act.note}
    <section className={over ? "panel flush drop" : "panel flush"} onDragOver={(e) => { e.preventDefault(); if (!m.sample) setOver(true); }} onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(false); }} onDrop={(e) => { e.preventDefault(); setOver(false); if (e.dataTransfer.files.length && !m.sample) up.send([...e.dataTransfer.files]); }}>
      <header><div><h2>Documents</h2><p className="soft">{m.documents.length ? `${plural(m.documents.length, "document")}, ${plural(pages, "page")}` : "PDF, Word, text or photos, up to 25 MB each"}</p></div>
        <div className="acts">{m.documents.length > 1 && <Link className="button" href={`/cases/${id}/documents/compare`}><GitCompareArrows size={16} />Compare two</Link>}{m.ai && m.ai_allowed && m.status === "open" && lawyer && !me.supportUntil && !m.sample && !!bare && <button className="ai" disabled={act.busy} onClick={() => act.run(async () => { const { started } = await api(`/matters/${id}/summaries`, "POST"); await reload(); toast(`Summarising ${plural(started, "paper")}`); })}><FileSearch size={16} />Summarise {plural(bare, "paper")}</button>}{m.ai && m.ai_allowed && lawyer && !!unread && <button className="ai" disabled={act.busy || waiting} onClick={() => act.run(async () => { await api(`/matters/${id}/read-scans`, "POST"); await reload(); })}><Sparkles size={16} />Read {plural(unread, "page")} with AI</button>}</div></header>
      {up.strip}
      {m.documents.length ? <div className="grid"><table className="brief"><thead><tr><th>Name</th><th className="num">Pages</th><th>Reading</th><th>Added</th><th><span className="hide">Actions</span></th></tr></thead><tbody>{m.documents.map((d: any) => { const r = reading(d), base = `/matters/${id}/documents/${d.id}`; return <tr key={d.id}>
        <td className="main"><FileText size={18} className="file" aria-hidden="true" /><Link href={`/cases/${id}/documents/${d.id}`}>{d.title}</Link>{d.do_not_quote && <Badge>Do not quote</Badge>}{d.no_ai && <Badge>Kept from AI</Badge>}{d.own_draft && <Badge>Our draft</Badge>}<small>{d.type && `${d.type}, `}{d.filename.split(".").at(-1)!.toUpperCase()}, {size(d.size)}</small></td>
        <td data-l="Pages" className="num">{d.pages || <span className="soft">None</span>}</td>
        <td data-l="Reading"><Badge tone={r.tone} busy={working(d.job)}>{r.label}</Badge>{d.job?.kind === "transcribe" && working(d.job) && d.job.total > 0 && <progress aria-label={`AI reading ${d.title}`} max={d.job.total} value={d.job.done} />}{r.note && <small>{r.note}</small>}{d.thinking ? <small>AI is working on it</small> : d.summary && <small><Link href={`/cases/${id}/documents/${d.id}?view=summary`}>Summary</Link></small>}</td>
        <td data-l="Added" className="when">{day(d.created_at)}<small>{d.uploaded_by}</small></td>
        <td className="end"><Menu label={`Actions for ${d.title}`} items={[...(me.mayDownload ? [{ label: "Download", icon: Download, href: `/api${base}/file` }] : []),
          ...(lawyer ? [{ label: "Do not quote in court papers", icon: Quote, checked: d.do_not_quote, run: () => patch(d, { doNotQuote: !d.do_not_quote }, d.do_not_quote ? "This paper may be quoted" : "Marked “Do not quote”") }, { label: "Keep from AI", icon: Ban, checked: d.no_ai, run: () => patch(d, { noAi: !d.no_ai }, d.no_ai ? "AI may read this paper if the case allows it" : "This paper is kept from AI") }, { label: "Our own draft, not evidence", icon: FilePen, checked: d.own_draft, run: () => patch(d, { ownDraft: !d.own_draft }, d.own_draft ? "This counts as a paper of the case again" : "Left out of the chronology, the strategy and answers") }] : []),
          ...(lead ? [{ label: "Delete", icon: Trash2, danger: true, run: () => confirm({ title: "Delete this document?", body: <><b>{d.title}</b> and the text read from it will be deleted for good. Drafts that rest on it stay, and are marked.</>, action: "Delete document", run: async () => { await api(base, "DELETE"); await reload(); toast("Document deleted"); } }) }] : [])]} /></td>
      </tr>; })}</tbody></table></div>
        : <Empty icon={FolderOpen} title="No documents yet"><p>Drop files here, or choose them from your computer.</p><button disabled={up.busy} onClick={up.choose}><CloudUpload size={16} />Choose files</button></Empty>}
    </section>
  </>;
}
