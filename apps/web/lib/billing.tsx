"use client";
import { Download, Pencil, ReceiptText } from "lucide-react";
import { useState } from "react";
import { api, day, PLAN, plural } from "./api";
import { Badge, Dialog, Empty, Field, Form, Panel, Select, useTools } from "./ui";

export const rupees = (paise: number) => "₹" + (paise / 100).toLocaleString("en-IN", paise % 100 ? { minimumFractionDigits: 2 } : {});
interface Plan { id: string; name: string; seats: number; storage: number; base: number; total: number }
export interface Bill { on: boolean; test: boolean; rate: number; states: Record<string, string>; plans: Plan[]; details: { name: string; address: string; state: string; gstin: string } | null; now: { id: string; plan: string; base: number; total: number; status: string; until: string | null } | null; invoices: { id: string; number: string; date: string; from: string; to: string; plan: string; total: number }[] }

function Details({ b, first, onClose, saved }: { b: Bill; first: boolean; onClose: () => void; saved: () => Promise<unknown> }) {
  const d = b.details;
  return <Dialog title="Invoice details" onClose={onClose}><Form label={first ? "Save and go on" : "Save details"} onCancel={onClose} submit={async (v) => { await api("/billing/details", "PUT", { name: v.name, address: v.address, state: v.state, gstin: v.gstin }); await saved(); }}>
    <p className="soft">These go on your GST invoices. Invoices already made do not change.</p>
    <Field label="Name on the invoice" name="name" defaultValue={d?.name} minLength={2} maxLength={200} autoFocus autoComplete="organization" />
    <label className="field"><span>Address with PIN code</span><textarea name="address" rows={3} required minLength={5} maxLength={400} defaultValue={d?.address} autoComplete="street-address" /></label>
    <Select label="State" name="state" defaultValue={d?.state ?? "32"}>{Object.entries(b.states).sort((x, y) => x[1].localeCompare(y[1])).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select>
    <Field label="GSTIN" name="gstin" optional defaultValue={d?.gstin} maxLength={15} autoCapitalize="characters" spellCheck={false} hint="Leave it empty if you are not registered for GST." />
  </Form></Dialog>;
}

/** The plan a firm pays for: choosing, cancelling, invoice details and invoices. */
export function Billing({ b, ended, trial, reload }: { b: Bill; ended: boolean; trial: boolean; reload: () => Promise<unknown> }) {
  const { confirm, toast } = useTools(), [want, setWant] = useState<Plan | null>(null), [edit, setEdit] = useState(false), n = b.now, pays = n?.status === "active" || n?.status === "failing";
  const cancel = () => confirm({ title: "Cancel your plan?", action: "Cancel plan", body: <><p>No more payments will be taken.</p><p>{n!.until ? `What you have paid for goes on until the end of ${day(n!.until)}. ` : ""}After that new work stops. Nothing is deleted, and you can still open, download and delete everything.</p></>, run: async () => { await api("/billing/cancel", "POST"); await reload(); toast("Plan cancelled"); } });
  return <>
    {n && n.status !== "pending" && <Panel title="Payment" flush><ul className="list set">
      <li><span><b>{PLAN[n.plan]}, {rupees(n.total)} a month with GST</b><small>{n.status === "active" ? `Paid until ${day(n.until!)}. The next payment is taken by itself after that.` : n.status === "failing" ? "The last payment did not go through. It is tried again by itself. Check your card or UPI." : `Cancelled. No more payments are taken. It works until the end of ${day(n.until!)}.`}</small></span>
        <Badge tone={n.status === "active" ? "good" : n.status === "failing" ? "bad" : "plain"}>{n.status === "active" ? "Paid" : n.status === "failing" ? "Payment failed" : "Cancelled"}</Badge>{pays && <button onClick={cancel}>Cancel plan</button>}</li>
    </ul></Panel>}
    {!pays && <Panel title={ended || trial ? "Choose a plan" : "Choose your next plan"} flush><ul className="list set">
      {b.plans.map((p) => <li key={p.id}><span><b>{p.name}: {rupees(p.base)} a month</b><small>{plural(p.seats, "person", "people")}, {p.storage.toLocaleString("en-IN")} GB of storage. {rupees(p.total)} with {b.rate}% GST.</small></span><button aria-label={`Choose ${p.name}`} onClick={() => setWant(p)}>Choose</button></li>)}
    </ul></Panel>}
    <Panel title="Invoices" flush action={<button onClick={() => setEdit(true)}><Pencil size={16} aria-hidden="true" />Invoice details</button>}>{!b.invoices.length ? <Empty icon={ReceiptText} title="No invoices yet"><p>Each payment makes a GST invoice, which you can download here.</p></Empty> :
      <div className="grid"><table className="tight"><thead><tr><th>Invoice</th><th>Date</th><th>Paid for</th><th className="num">Amount</th><th><span className="hide">Actions</span></th></tr></thead>
        <tbody>{b.invoices.map((i) => <tr key={i.id}><td className="main">{i.number}</td><td data-l="Date">{day(i.date)}</td><td data-l="Paid for">{PLAN[i.plan]}, {day(i.from)} to {day(i.to)}</td><td className="num" data-l="Amount">{rupees(i.total)}</td><td className="end"><a className="icon" href={`/api/billing/invoices/${i.id}/pdf`} download aria-label={`Download invoice ${i.number}`} title="Download invoice"><Download size={16} /></a></td></tr>)}</tbody></table></div>}</Panel>
    {(edit || (want && !b.details)) && <Details b={b} first={!edit} onClose={() => { setEdit(false); setWant(null); }} saved={async () => { await reload(); if (edit) { setEdit(false); toast("Invoice details saved"); } }} />}
    {want && b.details && !edit && <Dialog title={`${want.name} plan`} onClose={() => setWant(null)}><Form label="Continue to payment" onCancel={() => setWant(null)} submit={async () => { location.href = (await api("/billing/start", "POST", { plan: want.id })).url; await new Promise(() => {}); }}>
      <p><b>{rupees(want.total)} is charged each month</b>, by itself, until you cancel. That is {rupees(want.base)} and {b.rate}% GST.</p>
      <p>The plan starts on the day you pay, for {plural(want.seats, "person", "people")}.{ended ? "" : ` Days left on your ${trial ? "free trial" : "plan now"} are not added.`} You can cancel at any time on this page.</p>
      <p className="soft">The invoice is made out to {b.details.name}, {b.states[b.details.state]}. You give your card or UPI details to the payment company, not to us.</p>
    </Form></Dialog>}
  </>;
}
