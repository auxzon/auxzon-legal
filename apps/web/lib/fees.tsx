"use client";
import { Pencil, Trash2 } from "lucide-react";
import Link from "next/link";
import { ReactNode, useState } from "react";
import { Tone, useApi } from "./api";
import { iso, short } from "./hearings";
import { api, Badge, Dialog, Field, Form, Loading, Menu, Select, useTools } from "./ui";

export interface Work { id: string; matter_id: string; matter?: string; kind: "time" | "expense"; date: string; minutes: number | null; amount: number | null; text: string; mine: boolean; by: string; note: string | null }
export interface FeeNote { id: string; matter_id: string; matter?: string; status: "draft" | "issued" | "cancelled"; number: string | null; date: string | null; due: string | null; total: number; paid: number; client: string | null; late: boolean; rev: number; by: string }
export interface Payment { id: string; date: string; amount: number; how: keyof typeof HOW; ref: string; note: string | null; number: string | null; by: string }
export const HOW = { bank: "Bank transfer", upi: "UPI", cheque: "Cheque", cash: "Cash", tds: "Tax deducted (TDS)" } as const;

/** Paise to rupees, with the paise only where there are any. */
export const money = (n: number) => `₹${(n / 100).toLocaleString("en-IN", { minimumFractionDigits: n % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;
/** What someone typed as rupees, in paise, or null. */
export const paise = (s: string) => { const t = s.replace(/[₹,\s]/g, ""); return /^\d{1,9}(\.\d{1,2})?$/.test(t) && Number(t) > 0 ? Math.round(Number(t) * 100) : null; };
export const rupees = (n: number) => (n / 100).toFixed(n % 100 ? 2 : 0);
export const hours = (n: number) => [Math.floor(n / 60) && `${Math.floor(n / 60)} h`, (n % 60 || !n) && `${n % 60} min`].filter(Boolean).join(" ");
const amountOf = (s: string) => { const n = paise(s); if (!n) throw new Error("Write the amount in rupees, such as 2500 or 2,500.50."); return n; };

export function FeeState({ n }: { n: FeeNote }) {
  const [tone, label]: [Tone, string] = n.status === "draft" ? ["warn", "Draft"] : n.status === "cancelled" ? ["plain", "Cancelled"] : n.paid >= n.total ? ["good", "Paid"] : n.late ? ["bad", "Late"] : n.paid ? ["info", "Part paid"] : ["info", "Issued"];
  return <Badge tone={tone}>{label}</Badge>;
}
export const NoteTable = ({ list, inCase }: { list: FeeNote[]; inCase?: boolean }) => <div className="grid"><table className="listed"><thead><tr><th>Fee note</th><th>Client</th><th>Issued</th><th>Pay by</th><th className="num">Total</th><th className="num">To be paid</th><th>Status</th></tr></thead><tbody>{list.map((n) => <tr key={n.id}>
  <td className="main"><Link href={`/cases/${n.matter_id}/fees/${n.id}`}>{n.number ?? "Draft fee note"}</Link>{!inCase && <small>{n.matter}</small>}</td><td data-l="Client">{n.client ?? "Client removed"}</td><td data-l="Issued" className="when">{n.date ? short(n.date) : <span className="soft">Not yet</span>}</td><td data-l="Pay by" className="when">{n.due ? short(n.due) : <span className="soft">No date</span>}</td>
  <td data-l="Total" className="num">{money(n.total)}</td><td data-l="To be paid" className="num">{n.status === "issued" ? money(n.total - n.paid) : <span className="soft">None</span>}</td><td data-l="Status"><FeeState n={n} /></td></tr>)}</tbody></table></div>;

/** Time and expenses. An entry on a fee note stays as it is. */
export function WorkTable({ list, inCase, one, done }: { list: Work[]; inCase?: boolean; one?: boolean; done?: () => Promise<unknown> }) {
  const { toast, confirm } = useTools(), [edit, setEdit] = useState<Work | null>(null);
  return <><div className="grid"><table className="listed"><thead><tr><th>For</th><th>Date</th>{!one && <th>Person</th>}<th className="num">Time</th><th className="num">Expense</th>{done && <><th>Fee note</th><th className="end"><span className="hide">Actions</span></th></>}</tr></thead><tbody>{list.map((w) => <tr key={w.id}>
    <td className="main"><span>{w.text}</span>{!inCase && <small><Link href={`/cases/${w.matter_id}/fees`}>{w.matter}</Link></small>}</td><td data-l="Date" className="when">{short(w.date)}</td>{!one && <td data-l="Person">{w.mine ? "You" : w.by}</td>}<td data-l="Time" className={w.minutes ? "num" : "num nil"}>{w.minutes ? hours(w.minutes) : <span className="soft">None</span>}</td><td data-l="Expense" className={w.amount ? "num" : "num nil"}>{w.amount ? money(w.amount) : <span className="soft">None</span>}</td>
    {done && <><td data-l="Fee note">{w.note ? <Badge>On a fee note</Badge> : <span className="soft">Not yet</span>}</td><td className="end">{!w.note && <Menu label={`Actions for ${w.text}`} items={[{ label: "Change", icon: Pencil, run: () => setEdit(w) }, { label: "Delete", icon: Trash2, danger: true, run: () => confirm({ title: "Delete this entry?", body: `“${w.text}”, ${short(w.date)}, will be deleted for good.`, action: "Delete entry", run: async () => { await api(`/matters/${w.matter_id}/work/${w.id}`, "DELETE"); await done(); toast("Entry deleted"); } }) }]} />}</td></>}</tr>)}</tbody></table></div>
    {edit && <WorkDialog matter={edit.matter_id} old={edit} onClose={async (ok) => { setEdit(null); if (ok) { await done?.(); toast("Entry saved"); } }} />}</>;
}
/** The time and the expenses of a list, added up. */
export const Sums = ({ list }: { list: Work[] }) => <p className="soft sums">Together: {hours(list.reduce((n, w) => n + (w.minutes ?? 0), 0))} of time and {money(list.reduce((n, w) => n + (w.amount ?? 0), 0))} of expenses.</p>;

export function WorkDialog({ matter, cases, old, onClose }: { matter?: string; cases?: any[]; old?: Work; onClose: (ok?: boolean) => void }) {
  const [kind, setKind] = useState<"time" | "expense">(old?.kind ?? "time"), today = iso(new Date());
  return <Dialog title={old ? old.kind === "time" ? "Change this time" : "Change this expense" : "Add time or an expense"} onClose={() => onClose()}><Form label={old ? "Save changes" : kind === "time" ? "Add time" : "Add expense"} onCancel={() => onClose()} submit={async ({ matterId, h, m, rs, ...v }) => {
    const minutes = Number(h || 0) * 60 + Number(m || 0); if (kind === "time" && !minutes) throw new Error("Enter how long it took.");
    await api(`/matters/${matter ?? matterId}/work${old ? `/${old.id}` : ""}`, old ? "PATCH" : "POST", { ...v, ...(kind === "time" ? { minutes } : { amount: amountOf(rs!) }) }); onClose(true); }}>
    {!old && <div className="seg" role="group" aria-label="What to add">{(["time", "expense"] as const).map((k) => <button key={k} type="button" aria-pressed={k === kind} onClick={() => setKind(k)}>{k === "time" ? "Time" : "Expense"}</button>)}</div>}
    {cases && <Select label="Case" name="matterId" required defaultValue=""><option value="" disabled>Choose a case</option>{cases.map((c) => <option key={c.id} value={c.id}>{c.title}{c.case_number && `, ${c.case_number}`}</option>)}</Select>}
    <Field label={kind === "time" ? "What you did" : "What it was for"} name="text" maxLength={500} defaultValue={old?.text} placeholder={kind === "time" ? "Read the plaint and its papers" : "Court fee on the application"} />
    <div className="two"><Field label="Date" type="date" name="date" max={today} defaultValue={old?.date ?? today} />{kind === "time" ? <fieldset className="span"><legend>How long</legend><span><input aria-label="Hours" name="h" type="number" min={0} max={24} inputMode="numeric" defaultValue={old ? Math.floor(old.minutes! / 60) : ""} placeholder="0" />h</span><span><input aria-label="Minutes" name="m" type="number" min={0} max={59} inputMode="numeric" defaultValue={old ? old.minutes! % 60 : ""} placeholder="30" />min</span></fieldset>
      : <Field label="Amount in rupees" name="rs" inputMode="decimal" defaultValue={old ? rupees(old.amount!) : ""} placeholder="840" />}</div>
    {!old && <p className="soft">It is entered in your name. Partners and senior advocates on the case see it too.</p>}
  </Form></Dialog>;
}

export function PaymentDialog({ matter, notes, note, onClose }: { matter: string; notes: FeeNote[]; note?: string; onClose: (ok?: boolean) => void }) {
  const open = notes.filter((n) => n.status === "issued" && n.paid < n.total), [on, setOn] = useState(note ?? (open.length === 1 ? open[0]!.id : "")), left = open.find((n) => n.id === on), today = iso(new Date());
  return <Dialog title="Enter a payment" onClose={() => onClose()}><Form label="Save payment" onCancel={() => onClose()} submit={async ({ rs, ...v }) => { await api(`/matters/${matter}/payments`, "POST", { ...v, noteId: on, amount: amountOf(rs!) }); onClose(true); }}>
    <Select label="For" name="noteId" value={on} onChange={(e) => setOn(e.target.value)}>{open.map((n) => <option key={n.id} value={n.id}>{n.number}, {money(n.total - n.paid)} to be paid</option>)}<option value="">Money held in advance</option></Select>
    <div className="two"><Field key={on} label="Amount in rupees" name="rs" inputMode="decimal" defaultValue={left ? rupees(left.total - left.paid) : ""} /><Field label="Date" type="date" name="date" max={today} defaultValue={today} /><Select label="How" name="how">{Object.entries(HOW).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select><Field label="Reference" name="ref" optional maxLength={200} placeholder="UTR or cheque number" /></div>
    <p className="soft">This only records what you received. If the client deducted tax, enter that part as a payment of its own.</p></Form></Dialog>;
}
export function MoveDialog({ matter, p, notes, onClose }: { matter: string; p: Payment; notes: FeeNote[]; onClose: (ok?: boolean) => void }) {
  const open = notes.filter((n) => n.status === "issued" && n.total - n.paid >= p.amount);
  return <Dialog title={`Use ${money(p.amount)} for a fee note`} onClose={() => onClose()}>{open.length ? <Form label="Put on this fee note" onCancel={() => onClose()} submit={async (v) => { await api(`/matters/${matter}/payments/${p.id}`, "PATCH", v); onClose(true); }}><Select label="Fee note" name="noteId">{open.map((n) => <option key={n.id} value={n.id}>{n.number}, {money(n.total - n.paid)} to be paid</option>)}</Select></Form>
    : <><p>No fee note on this case has this much left to pay. To use a part of it, delete this entry and enter it as two payments.</p><div className="foot"><button onClick={() => onClose()}>Close</button></div></>}</Dialog>;
}
/** What is printed on the firm's fee notes. Fee notes already issued keep what they had. */
export function DetailsDialog({ onClose }: { onClose: (ok?: boolean) => void }) {
  const { data: v, error } = useApi("/fees/details");
  const area = (label: string, name: string, hint: ReactNode, place: string) => <label className="field"><span>{label}<em> (optional)</em></span><textarea name={name} rows={3} maxLength={name === "foot" ? 500 : 1000} defaultValue={v[name]} placeholder={place} />{hint && <small>{hint}</small>}</label>;
  return <Dialog title="Details on fee notes" onClose={() => onClose()}>{!v ? error ? <p className="error">{error}</p> : <Loading rows={3} /> : <Form label="Save details" onCancel={() => onClose()} submit={async (b) => { await api("/fees/details", "PUT", b); onClose(true); }}>
    <Field label="Name" name="name" minLength={2} maxLength={200} defaultValue={v.name} />{area("Address and contact", "text", "", "Second Floor, Court Road\nErnakulam 682011\nPhone and email")}{area("How to pay", "pay", "Bank account or UPI ID, as clients should see it. Check it twice.", "Account name, number and IFSC")}{area("Line at the end", "foot", "", "PAN, or anything your accountant asks you to print")}
    <p className="soft">New fee notes use these. Those already issued keep what they had.</p></Form>}</Dialog>;
}
