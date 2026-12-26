"use client";
import { CalendarClock, ListPlus } from "lucide-react";
import { useEffect, useState } from "react";
import { plural, useApi, working } from "./api";
import { DeadlineDialog } from "./deadlines";
import { Hearing, local, long } from "./hearings";
import { Source, Sources } from "./sources";
import { TaskDialog } from "./tasks";
import { api, Badge, Dialog, Field, Form, Panel, Problem, Select, useAction, useMe, useTools } from "./ui";

interface Line { k: "order" | "next" | "direction" | "none"; date: string; time: string; purpose: string; place: string; who: string; text: string; seen: boolean; sources: Source[] }
interface Reading { id: string; doc: string; title: string; unread: number; lines: Line[] }
interface Paper { id: string; title: string; no_ai: boolean; status: string | null; failed: string | null; ready: number }
const Unseen = () => <Badge tone="bad"><span title="The quoted words do not give this date.">Date not matched</span></Badge>;
const says = (l: Line) => (l.who ? `${l.who}: ${l.text}` : l.text);

/** What AI found in this case's orders and nobody has dealt with yet, and a way to read another. */
export function Orders({ id, people, today, hearings, open, onOpen, reload }: { id: string; people: any[]; today: string; hearings: Hearing[]; open: boolean; onOpen: (v: boolean) => void; reload: () => Promise<unknown> }) {
  const me = useMe(), { toast } = useTools(), a = useAction(), { data, reload: again } = useApi<{ ai: boolean; allowed: boolean; papers: Paper[]; readings: Reading[] }>(`/matters/${id}/orders`), [check, setCheck] = useState<Reading | null>(null), [task, setTask] = useState<{ title: string; body: string; due: string } | null>(null), [filing, setFiling] = useState<{ what: string; basis: string; due?: string } | null>(null);
  const busy = data?.papers.filter((p) => working(p as any)) ?? [], lawyer = !me.supportUntil && ["partner", "senior", "junior"].includes(me.role), n = busy.length;
  useEffect(() => { if (!n) return; const t = setInterval(again, 2000); return () => clearInterval(t); }, [n, again]);
  if (!data) return null;
  const can = data.papers.filter((p) => !p.no_ai && p.ready);
  return <>
    {a.note}
    {busy.map((p) => <p key={p.id} className="note info" role="status">Reading {p.title} with AI. You can leave this page.</p>)}
    {data.papers.map((p) => p.failed && !data.readings.some((r) => r.doc === p.id) && <Problem key={p.id}>{p.title}: {p.failed}</Problem>)}
    {data.readings.map((r) => { const none = r.lines.every((l) => l.k === "none"), one = (k: Line["k"]) => r.lines.filter((l) => l.k === k);
      return <Panel key={r.id} title={`Read from ${r.title}`} note="Suggested by AI. Nothing is on the calendar until you confirm it.">
        {r.unread > 0 && <p className="note warnish">{plural(r.unread, "page")} of this paper {r.unread === 1 ? "is" : "are"} not read and {r.unread === 1 ? "was" : "were"} left out.</p>}
        <dl className="reading">
          {one("none").map((l, i) => <div key={i}><dt>Not an order</dt><dd>{l.text}</dd></div>)}
          {one("order").map((l, i) => <div key={i}><dt>What happened</dt><dd>{l.date && <p><b>{long(l.date)}</b> {!l.seen && <Unseen />}</p>}<p>{l.text}</p><Sources id={id} list={l.sources} /></dd></div>)}
          {!none && <div><dt>Next date</dt><dd>{one("next").length > 1 && <p className="note warnish">The order gives more than one date. Check which one applies.</p>}{one("next").map((l, i) => <div key={i}><p><b>{long(l.date)}</b>{l.time && `, ${l.time}`}{l.purpose && `, ${l.purpose}`}{l.place && `, ${l.place}`} {!l.seen && <Unseen />}</p><Sources id={id} list={l.sources} /></div>)}{!one("next").length && <p className="soft">None found. Check the order yourself.</p>}</dd></div>}
          {!!one("direction").length && <div><dt>Directions</dt><dd>{one("direction").map((l, i) => <div key={i} className="dir"><p>{says(l)}{l.date && <> By {long(l.date)}. {!l.seen && <Unseen />}</>}</p>{lawyer && <button className="quiet" onClick={() => setTask({ title: says(l).slice(0, 200), body: `From ${r.title}.`, due: l.seen ? l.date : "" })}><ListPlus size={14} />Make a task</button>}{lawyer && <button className="quiet" onClick={() => setFiling({ what: l.text.slice(0, 200), basis: `Direction in ${r.title}`.slice(0, 500), due: l.seen && l.date ? l.date : undefined })}><CalendarClock size={14} />Add to filing deadlines</button>}<Sources id={id} list={l.sources} /></div>)}</dd></div>}
        </dl>
        {!me.supportUntil && <div className="foot"><button disabled={a.busy} onClick={() => a.run(async () => { await api(`/matters/${id}/orders/${r.id}/dismiss`, "POST"); await again(); toast("Dismissed"); })}>Dismiss</button>{!none && <button className="primary" onClick={() => setCheck(r)}>Check and confirm</button>}</div>}
      </Panel>; })}
    {open && <Dialog title="Read an order with AI" onClose={() => onOpen(false)}>{!data.ai || !data.allowed || !can.length ? <><p>{!data.ai ? "AI is not set up on this server." : !data.allowed ? "AI is turned off for this case. A partner or senior advocate can turn it on in the case’s settings." : "No paper on this case can be read yet. Add the order, and read its pages if it is a scan."}</p><div className="foot"><button onClick={() => onOpen(false)}>Close</button></div></>
      : <Form label="Read" onCancel={() => onOpen(false)} submit={async ({ doc }) => { await api(`/matters/${id}/documents/${doc}/order`, "POST"); onOpen(false); await again(); }}><Select label="Order" name="doc" required defaultValue=""><option value="" disabled>Choose a paper</option>{can.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}</Select><p className="soft">AI looks for the next date and what the court directed. Only this paper is sent. You check the result before it goes on the calendar.</p></Form>}</Dialog>}
    {filing && <DeadlineDialog matter={id} start={filing} onClose={async (t) => { setFiling(null); if (t) { await reload(); toast(t); } }} />}
    {task && <TaskDialog matter={id} people={people} start={task} onClose={(t) => { setTask(null); if (t) toast("Task given"); }} />}
    {check && <Confirm id={id} r={check} today={today} hearings={hearings} onClose={async (ok) => { setCheck(null); if (ok) { await Promise.all([again(), reload()]); toast("Saved"); } }} />}
  </>;
}

function Confirm({ id, r, today, hearings, onClose }: { id: string; r: Reading; today: string; hearings: Hearing[]; onClose: (ok?: boolean) => void }) {
  const o = r.lines.find((l) => l.k === "order"), all = r.lines.filter((l) => l.k === "next"), n = all.length === 1 ? all[0] : undefined, date = n?.seen ? n.date : "", was = o?.seen && o.date <= today ? o.date : "";
  const entered = hearings.some((h) => h.date === was && h.result), listed = hearings.some((h) => h.date === date), ahead = hearings.filter((h) => h.date >= today && !h.result && h.date !== date);
  const [held, setHeld] = useState(!!o && !entered), [next, setNext] = useState(!!all.length && !listed && (!date || date > today));
  const text = [o?.text, ...r.lines.filter((l) => l.k === "direction").map((l) => `- ${says(l)}`)].filter(Boolean).join("\n");
  return <Dialog title="Check and confirm" onClose={() => onClose()}><Form label="Confirm" onCancel={() => onClose()} submit={async (v) => { if (!held && !next) throw new Error("Choose what to put on the calendar, or close this and dismiss the reading."); await api(`/matters/${id}/orders/${r.id}/confirm`, "POST", { ...(held && { held: { date: v.h_date, result: v.result } }), ...(next && { next: { date: v.date, time: v.time, purpose: v.purpose, place: v.place } }) }); onClose(true); }}>
    <p className="soft">Compare this with the order before you confirm.</p>
    <label className="switch"><input type="checkbox" role="switch" checked={next} onChange={(e) => setNext(e.target.checked)} /><span>Add the next date<small>{listed ? `${long(date)} is already on the calendar.` : date && date <= today ? `${long(date)} has passed.` : "It goes on the calendar and into the reminders."}</small></span></label>
    {next && <>{!date && <p className="note warnish">{all.length > 1 ? "The order gives more than one date." : "The date could not be matched with the words of the order."} Open the order and enter the date yourself.</p>}
      {date && local(date).getDay() === 0 && <p className="note warnish">The next date falls on a Sunday. Check the order.</p>}{!!ahead.length && <p className="note warnish">The calendar also has {ahead.map((h) => long(h.date)).join(" and ")} for this case. If that date was moved, remove or change it.</p>}
      <div className="two"><Field label="Next date" name="date" type="date" defaultValue={date} /><Field label="Time" name="time" type="time" optional defaultValue={n?.time ?? ""} /><Field label="For" name="purpose" optional maxLength={200} defaultValue={n?.purpose} /><Field label="Court hall and item" name="place" optional maxLength={200} defaultValue={n?.place} /></div></>}
    <label className="switch"><input type="checkbox" role="switch" checked={held} onChange={(e) => setHeld(e.target.checked)} /><span>Enter what happened<small>{entered ? `A result is already entered for ${long(was)}.` : "It is saved with the date of the order."}</small></span></label>
    {held && <>{!was && <p className="note warnish">The date of the order could not be matched with its words. Enter it yourself.</p>}<Field label="Date of the order" name="h_date" type="date" max={today} defaultValue={was} /><label className="field"><span>What happened, and what the court directed</span><textarea name="result" rows={5} maxLength={4000} required defaultValue={text} /></label></>}
  </Form></Dialog>;
}
