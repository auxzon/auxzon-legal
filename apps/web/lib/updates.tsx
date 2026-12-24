"use client";
import Link from "next/link";
import { useState } from "react";
import { Tone } from "./api";
import { short } from "./hearings";
import { api, Badge, Dialog, Form, Select, Switch } from "./ui";

export const LANG = { en: "English", ml: "Malayalam" } as const;
export function State({ u }: { u: { status: string; how: string | null; job: string | null; written: boolean; stuck?: boolean } }) {
  const [tone, label, busy]: [Tone, string, boolean?] = u.status === "sent" ? ["good", u.how === "email" ? "Sent by email" : "Given another way"] : u.status === "failed" ? ["bad", "Not sent"] : u.status === "sending" ? (u.stuck ? ["bad", "May not have been sent"] : ["info", "Sending", true])
    : u.written ? ["warn", "To approve"] : u.job === "failed" ? ["bad", "Not written"] : ["info", "AI is writing", true];
  return <Badge tone={tone} busy={busy}>{label}</Badge>;
}
/** What to tell, to whom, and in which language. AI writes it, or the person does. */
export function UpdateDialog({ id, data, hearing, onClose }: { id: string; data: any; hearing?: string; onClose: (u?: string) => void }) {
  const can = data.ai && data.allowed, [ai, setAi] = useState<boolean>(can);
  return <Dialog title="New update for a client" onClose={() => onClose()}>{!data.clients.length ? <><p>No client is on this case yet. <Link href={`/cases/${id}`}>Add the client</Link> on the Documents page first.</p><div className="foot"><button onClick={() => onClose()}>Close</button></div></>
    : <Form label={ai ? "Write with AI" : "Continue"} onCancel={() => onClose()} submit={async (v) => onClose((await api(`/matters/${id}/updates`, "POST", { ...v, ai })).id)}>
      <div className="two"><Select label="Client" name="clientId" required defaultValue={data.clients.length === 1 ? data.clients[0].id : ""}><option value="" disabled>Choose a client</option>{data.clients.map((c: any) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select>
        <Select label="Language" name="lang" defaultValue="en">{Object.entries(LANG).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></div>
      <Select label="About" name="hearingId" defaultValue={hearing ?? data.hearings[0]?.id ?? ""}>{data.hearings.map((h: any) => <option key={h.id} value={h.id}>Hearing on {short(h.date)}{h.purpose && `, ${h.purpose}`}</option>)}<option value="">Something else</option></Select>
      <label className="field"><span>What else to tell the client<em> (optional)</em></span><textarea name="note" rows={3} maxLength={2000} placeholder="Bring the original receipts to the office before the next date" /></label>
      <Switch label="Write it with AI" checked={ai} disabled={!can} onChange={setAi} hint={!data.ai ? "AI is not set up on this server." : !data.allowed ? "AI is turned off for this case." : "AI gets what was entered for this hearing, the dates ahead, the case’s title, court and side, and your note. It gets no papers, and not the client’s contact details."} />
      <p className="soft">Nothing is sent now. A partner or senior advocate reads it and approves it first.</p></Form>}</Dialog>;
}
