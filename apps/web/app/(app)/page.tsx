"use client";
import { AlertTriangle, ArrowRight, Briefcase, CalendarClock, CalendarDays, Check, ChevronRight, ClipboardList, FileSearch, ListChecks, Plus, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { day, plural, useApi } from "@/lib/api";
import { DateBox, Hearing, iso, long } from "@/lib/hearings";
import { Task, TaskList } from "@/lib/tasks";
import { Badge, Empty, Head, Loading, Panel, Problem, useMe } from "@/lib/ui";

export default function Dashboard() {
  const me = useMe(), { data, error } = useApi<any[]>("/matters"), { data: diary, error: noDiary } = useApi(me.supportUntil ? null : "/hearings/todo"), { data: tasks, error: noTasks } = useApi<Task[]>(me.supportUntil ? null : "/tasks"), lawyer = ["partner", "senior", "junior"].includes(me.role);
  if (error && !data) return <Problem>{error}</Problem>;
  const work = tasks?.filter((t) => (t.mine && (t.status === "open" || t.status === "returned")) || (t.review && t.status === "submitted")) ?? [], late = work.filter((t) => t.late).length;
  const open = data?.filter((m) => m.status === "open") ?? [], sum = (k: string) => open.reduce((n, m) => n + m[k], 0), todo = open.filter((m) => m.failed || m.unread || m.unchecked), next: Hearing[] = diary?.next ?? [], now = next.filter((h) => h.date === diary.today).length, past = diary?.past.length ?? 0, papers = sum("unread") + sum("unchecked");
  const tiles = [["Hearings this week", next.length, now ? `${now} today` : "None today", CalendarDays, "/calendar", now ? "info" : ""], ["Tasks for you", work.length, late ? `${late} late` : "None late", ListChecks, "/tasks", late ? "bad" : ""],
    ["Results to enter", past, past ? "Past dates with no result" : "Every past date is recorded", CalendarClock, "/calendar", past ? "warn" : ""], ["Pages to read or check", papers, papers ? `In ${plural(todo.length, "case")}` : "Nothing waiting", FileSearch, "/cases", papers ? "warn" : ""]] as const;
  return <>
    <Head title="Dashboard" sub={<>{long(diary?.today ?? iso(new Date()))}{data && `. ${plural(open.length, "open case")}`}</>}>{lawyer && !me.supportUntil && <Link className="button primary" href="/cases?new=1"><Plus size={17} />New case</Link>}</Head>
    {!data || (!me.supportUntil && ((!diary && !noDiary) || (!tasks && !noTasks))) ? <Loading rows={7} /> : <>
      {(noDiary || noTasks) && <Problem>Part of this page could not be loaded. {noDiary || noTasks}</Problem>}
      {me.role === "partner" && !me.supportUntil && <Start cases={data} />}
      <ul className="tiles">{tiles.map(([name, n, say, Icon, href, tone]) => <li key={name}><Link href={href}><span>{name}<Icon size={18} aria-hidden="true" /></span><b>{n}</b><small className={tone}>{say}</small></Link></li>)}</ul>
      <div className="cols home"><div>
        <Panel title="Next hearings" note="Today and the next 7 days" action={<Link className="more" href="/calendar">Calendar<ChevronRight size={16} /></Link>} flush>{next.length ? <ul className="list agenda">{next.slice(0, 6).map((h) => <li key={h.id}><Link href={`/cases/${h.matter_id}/hearings`}><DateBox date={h.date} today={diary.today} /><span><b>{h.title}</b><small>{[h.purpose || "Hearing", h.court].filter(Boolean).join(", ")}</small></span><span className="when">{h.date === diary.today && <Badge tone="info">Today</Badge>}{h.time ?? <span className="soft">No time</span>}</span></Link></li>)}</ul> : <Empty icon={CalendarDays} title="No hearings in the next 7 days">Dates you add to a case are listed here.</Empty>}
          {next.length > 6 && <p className="strip"><Link href="/calendar">{next.length - 6} more this week</Link></p>}</Panel>
        <Panel title="Your tasks" note="To do or to review" action={<Link className="more" href="/tasks">All tasks<ChevronRight size={16} /></Link>} flush>{work.length ? <TaskList list={work.slice(0, 6)} /> : <Empty icon={ClipboardList} title="Nothing for you to do">Tasks given to you, and work you need to review, are listed here.</Empty>}</Panel>
      </div><aside>
        {!!todo.length && <Panel title={<><AlertTriangle size={16} aria-hidden="true" />Papers that need you</>} flush><ul className="list">{todo.slice(0, 5).map((m) => <li key={m.id}><Link href={`/cases/${m.id}/documents`}><span><b>{m.title}</b><small>{[m.failed && `${plural(m.failed, "file")} could not be read`, m.unread && `${plural(m.unread, "page")} to read`, m.unchecked && `${plural(m.unchecked, "AI reading")} to check`].filter(Boolean).join(", ")}</small></span><ChevronRight size={16} aria-hidden="true" /></Link></li>)}</ul></Panel>}
        <Panel title="Recent cases" action={<Link className="more" href="/cases">All cases<ChevronRight size={16} /></Link>} flush>{open.length ? <ul className="list">{open.slice(0, 6).map((m) => <li key={m.id}><Link href={`/cases/${m.id}`}><span><b>{m.title}</b><small>{[m.case_number || "No case number", `changed ${day(m.updated_at)}`].join(", ")}</small></span><ChevronRight size={16} aria-hidden="true" /></Link></li>)}</ul> : <Empty icon={Briefcase} title="No open cases">{lawyer ? "Create your first case to begin." : "You will see a case here once someone assigns you to it."}</Empty>}</Panel>
      </aside></div>
    </>}
  </>;
}

/** The first steps for a new firm. It goes when they are done, or when the partner closes it. */
function Start({ cases }: { cases: any[] }) {
  const me = useMe(), own = cases.filter((m) => !m.sample), key = `start-${me.id}`, [shut, setShut] = useState(true), on = !shut && own.length < 4;
  useEffect(() => { try { setShut(!!localStorage.getItem(key)); } catch { setShut(false); } }, [key]);
  const { data: team } = useApi(on ? "/team" : null), { data: formats } = useApi(on ? "/formats" : null);
  if (!on || !team || !formats) return null;
  const steps: [string, string, string, boolean][] = [["Create your first case", "A name is enough to start.", "/cases?new=1", own.length > 0], ["Add its papers", "PDF, Word, photos or scans.", own[0] ? `/cases/${own[0].id}/documents` : "/cases", own.some((m) => m.documents > 0)],
    ["Invite your team", "Each person sees only their own cases.", "/team", team.people.length + (team.invites?.length ?? 0) > 1], ["Add your firm’s format", "Drafts then follow your own layout.", "/formats", formats.formats.length > 0]], done = steps.filter((s) => s[3]).length;
  if (done === steps.length) return null;
  return <section className="panel start"><header><div><h2>Set up your firm</h2><p className="soft">{done} of {steps.length} done</p></div><button className="icon" aria-label="Close these steps" title="Close" onClick={() => { try { localStorage.setItem(key, "1"); } catch {} setShut(true); }}><X size={18} /></button></header>
    <ol>{steps.map(([title, say, href, ok], i) => <li key={title} className={ok ? "done" : ""}><Link href={href}><i>{ok ? <Check size={15} aria-label="Done" /> : i + 1}</i><span><b>{title}</b><small>{say}</small></span>{!ok && <ArrowRight size={16} aria-hidden="true" />}</Link></li>)}</ol>
    {!cases.some((m) => m.sample) && <p className="strip soft">Want to look around first? <Link href="/cases">Add the sample case</Link> from the Cases page. Everything in it is invented.</p>}</section>;
}
