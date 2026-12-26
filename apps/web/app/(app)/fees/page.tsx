"use client";
import { ChevronLeft, ChevronRight, Clock, Plus, ReceiptIndianRupee, Settings2 } from "lucide-react";
import { useState } from "react";
import { useApi } from "@/lib/api";
import { DetailsDialog, FeeNote, hours, money, NoteTable, Sums, Work, WorkDialog, WorkTable } from "@/lib/fees";
import { Empty, Head, Loading, Problem, Select, useMe, useNew, useTools } from "@/lib/ui";

const move = (m: string, n: number) => { const [y, k] = m.split("-").map(Number), i = y! * 12 + k! - 1 + n; return `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, "0")}`; };
const name = (m: string) => new Date(m + "-01T00:00").toLocaleDateString("en-GB", { month: "long", year: "numeric" });

export default function Fees() {
  const me = useMe(), { toast } = useTools(), [month, setMonth] = useState(""), { data: d, error, reload } = useApi<{ today: string; month: string; lead: boolean; work: Work[]; notes?: FeeNote[]; sums?: any }>(`/fees${month && `?month=${month}`}`), { data: cases } = useApi<any[]>("/matters"), [view, setView] = useState<"work" | "notes">("work"), [who, setWho] = useState(""), [open, setOpen] = useState<"work" | "details" | null>(null);
  useNew(() => setOpen("work"));
  const now = d?.today.slice(0, 7), at = month || d?.month || "", people = [...new Set(d?.work.map((w) => w.by))].sort(), list = d?.work.filter((w) => !who || !people.includes(who) || w.by === who) ?? [], live = cases?.filter((m) => m.status === "open" && !m.sample) ?? [];
  return <>
    <Head title="Time and fees" sub={d && (d.lead ? "All cases that you can open. The sample case is left out" : "What you entered yourself, in all your cases")}>{me.role === "partner" && <button onClick={() => setOpen("details")}><Settings2 size={16} />Details on fee notes</button>}<button className="primary" disabled={!live.length} onClick={() => setOpen("work")}><Plus size={17} />Add time or expense</button></Head>
    {error && <Problem>{error}</Problem>}
    {!d ? !error && <Loading /> : <>
      {d.sums && <dl className="figures"><div><dt>Issued in {name(d.month)}</dt><dd>{money(d.sums.billed)}</dd></div><div><dt>Received in {name(d.month)}</dt><dd>{money(d.sums.received)}</dd></div><div><dt>Still to be paid, in all</dt><dd>{money(d.sums.due)}</dd></div><div><dt>Time not on a fee note</dt><dd>{hours(d.sums.unbilled)}</dd></div></dl>}
      <div className="bar">{d.notes ? <div className="seg" role="group" aria-label="What to show"><button aria-pressed={view === "work"} onClick={() => setView("work")}>Time and expenses</button><button aria-pressed={view === "notes"} onClick={() => setView("notes")}>Drafts and unpaid <span>{d.notes.length}</span></button></div> : <span />}
        <div className="acts months"><button className="icon" aria-label="The month before" onClick={() => setMonth(move(at, -1))}><ChevronLeft size={18} /></button><b role="status">{name(at)}</b><button className="icon" aria-label="The month after" disabled={at >= now!} onClick={() => setMonth(move(at, 1))}><ChevronRight size={18} /></button>{view === "work" && people.length > 1 && <Select label="Person" value={people.includes(who) ? who : ""} onChange={(e) => setWho(e.target.value)}><option value="">Everyone</option>{people.map((p) => <option key={p}>{p}</option>)}</Select>}</div></div>
      {view === "notes" && d.notes ? d.notes.length ? <NoteTable list={d.notes} /> : <section className="panel"><Empty icon={ReceiptIndianRupee} title="No draft, and nothing unpaid">Write a fee note on the Fees page of a case.</Empty></section>
        : list.length ? <><WorkTable list={list} one={!d.lead} done={reload} /><Sums list={list} />{d.work.length >= 1000 && <p className="soft">Only the last 1,000 entries of the month are shown.</p>}</> : <section className="panel"><Empty icon={Clock} title={`Nothing entered for ${name(d.month)}`}>Enter the time you spend on a case and what you pay for it.</Empty></section>}</>}
    {open === "work" && <WorkDialog cases={live} onClose={async (ok) => { setOpen(null); if (ok) { await reload(); toast("Added"); } }} />}
    {open === "details" && <DetailsDialog onClose={(ok) => { setOpen(null); if (ok) toast("Details saved"); }} />}
  </>;
}
