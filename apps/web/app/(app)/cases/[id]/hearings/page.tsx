"use client";
import { CalendarDays, Mail, Pencil, Plus, Sparkles, Trash2 } from "lucide-react";
import { useParams, useRouter } from "next/navigation";
import { useState } from "react";
import { useApi } from "@/lib/api";
import { CaseHead, noCase, useCase } from "@/lib/case";
import { Deadline, DeadlineDialog, DeadlineList, Filings, NoDeadlines } from "@/lib/deadlines";
import { Hearing, HearingDialog, long, ResultDialog, short } from "@/lib/hearings";
import { Orders } from "@/lib/orders";
import { api, Badge, Empty, Loading, Menu, Missing, Problem, useMe, useTools } from "@/lib/ui";

export default function Hearings() {
  const { id } = useParams<{ id: string }>(), me = useMe(), router = useRouter(), { toast, confirm } = useTools(), { data: m, reload: header } = useCase(id), { data, error, reload: again } = useApi<{ today: string; hearings: Hearing[] }>(`/matters/${id}/hearings`), [open, setOpen] = useState<{ what: "add" | "edit" | "result"; h?: Hearing } | null>(null), [order, setOrder] = useState(false), [file, setFile] = useState(false), { data: filings, error: noFilings, reload: refile } = useApi<Deadline[]>(`/matters/${id}/deadlines`);
  const reload = () => Promise.all([again(), header(), refile()]); // the heading of the case shows the next date and counts the tasks
  if (error) return <Missing>{noCase(error)}</Missing>;
  if (!m || !data) return <><CaseHead id={id} tab="Hearings" /><Loading /></>;
  const mine = !me.supportUntil, lawyer = ["partner", "senior", "junior"].includes(me.role), done = async (said?: string) => { setOpen(null); if (said) { await reload(); toast(said); } }, coming = data.hearings.filter((h) => h.date >= data.today && !h.result), next = coming.at(-1);
  return <>
    <CaseHead id={id} tab="Hearings">{mine && lawyer && m.status === "open" && <button className="ai" onClick={() => setOrder(true)}><Sparkles size={16} />Read an order</button>}{mine && m.status === "open" && <button className="primary" onClick={() => setOpen({ what: "add" })}><Plus size={17} />Add a hearing</button>}</CaseHead>
    <Orders id={id} people={m.people} today={data.today} hearings={data.hearings} open={order} onOpen={setOrder} reload={reload} />
    <Filings note="An advocate confirms each date. Then it goes into the reminders" action={mine && m.status === "open" && <button onClick={() => setFile(true)}><Plus size={16} />Add a filing date</button>}>{noFilings ? <Problem>{noFilings}</Problem> : !filings ? <Loading rows={2} /> : filings.length ? <DeadlineList list={filings} today={data.today} still={m.status === "open"} onChange={reload} /> : <NoDeadlines>{mine && m.status === "open" ? "Add the last day for a written statement, an appeal or anything else to be filed." : "None were entered for this case."}</NoDeadlines>}</Filings>
    <section className="panel flush"><header><div><h2>Hearings</h2><p className="soft">Newest first</p></div></header>{data.hearings.length ? <div className="grid"><table className="listed"><thead><tr><th>Date</th><th>For</th><th>What happened</th><th><span className="hide">Actions</span></th></tr></thead><tbody>{data.hearings.map((h) => <tr key={h.id}>
      <td className="main">{short(h.date)}{h.id === next?.id && <> <Badge tone="info">Next</Badge></>}<small>{[h.time, h.place].filter(Boolean).join(", ")}</small></td><td data-l="For">{h.purpose || <span className="soft">Not entered</span>}</td>
      <td data-l="What happened" className="result">{h.result || (h.date > data.today ? <span className="soft">Coming</span> : mine ? <button onClick={() => setOpen({ what: "result", h })}>Enter result</button> : <span className="soft">Not entered</span>)}</td>
      <td className="end">{mine && <Menu label={`Actions for ${short(h.date)}`} items={[{ label: "Change", icon: Pencil, run: () => setOpen({ what: "edit", h }) }, ...(lawyer && h.result ? [{ label: "Tell the client", icon: Mail, run: () => router.push(`/cases/${id}/updates?hearing=${h.id}`) }] : []), ...(lawyer ? [{ label: "Remove", icon: Trash2, danger: true, run: () => confirm({ title: "Remove this date?", body: `${long(h.date)} and anything entered for it will be removed. If the date was moved, change it instead.`, action: "Remove date", run: async () => { await api(`/matters/${id}/hearings/${h.id}`, "DELETE"); await reload(); toast("Date removed"); } }) }] : [])]} />}</td></tr>)}</tbody></table></div>
      : <Empty icon={CalendarDays} title="No dates yet">{mine && m.status === "open" ? "Add the next date to get it on the calendar." : "No dates were entered for this case."}</Empty>}</section>
    {(open?.what === "add" || open?.what === "edit") && <HearingDialog matter={id} old={open.h} onClose={done} />}{open?.what === "result" && <ResultDialog h={open.h!} onClose={done} />}{file && <DeadlineDialog matter={id} onClose={async (t) => { setFile(false); if (t) { await reload(); toast(t); } }} />}
  </>;
}
