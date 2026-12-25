"use client";
import { Check, ListPlus, Lock, Pencil, RotateCcw, Sparkles, Trash2 } from "lucide-react";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { day, useApi, working } from "@/lib/api";
import { noCase, useCase } from "@/lib/case";
import { ContactDialog, TALK } from "@/lib/desk";
import { long, short } from "@/lib/hearings";
import { TaskDialog } from "@/lib/tasks";
import { api, Badge, Head, Loading, Menu, Panel, Problem, useAction, useMe, useTools } from "@/lib/ui";

const PARTS = [["said", "What the client said"], ["advice", "Advice given"], ["office", "For the office to do"], ["client", "For the client to do"], ["open", "Open questions"]] as const;
export default function Talk() {
  const { id, contact } = useParams<{ id: string; contact: string }>(), base = `/matters/${id}/contacts/${contact}`, me = useMe(), router = useRouter(), { toast, confirm } = useTools(), a = useAction(), { data: m, error: gone } = useCase(id), { data: d, error, reload } = useApi(base), [edit, setEdit] = useState(false), [task, setTask] = useState<string | null>(null), busy = working({ status: d?.job } as any);
  useEffect(() => { if (!busy) return; const t = setInterval(reload, 2000); return () => clearInterval(t); }, [busy, reload]);
  if ((error && !d) || gone) return <Problem>{error === "Not found." ? "This record does not exist, or it is not open to you." : noCase(error || gone)}</Problem>;
  if (!d || !m) return <Loading />;
  const lawyer = !me.supportUntil && ["partner", "senior", "junior"].includes(me.role), lines: any[] = d.summary?.filter((l: any) => l.k !== "none") ?? [], none = d.summary?.find((l: any) => l.k === "none"), ask = lawyer && d.may && d.ai && d.allowed && !busy;
  const write = () => confirm({ title: d.summary ? "Write the summary again?" : "Summarise these notes with AI?", safe: true, action: "Send to AI", body: <>These notes and the case’s title, court and side go to an outside AI service. No papers go with them. Your own notes stay as they are.{d.summary && " The new summary takes the place of this one."}</>, run: async () => { await api(`${base}/summary`, "POST"); await reload(); } });
  return <>
    <Head title={d.subject} crumbs={[["/cases", "Cases"], [`/cases/${id}`, m.title], [`/cases/${id}/contact`, "Calls and meetings"]]} tags={d.lawyers_only && <Badge><Lock size={12} />Lawyers only</Badge>} sub={`${TALK[d.kind as "call"]} on ${long(d.date)}`}>
      {ask && !d.summary && d.text.length >= 40 && <button className="primary" onClick={write}><Sparkles size={16} />Summarise with AI</button>}
      {d.may && !me.supportUntil && <button onClick={() => setEdit(true)}><Pencil size={16} />Change</button>}
      {d.may && !me.supportUntil && <Menu label="Actions for this record" items={[...(ask && d.summary ? [{ label: "Write the summary again", icon: RotateCcw, run: write }] : []), { label: "Delete", icon: Trash2, danger: true, run: () => confirm({ title: "Delete this record?", body: "The notes and their summary will be deleted for good.", action: "Delete record", run: async () => { await api(base, "DELETE"); toast("Record deleted"); router.push(`/cases/${id}/contact`); } }) }]} />}</Head>
    {a.note}{busy && <p className="note info" role="status">AI is reading these notes. It takes about a minute. You can leave this page.</p>}{d.job === "failed" && !d.summary && <p className="note bad">{d.message}</p>}
    <div className="cols"><div>
      {none && !lines.length && <p className="note plain">AI found nothing to put in order. {none.text}</p>}
      {!!lines.length && <Panel title="AI summary" note={d.checked_by ? `Checked by ${d.checked_by} on ${day(d.checked_at)}` : "Compare it with the notes before you rely on it"} action={d.checked_by ? <Badge tone="good">Checked</Badge> : <Badge tone="warn">To check</Badge>}>
        <div className="noted">{PARTS.map(([k, title]) => { const at = lines.filter((l) => l.k === k); return !!at.length && <section key={k}><h3>{title}</h3><ul>{at.map((l, i) => <li key={i}><div><p>{l.text}</p>{l.found ? <small>In the notes: “{l.quote}”</small> : <small className="bad">These words were not found in the notes. Check this line.</small>}{!!l.strange.length && <small className="bad">The notes do not have this date: {l.strange.map(short).join(", ")}.</small>}</div>{lawyer && (k === "office" || k === "client") && <button className="slim" onClick={() => setTask(k === "client" ? `Remind the client: ${l.text}` : l.text)}><ListPlus size={15} />Make a task</button>}</li>)}</ul></section>; })}</div>
        {lawyer && d.may && !d.checked_by && <div className="foot"><button className="primary" disabled={a.busy} onClick={() => a.run(async () => { await api(`${base}/check`, "POST", { rev: d.rev }); await reload(); toast("Marked as checked"); })}><Check size={16} />I have checked this</button></div>}</Panel>}
      <Panel title="Notes">{d.text ? <p className="text letter">{d.text}</p> : <p className="soft">No notes were written.</p>}</Panel></div>
      <aside><Panel title="Details"><dl className="facts">{([["Client", d.client], [d.client ? "Who else was there" : "With", d.who], ["Kind", TALK[d.kind as "call"]], ["Date", long(d.date)], ["Written by", `${d.by}, ${day(d.created_at)}`], ["Can be read by", d.lawyers_only ? "Lawyers on this case" : "Everyone on this case"]] as [string, string | null][]).filter(([, v]) => v).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
        {lawyer && d.may && !d.summary && !busy && (!d.ai ? <p className="about soft">AI is not set up on this server, so it cannot write a summary.</p> : !d.allowed && <p className="about soft">AI is turned off for this case, so it cannot write a summary.</p>)}</Panel></aside></div>
    {edit && <ContactDialog id={id} clients={d.clients} old={d} onClose={async (ok) => { setEdit(false); if (ok) { await reload(); toast("Record saved"); } }} />}
    {task !== null && <TaskDialog matter={id} people={m.people} start={{ title: task.slice(0, 200), body: task.length > 200 ? task : "", due: "" }} onClose={(t) => { setTask(null); if (t) toast("Task given"); }} />}
  </>;
}
