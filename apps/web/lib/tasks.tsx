"use client";
import Link from "next/link";
import { Dictate } from "./dictate";
import { useState } from "react";
import { ROLE, Role, Tone } from "./api";
import { short } from "./hearings";
import { api, Badge, Dialog, Field, Form, Select, useMe } from "./ui";

export interface Task { id: string; matter_id: string; matter: string; title: string; due: string | null; status: "open" | "submitted" | "returned" | "approved"; mine: boolean; given: boolean; review: boolean; late: boolean; away: boolean; for: string; by: string }
const STATE: Record<Task["status"], [Tone, string]> = { open: ["plain", "To do"], submitted: ["info", "Handed in"], returned: ["warn", "Returned"], approved: ["good", "Approved"] };
export const State = ({ t }: { t: Task }) => <span className="tags"><Badge tone={STATE[t.status][0]}>{STATE[t.status][1]}</Badge>{t.late && <Badge tone="bad">Late</Badge>}{t.away && t.status !== "approved" && <Badge tone="bad">Not on the case</Badge>}</span>;

/** Tasks in a narrow place: what, whose, and by when. */
export const TaskList = ({ list, inCase }: { list: Task[]; inCase?: boolean }) => <ul className="list">{list.map((t) => <li key={t.id}><Link href={`/cases/${t.matter_id}/tasks/${t.id}`}><span><b>{t.title}</b><small>{[!inCase && t.matter, `${inCase ? "For" : "for"} ${t.mine ? "you" : t.for}`, t.due ? `due ${short(t.due)}` : "no due date"].filter(Boolean).join(", ")}</small></span><State t={t} /></Link></li>)}</ul>;

export const TaskTable = ({ list, inCase }: { list: Task[]; inCase?: boolean }) => <div className="grid"><table className="listed brief"><thead><tr><th>Task</th><th>For</th><th>Given by</th><th>Due</th><th>Status</th></tr></thead><tbody>{list.map((t) => <tr key={t.id}>
  <td className="main"><Link href={`/cases/${t.matter_id}/tasks/${t.id}`}>{t.title}</Link>{!inCase && <small>{t.matter}</small>}</td><td data-l="For">{t.mine ? "You" : t.for}</td><td data-l="Given by">{t.given ? "You" : t.by}</td><td data-l="Due" className="when">{t.due ? short(t.due) : <span className="soft">No date</span>}</td><td data-l="Status"><State t={t} /></td></tr>)}</tbody></table></div>;

/** A new task or a change. Without a case, it asks for one first, since only people on a case can be given its work. */
export function TaskDialog({ matter, people, cases, old, start, onClose }: { start?: { title: string; body: string; due: string }; matter?: string; people?: any[]; cases?: any[]; old?: any; onClose: (id?: string) => void }) {
  const me = useMe(), [at, setAt] = useState(matter ?? ""), [on, setOn] = useState<any[]>(people ?? []), list = on.filter((p) => p.active);
  return <Dialog title={old ? "Change this task" : "New task"} onClose={() => onClose()}><Form label={old ? "Save changes" : "Give task"} onCancel={() => onClose()} submit={async ({ matterId: _, ...v }) => { const base = `/matters/${at}/tasks`; onClose(old ? (await api(`${base}/${old.id}`, "PATCH", v), old.id) : (await api(base, "POST", v)).id); }}>
    {cases && <Select label="Case" name="matterId" required defaultValue="" onChange={async (e) => { const m = e.target.value; setAt(m); setOn([]); setOn((await api(`/matters/${m}`)).people); }}><option value="" disabled>Choose a case</option>{cases.map((m) => <option key={m.id} value={m.id}>{m.title}{m.case_number && `, ${m.case_number}`}</option>)}</Select>}
    <Field label="Task" name="title" maxLength={200} defaultValue={old?.title ?? start?.title} placeholder="Compare the dates in the receipts and the plaint" autoFocus={!cases} />
    <label className="field"><span>What to do<em> (optional)</em></span><textarea name="body" rows={4} maxLength={4000} defaultValue={old?.body ?? start?.body} /></label>
    {at && <Dictate key={at} id={at} />}
    <div className="two"><Select key={at + list.length} label="Give to" name="assignee" required disabled={!at} defaultValue={old?.assignee ?? ""}><option value="" disabled>{at ? "Choose a person" : "Choose a case first"}</option>{list.map((p) => <option key={p.id} value={p.id}>{p.name}{p.id === me.id ? ", you" : `, ${ROLE[p.role as Role].toLowerCase()}`}</option>)}</Select><Field label="Due" name="due" type="date" optional defaultValue={old?.due ?? start?.due ?? ""} /></div>
    {!!at && <p className="soft">Only people on the case can be given its work. The task is seen by them, by whoever gave it, and by partners and seniors who can open the case.</p>}
  </Form></Dialog>;
}
