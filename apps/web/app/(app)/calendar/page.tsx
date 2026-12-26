"use client";
import { CalendarClock, CalendarDays, ChevronLeft, ChevronRight, Plus, Printer } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { plural, useApi } from "@/lib/api";
import { Deadline, DeadlineDialog, DeadlineList, Filings } from "@/lib/deadlines";
import { Hearing, HearingDialog, iso, local, long, plus, ResultDialog, short } from "@/lib/hearings";
import { Badge, Empty, Head, Loading, Panel, Problem, useMe, useNew, useTools } from "@/lib/ui";

export default function Page() { return <Suspense><FromDay /></Suspense>; }
function FromDay() { const d = useSearchParams().get("day") ?? ""; return <Calendar day={/^\d{4}-\d\d-\d\d$/.test(d) && !isNaN(+local(d)) ? d : iso(new Date())} />; }
function Calendar({ day }: { day: string }) {
  const me = useMe(), router = useRouter(), { toast } = useTools(), go = (d: string) => router.replace(`/calendar?day=${d}`, { scroll: false });
  const first = day.slice(0, 8) + "01", from = plus(first, -((local(first).getDay() + 6) % 7)), days = Array.from({ length: 42 }, (_, i) => plus(from, i)), weeks = days.slice(35)[0]!.slice(0, 7) === day.slice(0, 7) ? 6 : days[28]!.slice(0, 7) === day.slice(0, 7) ? 5 : 4;
  const { data, error, reload } = useApi<Hearing[]>(`/hearings?from=${from}&to=${days[41]}`), { data: todo, reload: again } = useApi("/hearings/todo"), { data: filings, reload: refile } = useApi<Deadline[]>("/deadlines"), { data: cases } = useApi<any[]>("/matters"), [open, setOpen] = useState<"add" | "file" | Hearing | null>(null);
  const today = todo?.today ?? iso(new Date()), list = data?.filter((h) => h.date === day) ?? [], month = (n: number) => { const d = local(first); d.setMonth(d.getMonth() + n); go(iso(d)); };
  const done = async (said?: string) => { setOpen(null); if (said) { await Promise.all([reload(), again(), refile()]); toast(said); } }, active = cases?.filter((m) => m.status === "open") ?? [];
  useNew(() => setOpen("add"));
  return <>
    <Head title="Calendar" sub={me.role === "partner" ? "Every case you can open. Check the court’s own cause list too." : "The cases you are on. Check the court’s own cause list too."}><button onClick={() => print()}><Printer size={16} />Print the day</button><button disabled={!active.length} onClick={() => setOpen("file")}><CalendarClock size={16} />Add a filing date</button><button className="primary" disabled={!active.length} onClick={() => setOpen("add")}><Plus size={17} />Add a hearing</button></Head>
    {error && <Problem>{error}</Problem>}
    <div className="cal">
      <section className="panel month" aria-label="Month"><header><h2>{local(first).toLocaleDateString("en-GB", { month: "long", year: "numeric" })}</h2><div className="acts"><button className="icon" aria-label="Month before" onClick={() => month(-1)}><ChevronLeft size={18} /></button><button onClick={() => go(today)}>Today</button><button className="icon" aria-label="Month after" onClick={() => month(1)}><ChevronRight size={18} /></button></div></header>
        <div className="days">{["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => <b key={d} aria-hidden="true">{d}</b>)}
          {days.slice(0, weeks * 7).map((d) => { const n = data?.filter((h) => h.date === d).length ?? 0, f = filings?.filter((x) => x.due === d).length ?? 0; return <button key={d} aria-pressed={d === day} aria-current={d === today ? "date" : undefined} className={d.slice(0, 7) === day.slice(0, 7) ? "" : "off"} aria-label={`${long(d)}, ${n ? plural(n, "hearing") : "no hearings"}${f ? `, ${plural(f, "filing date")}` : ""}`} onClick={() => go(d)}><span>{Number(d.slice(8))}</span><span className="marks">{!!n && <i>{n}</i>}{!!f && <i className="file">{f}</i>}</span></button>; })}</div></section>
      <Panel title={long(day)} note={data && (list.length ? plural(list.length, "hearing") : undefined)} flush>{!data ? !error && <Loading rows={3} /> : list.length ? <div className="grid"><table className="listed"><thead><tr><th>Time</th><th>Case</th><th>Court</th><th>For</th><th>Result</th></tr></thead><tbody>{list.map((h) => <tr key={h.id}>
        <td data-l="Time" className="when">{h.time ?? <span className="soft">Not set</span>}</td><td className="main"><Link href={`/cases/${h.matter_id}/hearings`}>{h.title}</Link><small>{h.case_number || "No case number"}</small></td><td data-l="Court">{h.court || <span className="soft">Not entered</span>}{h.place && <small>{h.place}</small>}</td><td data-l="For">{h.purpose || <span className="soft">Not entered</span>}</td>
        <td data-l="Result">{h.result ? <Badge tone="good">Entered</Badge> : h.date <= today ? <button onClick={() => setOpen(h)}>Enter result</button> : <span className="soft">Coming</span>}</td></tr>)}</tbody></table></div> : <Empty icon={CalendarDays} title="No hearings on this day" />}{filings?.filter((x) => x.due === day).map((x) => <p key={x.id} className="strip">Last day for: <Link href={`/cases/${x.matter_id}/hearings`}>{x.what}, {x.title}</Link>{!x.confirmed_by && " (to be confirmed)"}</p>)}</Panel>
    </div>
    {!!filings?.length && <Filings note="Everything still to be filed in your open cases"><DeadlineList list={filings} today={today} onChange={() => Promise.all([refile(), again()])} /></Filings>}
    {todo && !!todo.past.length && <Panel title="Past dates with no result" note="Enter what happened and the next date" flush><ul className="list">{todo.past.map((h: Hearing) => <li key={h.id}><span><b>{h.title}</b><small>{short(h.date)}{h.purpose && `, ${h.purpose}`}</small></span><button onClick={() => setOpen(h)}>Enter result</button></li>)}</ul></Panel>}
    {todo && !!todo.undated.length && <Panel title="Open cases with no date ahead" note={plural(todo.undated.length, "case")} flush><ul className="list">{todo.undated.slice(0, 20).map((m: any) => <li key={m.id}><Link href={`/cases/${m.id}/hearings`}><span><b>{m.title}</b><small>{[m.case_number, m.court].filter(Boolean).join(", ") || "No case number"}</small></span><ChevronRight size={16} /></Link></li>)}</ul></Panel>}
    {open === "add" && <HearingDialog cases={active} date={day} onClose={done} />}{open === "file" && <DeadlineDialog cases={active} onClose={done} />}{open && open !== "add" && open !== "file" && <ResultDialog h={open} onClose={done} />}
  </>;
}
