"use client";
import { BadgeCheck, FileUp, Pencil, ScrollText, Trash2 } from "lucide-react";
import { useState } from "react";
import { day, useApi } from "@/lib/api";
import { DraftKind, Kinds } from "@/lib/check";
import { api, Badge, Dialog, Empty, Field, Form, Head, Loading, Menu, Missing, Panel, Problem, Select, Switch, useAction, useMe, useTools } from "@/lib/ui";

interface Format { id: string; kind: string; name: string; text: string; rev: number; mine: boolean; own: boolean; by: string; approved_by: string | null; approved_at: string | null }
export default function Formats() {
  const me = useMe(), { toast, confirm } = useTools(), { data, error, reload } = useApi<{ kinds: DraftKind[]; formats: Format[] }>("/formats"), [open, setOpen] = useState<"add" | { f?: Format; title: string; text: string; edit?: boolean } | null>(null);
  const boss = me.role === "partner", lawyer = boss || me.role === "senior" || me.role === "junior", label = (k: string) => data?.kinds.find((x) => x.kind === k)?.label ?? k, close = () => setOpen(null);
  return <>
    <Head title="Formats" sub="How your firm sets out each kind of document. Drafts follow these.">{lawyer && <button className="primary" onClick={() => setOpen("add")}><FileUp size={16} />Add from Word</button>}</Head>
    {error && !data && <Problem>{error}</Problem>}
    {!data ? !error && <Loading /> : <>
      <Panel title="Your firm’s formats" flush>{!data.formats.length ? <Empty icon={ScrollText} title="No formats yet"><p>Add a Word file that shows your usual layout, with all client details taken out. A partner approves it before it is used.</p></Empty>
        : <ul className="list forms">{data.formats.map((f) => <li key={f.id}><span><b>{f.name}</b><small>{label(f.kind)}. Added by {f.by}{f.approved_by && `. Approved by ${f.approved_by} on ${day(f.approved_at!)}`}</small></span>
          <Badge tone={f.approved_by ? "good" : "warn"}>{f.approved_by ? "Approved" : "Waiting for a partner"}</Badge><button onClick={() => setOpen({ f, title: f.name, text: f.text })}>{boss && !f.approved_by ? "Review" : "View"}</button>
          {(lawyer && (boss || !f.approved_by || f.mine)) && <Menu label={`Actions for ${f.name}`} items={[{ label: "Edit", icon: Pencil, run: () => setOpen({ f, title: f.name, text: f.text, edit: true }) }, ...(boss || (f.mine && !f.approved_by) ? [{ label: "Delete", icon: Trash2, danger: true, run: () => confirm({ title: `Delete ${f.name}?`, body: "Drafts already made from it stay as they are.", action: "Delete", run: async () => { await api(`/formats/${f.id}`, "DELETE"); await reload(); toast("Format deleted"); } }) }] : [])]} />}</li>)}</ul>}</Panel>
      <Panel title="Standard outlines" note="General outlines that come with the product. An advocate should check them before use. Your own format is better." flush><ul className="list">{data.kinds.map((k) => <li key={k.kind}><span><b>{k.label}</b><small>{k.outside ? "Outside court" : "For court"}{k.answers && `. Answers a ${k.answers}`}</small></span><button onClick={() => setOpen({ title: `${k.label}, standard outline`, text: k.outline })}>View</button></li>)}</ul></Panel>
    </>}
    {open === "add" && <Dialog title="Add a format" onClose={close}><Form label="Add" onCancel={close} submit={async () => { const f = new FormData(document.querySelector("dialog form") as HTMLFormElement); await api("/formats", "POST", f); await reload(); close(); toast("Added. A partner must approve it before use."); }}>
      <Select label="Kind of document" name="kind"><Kinds list={data!.kinds} /></Select><Field label="Name" name="name" maxLength={120} hint="For example: Written statement, civil court" />
      <Field label="Word file" name="file" type="file" accept=".docx" hint="Take out every client’s name and details first. Its text, letterhead, footer, font and margins are used." /></Form></Dialog>}
    {open && open !== "add" && (open.edit ? <Dialog title={`Edit ${open.title}`} onClose={close}><Form label="Save" onCancel={close} submit={async (v) => { await api(`/formats/${open.f!.id}`, "PATCH", { ...v, rev: open.f!.rev }); await reload(); close(); toast("Saved. A partner must approve it again."); }}>
      <Field label="Name" name="name" maxLength={120} defaultValue={open.f!.name} /><label className="field"><span>Text</span><textarea name="text" rows={16} required defaultValue={open.text} /></label></Form></Dialog>
      : <View {...open} boss={boss} onClose={close} done={async () => { await reload(); close(); toast("Approved. It can be used for drafts now."); }} />)}
  </>;
}
function View({ f, title, text, boss, onClose, done }: { f?: Format; title: string; text: string; boss: boolean; onClose: () => void; done: () => Promise<void> }) {
  const [sure, setSure] = useState(false), a = useAction(), ask = boss && f && !f.approved_by;
  return <Dialog title={title} onClose={onClose}><div className="fields">{f?.own && <Paper id={f.id} />}<pre className="sample" tabIndex={0}>{text}</pre>{ask && <Switch label="I have read this, and it has no client’s details" hint="The text is sent to the outside AI service whenever a draft uses it. The letterhead and footer are not. They are put on the Word and PDF files." checked={sure} onChange={setSure} />}{a.note}</div>
    <div className="foot"><button onClick={onClose}>Close</button>{ask && <button className="primary" disabled={!sure || a.busy} onClick={() => a.run(async () => { await api(`/formats/${f.id}/approve`, "POST", { rev: f.rev }); await done(); })}><BadgeCheck size={16} />Approve</button>}</div></Dialog>;
}
interface Part { lines: { text: string; align: "left" | "center" | "right"; bold: boolean; size: number | null }[]; logo: { png: string; w: number; align: "left" | "center" | "right" } | null }
/** What was read from the Word file, so a partner sees it before approving. */
function Paper({ id }: { id: string }) {
  const { data, error } = useApi<{ look: { font: string | null; size: number | null; first: Part | null; header: Part | null; footer: Part | null } | null }>(`/formats/${id}/look`), k = data?.look;
  if (error) return <Missing>{error}</Missing>;
  if (!k) return null;
  const parts = ([["First page", k.first], [k.first ? "Later pages" : "Top of each page", k.header], ["Bottom of each page", k.footer]] as const).filter((x) => x[1]);
  return <div className="paper"><p className="soft">{k.font ?? "Times New Roman"}{k.size && `, ${k.size} point`}{!parts.length && ". This file has no letterhead or footer."}</p>
    {parts.map(([t, b]) => <figure key={t}><figcaption>{t}</figcaption>{b!.logo && <p style={{ textAlign: b!.logo.align }}><img src={`data:image/png;base64,${b!.logo.png}`} alt="Logo" style={{ width: b!.logo.w }} /></p>}
      {b!.lines.map((l, i) => { const c = l.text.replace("\ue000", "1").replace("\ue001", "1").split("\t"); return <p key={i} style={{ textAlign: l.align, fontWeight: l.bold ? 600 : 400, fontSize: l.size ? Math.min(l.size * 1.2, 24) : 14, ...(c.length > 1 && { display: "flex", justifyContent: "space-between" }) }}>{c.length > 1 ? c.map((x, j) => <span key={j}>{x}</span>) : l.text.replace("\ue000", "1").replace("\ue001", "1") || "\u00a0"}</p>; })}</figure>)}</div>;
}
