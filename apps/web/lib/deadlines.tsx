"use client";
import { BadgeCheck, CalendarClock, Check, Pencil, Trash2, Undo2 } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { DateBox, iso, local, long, plus } from "./hearings";
import { api, Badge, Dialog, Empty, Field, Form, Menu, Panel, Select, Switch, useMe, useTools } from "./ui";

type Unit = "days" | "months";
export interface Deadline { id: string; matter_id: string; what: string; due: string; basis: string; from: string | null; span: number | null; unit: Unit | null; done: string | null; confirmed_by: string | null; confirmed_at: string | null; by: string; late: boolean; title?: string; case_number?: string; court?: string }

/** Common periods, to start from. They are the general rule only. Special laws, extensions and later changes are for the advocate to check. */
const USUAL: { what: string; from: string; span: number; unit: Unit; basis: string; more?: string }[] = [
  { what: "Written statement", from: "service of summons", span: 30, unit: "days", basis: "Order VIII Rule 1, Code of Civil Procedure", more: "The court may allow more time, usually up to 90 days. Commercial suits have their own limit." },
  { what: "First appeal to the High Court", from: "date of the decree or order", span: 90, unit: "days", basis: "Limitation Act 1963, Article 116(a)" },
  { what: "First appeal to another court", from: "date of the decree or order", span: 30, unit: "days", basis: "Limitation Act 1963, Article 116(b)" },
  { what: "Review", from: "date of the decree or order", span: 30, unit: "days", basis: "Limitation Act 1963, Article 124" },
  { what: "Civil or criminal revision", from: "date of the decree, order or sentence", span: 90, unit: "days", basis: "Limitation Act 1963, Article 131" },
  { what: "Special leave petition", from: "date of the judgment or order", span: 90, unit: "days", basis: "Limitation Act 1963, Article 133(c)", more: "Shorter periods apply where a death sentence is involved, or the High Court refused a certificate." },
  { what: "Notice for a returned cheque", from: "day the bank’s information was received", span: 30, unit: "days", basis: "Negotiable Instruments Act 1881, section 138, proviso (b)" },
  { what: "Complaint for a returned cheque", from: "day the 15 days given to pay ended", span: 1, unit: "months", basis: "Negotiable Instruments Act 1881, section 142(1)(b)" },
  { what: "Written version in a consumer case", from: "day the complaint was received", span: 30, unit: "days", basis: "Consumer Protection Act 2019, section 38(2)(a)", more: "The Commission may allow up to 15 days more." },
  { what: "Appeal to the State Consumer Commission", from: "date of the order", span: 45, unit: "days", basis: "Consumer Protection Act 2019, section 41" },
];
/** The first day is left out. A month ends on the same day of the month, or on its last day. */
export const count = (from: string, n: number, unit: Unit) => { if (unit === "days") return plus(from, n); const d = local(from), day = d.getDate(); d.setDate(1); d.setMonth(d.getMonth() + n); d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate())); return iso(d); };

export function DeadlineDialog({ matter, cases, old, start, onClose }: { matter?: string; cases?: any[]; old?: Deadline; start?: { what: string; basis: string; due?: string }; onClose: (said?: string) => void }) {
  const me = useMe(), lawyer = ["partner", "senior", "junior"].includes(me.role), [mode, setMode] = useState<"count" | "date">((old && !old.from) || start?.due ? "date" : "count"), [pick, setPick] = useState(""), usual = USUAL[Number(pick)], chosen = pick !== "" ? usual : undefined;
  const [what, setWhat] = useState(old?.what ?? start?.what ?? ""), [basis, setBasis] = useState(old?.basis ?? start?.basis ?? ""), [from, setFrom] = useState(old?.from ?? ""), [span, setSpan] = useState(String(old?.span ?? "")), [unit, setUnit] = useState<Unit>(old?.unit ?? "days"), [date, setDate] = useState(old?.due ?? start?.due ?? ""), [sure, setSure] = useState(false);
  const n = Number(span), counted = /^\d{4}-\d\d-\d\d$/.test(from) && Number.isInteger(n) && n > 0 && n <= 1000 ? count(from, n, unit) : "", due = mode === "count" ? counted : date;
  const change = <T,>(set: (v: T) => void) => (v: T) => { set(v); setSure(false); }; // ticking the box is about what is on the screen now
  return <Dialog title={old ? "Change this filing date" : "Add a filing date"} onClose={() => onClose()}><Form label={old ? "Save changes" : "Add filing date"} onCancel={() => onClose()} submit={async ({ matterId }) => {
    if (!due) throw new Error("Enter the day to count from and the period."); const at = `/matters/${matter ?? matterId}/deadlines`;
    await api(old ? `${at}/${old.id}` : at, old ? "PATCH" : "POST", { what, basis, due, count: mode === "count" ? { from, span: n, unit } : null, checked: sure }); onClose(old ? "Filing date changed" : "Filing date added");
  }}>
    {cases && <Select label="Case" name="matterId" required defaultValue=""><option value="" disabled>Choose a case</option>{cases.map((m) => <option key={m.id} value={m.id}>{m.title}{m.case_number && `, ${m.case_number}`}</option>)}</Select>}
    {!old && <Select label="Start from a common period" value={pick} onChange={(e) => { setPick(e.target.value); setSure(false); const u = USUAL[Number(e.target.value)]; if (e.target.value !== "" && u) { setWhat(u.what); setBasis(u.basis); setSpan(String(u.span)); setUnit(u.unit); setMode("count"); } }}><option value="">None, I will enter it</option>{USUAL.map((u, i) => <option key={u.what} value={i}>{u.what}: {u.span} {u.span === 1 ? "month" : u.unit}</option>)}</Select>}
    {chosen && <p className="note plain">Counted from the {chosen.from}. {chosen.more} This is the general rule only. Check that it applies here and has not changed.</p>}
    <Field label="What has to be filed" name="what" maxLength={200} value={what} onChange={(e) => change(setWhat)(e.target.value)} />
    <div className="seg" role="group" aria-label="How to enter the last day"><button type="button" aria-pressed={mode === "count"} onClick={() => change(setMode)("count")}>Count the days</button><button type="button" aria-pressed={mode === "date"} onClick={() => { if (counted) setDate(counted); change(setMode)("date"); }}>Enter the date</button></div>
    {mode === "count" ? <div className="three"><Field label="Counted from" name="from" type="date" value={from} onChange={(e) => change(setFrom)(e.target.value)} /><Field label="Period" name="span" type="number" min={1} max={1000} value={span} onChange={(e) => change(setSpan)(e.target.value)} /><Select label="Days or months" value={unit} onChange={(e) => change(setUnit)(e.target.value as Unit)}><option value="days">Days</option><option value="months">Months</option></Select></div>
      : <Field label="Last day" name="due" type="date" value={date} onChange={(e) => change(setDate)(e.target.value)} />}
    {due && <p className="note info" role="status"><span><b>Last day: {long(due)}.</b>{mode === "count" && " The day it is counted from is left out."}{local(due).getDay() === 0 && " This is a Sunday."} Court holidays and time spent on certified copies are not taken into account.</span></p>}
    <Field label="Rule or order it rests on" name="basis" optional maxLength={500} value={basis} onChange={(e) => change(setBasis)(e.target.value)} />
    {lawyer ? <Switch label="I have checked this date and the rule" checked={sure} onChange={setSure} hint="Until an advocate confirms it, it is shown as “To be confirmed” and reminders do not treat it as a filing date." /> : <p className="soft">An advocate on the case has to confirm this date.</p>}
  </Form></Dialog>;
}

/** Filing dates with what can be done to each. In a case, or for all the cases of a person. */
export function DeadlineList({ list, today, still = true, onChange }: { list: Deadline[]; today: string; still?: boolean; onChange: () => Promise<unknown> }) {
  const me = useMe(), { toast, confirm } = useTools(), [open, setOpen] = useState<{ what: "edit" | "done"; d: Deadline } | null>(null), mine = !me.supportUntil && still, lawyer = ["partner", "senior", "junior"].includes(me.role), said = async (t?: string) => { setOpen(null); if (t) { await onChange(); toast(t); } };
  const check = (d: Deadline) => confirm({ title: "Confirm this filing date?", safe: true, action: "Confirm date", body: <><b>{d.what}: {long(d.due)}.</b> {d.from && `Counted as ${d.span} ${d.span === 1 ? d.unit!.slice(0, -1) : d.unit} from ${long(d.from)}. `}{d.basis && `${d.basis}. `}Do this only if you have checked the rule, the first day and court holidays. Your name is shown, and it goes into the reminders.</>, run: async () => { try { await api(`/matters/${d.matter_id}/deadlines/${d.id}/confirm`, "POST", { due: d.due, what: d.what }); toast("Confirmed"); } finally { await onChange(); } } });
  return <><ul className="list agenda filings">{list.map((d) => <li key={d.id}><div><DateBox date={d.due} today={today} /><span><b>{d.what}</b>{d.title && <small><Link href={`/cases/${d.matter_id}/hearings`}>{d.title}</Link></small>}<small>{[long(d.due), d.basis].filter(Boolean).join(". ")}</small>
      <span className="tags">{d.done ? <Badge tone="good">Filed {long(d.done)}</Badge> : <>{d.late && <Badge tone="bad">Past</Badge>}{!d.late && d.due === today && <Badge tone="info">Today</Badge>}{d.confirmed_by ? <Badge tone="good">Confirmed by {d.confirmed_by}</Badge> : <Badge tone="warn">To be confirmed</Badge>}</>}</span></span></div>
      {mine && <span className="acts">{!d.done && !d.confirmed_by && lawyer && <button onClick={() => check(d)}><BadgeCheck size={16} />Confirm</button>}{!d.done && d.confirmed_by && <button onClick={() => setOpen({ what: "done", d })}><Check size={16} />Mark as filed</button>}
        <Menu label={`Actions for ${d.what}`} items={d.done ? [{ label: "Not filed after all", icon: Undo2, run: async () => { await api(`/matters/${d.matter_id}/deadlines/${d.id}/done`, "POST", { on: null }); await said("Open again"); } }] : [...(d.confirmed_by ? [] : [{ label: "Mark as filed", icon: Check, run: () => setOpen({ what: "done", d }) }]), { label: "Change", icon: Pencil, run: () => setOpen({ what: "edit", d }) },
          ...(lawyer ? [{ label: "Remove", icon: Trash2, danger: true, run: () => confirm({ title: "Remove this filing date?", body: `${d.what}, ${long(d.due)}, will be removed from the case and the reminders.`, action: "Remove date", run: async () => { await api(`/matters/${d.matter_id}/deadlines/${d.id}`, "DELETE"); await said("Filing date removed"); } }) }] : [])]} /></span>}</li>)}</ul>
    {open?.what === "edit" && <DeadlineDialog matter={open.d.matter_id} old={open.d} onClose={said} />}
    {open?.what === "done" && <Dialog title="Mark as filed" onClose={() => setOpen(null)}><Form label="Mark as filed" onCancel={() => setOpen(null)} submit={async ({ on }) => { await api(`/matters/${open.d.matter_id}/deadlines/${open.d.id}/done`, "POST", { on }); await said("Marked as filed"); }}><p className="soft">{open.d.what}, due {long(open.d.due)}</p><Field label="Day it was filed" name="on" type="date" max={today} defaultValue={today} /></Form></Dialog>}</>;
}
export const NoDeadlines = ({ children }: { children?: React.ReactNode }) => <Empty icon={CalendarClock} title="No filing dates">{children}</Empty>;
export const Filings = ({ children, action, note }: { children: React.ReactNode; action?: React.ReactNode; note?: React.ReactNode }) => <Panel title="Filing deadlines" note={note} action={action} flush>{children}</Panel>;
