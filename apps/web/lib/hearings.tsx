"use client";
import { Dictate } from "./dictate";
import { useState } from "react";
import { api, Dialog, Field, Form, Select } from "./ui";

export interface Hearing { id: string; matter_id: string; date: string; time: string | null; purpose: string; place: string; result: string; title?: string; case_number?: string; court?: string; side?: string; people?: string[] }
/** Dates come as 2026-12-31. Read as local, so they never shift by a day. */
export const local = (d: string) => new Date(d + "T00:00"), iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
export const plus = (d: string, n: number) => { const x = local(d); x.setDate(x.getDate() + n); return iso(x); };
export const long = (d: string) => local(d).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
export const short = (d: string) => local(d).toLocaleDateString("en-GB", { weekday: "short", day: "2-digit", month: "short", year: "numeric" });

/** A date as a small calendar leaf, for lists of what is coming. */
export const DateBox = ({ date, today }: { date: string; today?: string }) => { const d = local(date), f = (o: Intl.DateTimeFormatOptions) => d.toLocaleDateString("en-GB", o); return <span className={date === today ? "leaf today" : "leaf"} aria-hidden="true"><i>{f({ month: "short" })}</i><b>{d.getDate()}</b><i>{f({ weekday: "short" })}</i></span>; };

const PURPOSES = ["First appearance", "Written statement", "Framing of issues", "Interim application", "Evidence", "Cross-examination", "Arguments", "Orders", "Judgment", "Steps"];
const When = ({ v, min, p = "" }: { v?: Partial<Hearing>; min?: string; p?: string }) => <><Field label="Date" type="date" name={p + "date"} defaultValue={v?.date} min={min} /><Field label="Time" type="time" name={p + "time"} optional defaultValue={v?.time ?? ""} />
  <Field label="For" name={p + "purpose"} optional list="purposes" maxLength={200} defaultValue={v?.purpose} placeholder="Evidence" /><Field label="Court hall and item" name={p + "place"} optional maxLength={200} defaultValue={v?.place} placeholder="Hall 4, item 23" /><datalist id="purposes">{PURPOSES.map((x) => <option key={x} value={x} />)}</datalist></>;

/** A new date, or a correction. Without a case, it asks for one. */
export function HearingDialog({ matter, cases, old, date, onClose }: { matter?: string; cases?: any[]; old?: Hearing; date?: string; onClose: (said?: string) => void }) {
  return <Dialog title={old ? "Change this date" : "Add a hearing"} onClose={() => onClose()}><Form label={old ? "Save changes" : "Add hearing"} onCancel={() => onClose()} submit={async ({ matterId, ...v }) => { const at = `/matters/${matter ?? matterId}/hearings`; await api(old ? `${at}/${old.id}` : at, old ? "PATCH" : "POST", v); onClose(old ? "Date changed" : "Hearing added"); }}>
    {cases && <Select label="Case" name="matterId" required defaultValue=""><option value="" disabled>Choose a case</option>{cases.map((m) => <option key={m.id} value={m.id}>{m.title}{m.case_number && `, ${m.case_number}`}</option>)}</Select>}
    <div className="two"><When v={old ?? { date }} />{old?.result && <label className="field wide"><span>What happened</span><textarea name="result" rows={4} maxLength={4000} defaultValue={old.result} required /></label>}</div>
  </Form></Dialog>;
}
/** What happened, and the next date with it. */
export function ResultDialog({ h, onClose }: { h: Hearing; onClose: (said?: string) => void }) {
  const [next, setNext] = useState(true);
  return <Dialog title="What happened?" onClose={() => onClose()}><Form label="Save" onCancel={() => onClose()} submit={async (v) => {
    await api(`/matters/${h.matter_id}/hearings/${h.id}/result`, "POST", { result: v.result, ...(next && { next: { date: v.n_date, time: v.n_time, purpose: v.n_purpose, place: v.n_place } }) }); onClose(next ? "Saved, with the next date" : "Saved");
  }}>
    <p className="soft">{h.title && <>{h.title}. </>}{long(h.date)}{h.purpose && `, ${h.purpose}`}</p>
    <label className="field"><span>What happened, and what the court directed</span><textarea name="result" rows={4} maxLength={4000} required autoFocus /></label>
    <Dictate id={h.matter_id} />
    <label className="switch"><input type="checkbox" role="switch" checked={next} onChange={(e) => setNext(e.target.checked)} /><span>Next date given<small>If not, the case is listed as having no date until you add one.</small></span></label>
    {next && <div className="two"><When p="n_" min={plus(h.date, 1)} /></div>}
  </Form></Dialog>;
}
