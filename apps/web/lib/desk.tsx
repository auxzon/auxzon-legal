"use client";
import Link from "next/link";
import { useState } from "react";
import { Tone } from "./api";
import { Dictate } from "./dictate";
import { iso } from "./hearings";
import { api, Badge, Dialog, Field, Form, Select, Switch, useMe, useUnsaved } from "./ui";

export const TALK = { meeting: "Meeting", call: "Phone call", message: "Message", email: "Email", letter: "Letter" } as const;
export interface Contact { id: string; kind: keyof typeof TALK; date: string; client: string | null; who: string; subject: string; start: string; by: string; lawyers_only: boolean; may: boolean; job: string | null; summarised: boolean; checked_by: string | null }
/** The two halves of a case's Client tab. */
export const ClientParts = ({ id, at }: { id: string; at: "contact" | "updates" }) => <div className="bar"><nav className="seg" aria-label="Contact with the client">{([["contact", "Calls and meetings"], ["updates", "Updates"]] as const).map(([k, l]) => <Link key={k} href={`/cases/${id}/${k}`} aria-current={k === at ? "true" : undefined}>{l}</Link>)}</nav></div>;
export function Summed({ c }: { c: { job: string | null; summarised: boolean; checked_by: string | null } }) {
  const [tone, label, busy]: [Tone, string, boolean?] = c.job === "queued" || c.job === "running" ? ["info", "AI is writing", true] : c.summarised ? c.checked_by ? ["good", "Checked"] : ["warn", "To check"] : ["plain", ""];
  return label ? <Badge tone={tone} busy={busy}>{label}</Badge> : <span className="soft">None</span>;
}
/** With whom, when, and what was said. */
export function ContactDialog({ id, clients, old, onClose }: { id: string; clients: { id: string; name: string }[]; old?: any; onClose: (id?: string) => void }) {
  const me = useMe(), [typed, setTyped] = useState(false), [only, setOnly] = useState<boolean>(old?.lawyers_only ?? false), [client, setClient] = useState<string>(old ? old.client_id ?? "" : clients.length === 1 ? clients[0]!.id : ""), today = iso(new Date()), lawyer = me.role !== "intern" && me.role !== "assistant"; useUnsaved(typed);
  const shut = () => { if (!typed || window.confirm("Close without saving your notes?")) onClose(); };
  return <Dialog title={old ? "Change this record" : "Record a call or meeting"} onClose={shut}><div onChange={() => setTyped(true)}><Form label={old ? "Save changes" : "Save"} onCancel={shut} submit={async (v) => { const b = { ...v, clientId: client, ...(lawyer && { lawyersOnly: only }) }; const r = await api(`/matters/${id}/contacts${old ? `/${old.id}` : ""}`, old ? "PATCH" : "POST", old ? { ...b, rev: old.rev } : b); setTyped(false); onClose(old?.id ?? r.id); }}>
    <div className="two"><Select label="Kind" name="kind" defaultValue={old?.kind ?? "meeting"}>{Object.entries(TALK).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select><Field label="Date" type="date" name="date" max={today} defaultValue={old?.date ?? today} />
      <Select label="Client" name="clientId" value={client} onChange={(e) => setClient(e.target.value)}>{old?.client_id && !clients.some((c) => c.id === old.client_id) && <option value={old.client_id}>{old.client}</option>}{clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}<option value="">Someone else</option></Select><Field label={client ? "Who else was there" : "With whom"} name="who" optional={!!client} maxLength={200} defaultValue={old?.who} placeholder={client ? "Her sister" : "The client’s brother"} /></div>
    <Field label="About" name="subject" maxLength={200} defaultValue={old?.subject} placeholder="First meeting after the summons" />
    <label className="field"><span>Notes<em> (optional)</em></span><textarea name="text" rows={9} maxLength={20000} defaultValue={old?.text} placeholder="What was said, what you advised, and what each side has to do. Rough notes are fine, in English or Malayalam." /></label>
    <Dictate id={id} />
    {lawyer && <Switch label="For lawyers only" checked={only} onChange={(v) => setOnly(v)} hint="Interns and legal assistants on this case do not see it." />}
    {old?.summary && <p className="soft">If you change the notes, the AI summary is taken away, because it no longer matches.</p>}
  </Form></div></Dialog>;
}
