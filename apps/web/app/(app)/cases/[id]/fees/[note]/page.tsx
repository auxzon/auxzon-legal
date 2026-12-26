"use client";
import { Ban, Check, Download, HandCoins, Pencil, Plus, Trash2, X } from "lucide-react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useState } from "react";
import { day, useApi } from "@/lib/api";
import { noCase, useCase } from "@/lib/case";
import { FeeState, HOW, hours, money, paise, PaymentDialog, rupees, Work } from "@/lib/fees";
import { iso, long, plus, short } from "@/lib/hearings";
import { api, Field, Head, Loading, Menu, Missing, Panel, Problem, Select, useAction, useMe, useTools, useUnsaved } from "@/lib/ui";

export default function Page() { const { id, note } = useParams<{ id: string; note: string }>(); return note === "new" ? <New id={id} /> : <Note key={note} id={id} note={note} />; }

function New({ id }: { id: string }) {
  const router = useRouter(), { data: m, error: gone } = useCase(id), { data: d, error } = useApi(`/matters/${id}/fees`), { toast } = useTools();
  if (error || gone) return <Missing>{noCase(error || gone)}</Missing>;
  if (!d || !m) return <Loading />;
  if (!d.lead) return <Problem>Fee notes are written by partners and senior advocates on the case.</Problem>;
  return <><Head title="New fee note" crumbs={[["/cases", "Cases"], [`/cases/${id}`, m.title], [`/cases/${id}/fees`, "Fees"]]} />
    {d.clients.length ? <Editor id={id} clients={d.clients} waiting={d.work.filter((w: Work) => !w.note)} save={async (b) => { const r = await api(`/matters/${id}/fee-notes`, "POST", b); toast("Draft saved"); router.replace(`/cases/${id}/fees/${r.id}`); }} close={() => router.push(`/cases/${id}/fees`)} />
      : <Panel><p>No client is on this case yet. <Link href={`/cases/${id}`}>Add the client</Link> on the Overview page first.</p></Panel>}</>;
}

interface Line { key: string; text: string; amount: string }
let made = 0; const line = (text = "", amount = "", key = `l${++made}`): Line => ({ key, text, amount });
/** The words and amounts of a fee note. For a new one, time and expenses can be put on it. */
function Editor({ id, clients, waiting = [], old, save, close }: { id: string; clients: any[]; waiting?: Work[]; old?: any; save: (b: object) => Promise<unknown>; close: () => void }) {
  const a = useAction(), [client, setClient] = useState<string>(old?.client_id ?? clients[0]?.id ?? ""), [due, setDue] = useState<string>(old ? old.due ?? "" : plus(iso(new Date()), 15)), [note, setNote] = useState<string>(old?.note ?? ""), [rate, setRate] = useState(""), [typed, setTyped] = useState(false);
  const [on, setOn] = useState<string[]>(() => waiting.map((w) => w.id)), spent = (w: Work) => line(w.text, rupees(w.amount!), w.id), [lines, setLines] = useState<Line[]>(() => old ? old.lines.map((l: any) => line(l.text, rupees(l.amount))) : [line(), ...waiting.filter((w) => w.amount).map(spent)]);
  useUnsaved(typed);
  // One line for all the time that is ticked, once an hourly rate is given. The person can change it like any other.
  const timed = (ids: string[], r: string, ls: Line[]) => { const min = waiting.filter((w) => w.minutes && ids.includes(w.id)).reduce((n, w) => n + w.minutes!, 0), p = paise(r), rest = ls.filter((l) => l.key !== "time"); if (!p || !min) return rest; const t = line(`Professional time, ${hours(min)} at ${money(p)} an hour`, rupees(Math.round((p * min) / 6000) * 100), "time"); return [t, ...rest.filter((l) => l.text || l.amount)]; };
  const tick = (w: Work) => { const yes = !on.includes(w.id), ids = yes ? [...on, w.id] : on.filter((x) => x !== w.id); setTyped(true); setOn(ids); setLines((ls) => w.amount ? (yes ? [...ls, spent(w)] : ls.filter((l) => l.key !== w.id)) : timed(ids, rate, ls)); };
  const set = (k: string, v: Partial<Line>) => { setTyped(true); setLines(lines.map((l) => (l.key === k ? { ...l, ...v } : l))); }, used = lines.filter((l) => l.text.trim() || l.amount.trim()), total = used.reduce((n, l) => n + (paise(l.amount) ?? 0), 0);
  const go = () => a.run(async () => {
    if (!used.length) throw new Error("Add at least one line, with what it is for and the amount."); const bad = used.find((l) => !l.text.trim() || !paise(l.amount)); if (bad) throw new Error(bad.text.trim() ? `Write the amount for “${bad.text.trim()}” in rupees, such as 2500 or 2,500.50.` : "Say what each amount is for.");
    setTyped(false); try { await save({ clientId: client, due, note, lines: used.map((l) => ({ text: l.text.trim(), amount: paise(l.amount) })), ...(old ? {} : { work: on }) }); } catch (e) { setTyped(true); throw e; } });
  return <>
    {!!waiting.length && <Panel title="Time and expenses not on a fee note yet" note="Tick what this fee note covers. It is marked, so that it is not billed twice" flush><ul className="list ticks">{waiting.map((w) => <li key={w.id}><label><input type="checkbox" checked={on.includes(w.id)} onChange={() => tick(w)} /><span><b>{w.text}</b><small>{short(w.date)}, {w.mine ? "you" : w.by}</small></span><span className="num">{w.minutes ? hours(w.minutes) : money(w.amount!)}</span></label></li>)}</ul>
      {waiting.some((w) => w.minutes) && <div className="pad rate"><Field label="Rate for an hour, in rupees" optional inputMode="decimal" value={rate} onChange={(e) => { setTyped(true); setRate(e.target.value); setLines((ls) => timed(on, e.target.value, ls)); }} hint="Makes a line for the time that is ticked. Leave it empty if you charge an amount of your own." /></div>}</Panel>}
    <Panel title="Fee note"><div className="fields"><div className="two"><Select label="Client" value={client} onChange={(e) => { setTyped(true); setClient(e.target.value); }}>{!clients.some((c) => c.id === client) && <option value={client} disabled>Choose a client</option>}{clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select><Field label="Pay by" type="date" optional min={iso(new Date())} value={due} onChange={(e) => { setTyped(true); setDue(e.target.value); }} /></div>
      <fieldset className="lines"><legend>What it is for</legend>{lines.map((l, i) => <div key={l.key}><input aria-label={`Line ${i + 1}, what it is for`} value={l.text} maxLength={500} placeholder="Professional fee for the written statement" onChange={(e) => set(l.key, { text: e.target.value })} /><input className="num" aria-label={`Line ${i + 1}, amount in rupees`} inputMode="decimal" value={l.amount} placeholder="₹" onChange={(e) => set(l.key, { amount: e.target.value })} /><button type="button" className="icon" aria-label={`Remove line ${i + 1}`} title="Remove line" onClick={() => { setTyped(true); setLines(lines.filter((x) => x.key !== l.key)); }}><X size={17} /></button></div>)}
        <div className="total"><button type="button" className="slim" onClick={() => setLines([...lines, line()])}><Plus size={15} />Add a line</button><p>Total <b>{money(total)}</b></p></div></fieldset>
      <label className="field"><span>Note to the client<em> (optional)</em></span><textarea rows={3} maxLength={2000} value={note} onChange={(e) => { setTyped(true); setNote(e.target.value); }} /></label>
      <p className="soft">The app adds no GST and no other tax. Ask your accountant whether you have to charge it, and add it as a line if so.</p>{a.note}</div>
      <div className="foot"><button onClick={() => { setTyped(false); close(); }}>Cancel</button><button className="primary" disabled={a.busy} onClick={go}>{a.busy ? "Please wait…" : old ? "Save changes" : "Save as draft"}</button></div></Panel>
  </>;
}

function Note({ id, note }: { id: string; note: string }) {
  const base = `/matters/${id}/fee-notes/${note}`, me = useMe(), router = useRouter(), { toast, confirm } = useTools(), { data: n, error, reload } = useApi(base), [edit, setEdit] = useState(false), [pay, setPay] = useState(false);
  if (error && !n) return <Missing>{error === "Not found." || /role/.test(error) ? "This fee note does not exist, or it is not open to you." : error}</Missing>;
  if (!n) return <Loading />;
  const draft = n.status === "draft", left = n.total - n.paid;
  const issue = () => confirm({ title: `Issue this fee note for ${money(n.total)}?`, safe: true, action: "Issue fee note", body: <>It gets today’s date and the next number of your firm, and its text can no longer be changed. Nothing is sent to {n.to.name || "the client"}. You download the PDF and send it yourself.{!n.set && <> <b>Your firm’s address and how to pay are not entered yet.</b> A partner can add them on the Time and fees page first.</>}</>, run: async () => { const r = await api(`${base}/issue`, "POST", { rev: n.rev }); await reload(); toast(`Issued as ${r.number}`); } });
  return <>
    <Head title={n.number ?? "Draft fee note"} crumbs={[["/cases", "Cases"], [`/cases/${id}`, n.matter], [`/cases/${id}/fees`, "Fees"]]} tags={<FeeState n={n} />} sub={`${money(n.total)} for ${n.to.name || "a client who was removed"}`}>
      {!edit && <>{me.mayDownload && <a className="button" href={`/api${base}/pdf`}><Download size={16} />Download PDF</a>}{draft && <><button onClick={() => setEdit(true)}><Pencil size={16} />Change</button><button className="primary" disabled={n.sample} title={n.sample ? "The sample case’s fee note cannot be issued" : undefined} onClick={issue}><Check size={16} />Issue</button></>}{n.status === "issued" && left > 0 && <button className="primary" onClick={() => setPay(true)}><HandCoins size={16} />Enter a payment</button>}
        {n.status !== "cancelled" && <Menu label="Actions for this fee note" items={[draft ? { label: "Delete", icon: Trash2, danger: true, run: () => confirm({ title: "Delete this draft?", body: "Its time and expenses can then be put on another fee note.", action: "Delete draft", run: async () => { await api(base, "DELETE"); toast("Draft deleted"); router.push(`/cases/${id}/fees`); } }) }
          : { label: "Cancel fee note", icon: Ban, danger: true, run: () => confirm({ title: `Cancel ${n.number}?`, body: "It stays on record as cancelled, and its number is not used again. Its time and expenses can be put on a new fee note. Tell the client yourself.", action: "Cancel fee note", run: async () => { await api(`${base}/cancel`, "POST"); await reload(); toast("Fee note cancelled"); } }) }]} />}</>}</Head>
    {n.sample && draft && <p className="note info">This belongs to the sample case. You can change it and download it, but not issue it.</p>}
    {edit ? <Editor id={id} clients={n.clients} old={n} save={async (b) => { await api(base, "PATCH", { ...b, rev: n.rev }); await reload(); setEdit(false); toast("Saved"); }} close={() => setEdit(false)} />
      : <div className="cols"><div><section className="panel bill"><header><div><b>{n.from.name}</b>{n.from.text && <p>{n.from.text}</p>}</div><div><b>Fee note</b><p>{n.number ?? "No number yet"}{n.date && <><br />{short(n.date)}</>}</p></div></header>
          <p className="soft">To</p><p><b>{n.to.name || "Client removed"}</b>{n.to.address && <><br />{n.to.address}</>}</p><p>Case: {n.matter}</p>
          <table><thead><tr><th>For</th><th className="num">Amount</th></tr></thead><tbody>{n.lines.map((l: any, i: number) => <tr key={i}><td>{l.text}</td><td className="num">{money(l.amount)}</td></tr>)}</tbody><tfoot><tr><th>Total</th><td className="num"><b>{money(n.total)}</b></td></tr></tfoot></table>
          {n.note && <p className="letter">{n.note}</p>}{n.from.pay && <><p className="soft">How to pay</p><p className="letter">{n.from.pay}</p></>}{n.from.foot && <p className="letter soft">{n.from.foot}</p>}</section></div>
        <aside><Panel title="Details"><dl className="facts">{([["Status", n.status === "draft" ? "Draft, nobody has been asked to pay" : n.status === "cancelled" ? "Cancelled" : left ? `${money(left)} still to be paid` : "Paid in full"], ["Pay by", n.due && long(n.due)], ["Written by", `${n.by}, ${day(n.created_at)}`], ["Issued by", n.issued_by && `${n.issued_by}, ${day(n.issued_at)}`]] as [string, string | null][]).filter(([, v]) => v).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl></Panel>
          {!!n.payments.length && <Panel title="Payments" flush><ul className="list">{n.payments.map((p: any) => <li key={p.id}><span><b>{money(p.amount)}</b><small>{short(p.date)}, {HOW[p.how as "upi"]}{p.ref && `, ${p.ref}`}</small></span></li>)}</ul></Panel>}
          {!!n.work.length && <Panel title="Time and expenses on it" flush><ul className="list">{n.work.map((w: Work) => <li key={w.id}><span><b>{w.text}</b><small>{short(w.date)}, {w.mine ? "you" : w.by}, {w.minutes ? hours(w.minutes) : money(w.amount!)}</small></span></li>)}</ul></Panel>}</aside></div>}
    {pay && <PaymentDialog matter={id} notes={[n]} note={n.id} onClose={async (ok) => { setPay(false); if (ok) { await reload(); toast("Payment saved"); } }} />}
  </>;
}
