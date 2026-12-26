"use client";
import { ArrowRightLeft, Clock, HandCoins, Plus, ReceiptIndianRupee, Trash2, Undo2 } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { useApi } from "@/lib/api";
import { CaseHead, noCase, useCase } from "@/lib/case";
import { FeeNote, HOW, hours, money, MoveDialog, NoteTable, Payment, PaymentDialog, Sums, Work, WorkDialog, WorkTable } from "@/lib/fees";
import { short } from "@/lib/hearings";
import { api, Empty, Item, Loading, Menu, Panel, Problem, useAction, useMe, useTools } from "@/lib/ui";

export default function Fees() {
  const { id } = useParams<{ id: string }>(), me = useMe(), { toast, confirm } = useTools(), a = useAction(), { data: m } = useCase(id), { data: d, error, reload } = useApi<{ lead: boolean; work: Work[]; notes?: FeeNote[]; payments?: Payment[]; sums?: any; clients?: any[] }>(`/matters/${id}/fees`), [open, setOpen] = useState<"work" | "pay" | Payment | null>(null);
  if (error) return <Problem>{noCase(error)}</Problem>;
  if (!m || !d) return <><CaseHead id={id} tab="Fees" /><Loading /></>;
  const own = !me.supportUntil, wait = d.work.filter((w) => !w.note), done = async (said: string, ok?: boolean | void) => { setOpen(null); if (ok) { await reload(); toast(said); } };
  const items = (p: Payment): Item[] => [p.note ? { label: "Hold in advance instead", icon: Undo2, run: () => { a.run(async () => { await api(`/matters/${id}/payments/${p.id}`, "PATCH", { noteId: "" }); await reload(); toast("Held in advance"); }); } } : { label: "Use for a fee note", icon: ArrowRightLeft, run: () => setOpen(p) },
    { label: "Delete", icon: Trash2, danger: true, run: () => confirm({ title: "Delete this payment?", body: `${money(p.amount)}, received on ${short(p.date)}. Delete it only if it was entered by mistake. The activity log keeps the date and the amount.`, action: "Delete payment", run: async () => { await api(`/matters/${id}/payments/${p.id}`, "DELETE"); await reload(); toast("Payment deleted"); } }) }];
  return <>
    <CaseHead id={id} tab="Fees">{own && <button className={d.lead ? undefined : "primary"} onClick={() => setOpen("work")}><Clock size={16} />Add time or expense</button>}{d.lead && <Link className="button primary" href={`/cases/${id}/fees/new`}><Plus size={17} />New fee note</Link>}</CaseHead>
    {a.note}
    {d.sums && <dl className="figures"><div><dt>Issued</dt><dd>{money(d.sums.billed)}</dd></div><div><dt>Paid</dt><dd>{money(d.sums.paid)}</dd></div><div><dt>Still to be paid</dt><dd>{money(d.sums.due)}</dd></div><div><dt>Held in advance</dt><dd>{money(d.sums.advance)}</dd></div></dl>}
    {d.notes && <Panel title="Fee notes" flush>{d.notes.length ? <NoteTable list={d.notes} inCase /> : <Empty icon={ReceiptIndianRupee} title="No fee note yet">Write one from the time and expenses below, or with an amount of your own.</Empty>}</Panel>}
    <Panel title={d.lead ? "Time and expenses" : "Your time and expenses"} note={d.lead && wait.length ? `Not on a fee note yet: ${hours(wait.reduce((n, w) => n + (w.minutes ?? 0), 0))} and ${money(wait.reduce((n, w) => n + (w.amount ?? 0), 0))} of expenses` : undefined} flush>{d.work.length ? <><WorkTable list={d.work} inCase one={!d.lead} done={own ? reload : undefined} /><Sums list={d.work} /></> : <Empty icon={Clock} title="Nothing entered yet">Enter the time you spend on this case and what you pay for it, such as court fee and copies.</Empty>}</Panel>
    {d.payments && <Panel title="Payments" action={<button onClick={() => setOpen("pay")}><HandCoins size={16} />Enter a payment</button>} flush>{d.payments.length ? <div className="grid"><table className="listed"><thead><tr><th>For</th><th>Received</th><th>How</th><th>Reference</th><th className="num">Amount</th><th className="end"><span className="hide">Actions</span></th></tr></thead><tbody>{d.payments.map((p) => <tr key={p.id}>
      <td className="main">{p.note ? <Link href={`/cases/${id}/fees/${p.note}`}>{p.number}</Link> : <span>Held in advance</span>}</td><td data-l="Received" className="when">{short(p.date)}</td><td data-l="How">{HOW[p.how]}</td><td data-l="Reference">{p.ref || <span className="soft">None</span>}</td><td data-l="Amount" className="num">{money(p.amount)}</td><td className="end"><Menu label={`Actions for ${money(p.amount)} on ${short(p.date)}`} items={items(p)} /></td></tr>)}</tbody></table></div> : <Empty icon={HandCoins} title="No payment yet">Enter what the client pays, also what they pay in advance.</Empty>}</Panel>}
    {!d.lead && own && <p className="soft">You see only what you entered yourself. Fee notes and payments are for partners and senior advocates on the case.</p>}
    {open === "work" && <WorkDialog matter={id} onClose={(ok) => done("Added", ok)} />}
    {open === "pay" && <PaymentDialog matter={id} notes={d.notes!} onClose={(ok) => done("Payment saved", ok)} />}
    {open && typeof open === "object" && <MoveDialog matter={id} p={open} notes={d.notes!} onClose={(ok) => done("Put on the fee note", ok)} />}
  </>;
}
