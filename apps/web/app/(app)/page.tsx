"use client";
import { AlertTriangle, ArrowRight, Briefcase, CalendarClock, CalendarDays, Check, ChevronRight, ClipboardList, FileSearch, ListChecks, Plus, Sparkles, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { moment, plural, useApi } from "@/lib/api";
import { Deadline } from "@/lib/deadlines";
import { DateBox, Hearing, iso, local, long, plus, short } from "@/lib/hearings";
import { Task, TaskList } from "@/lib/tasks";
import { Stage } from "@/lib/progress";
import { SAY } from "@/lib/said";
import { Avatar, Badge, Empty, Head, Loading, Panel, Problem, useMe } from "@/lib/ui";

/** Reading something is in the activity log, but it is not news. */
const SEEN = /viewed|searched|opened|signed|login|two_step/, what = (e: any): string | undefined => e.detail.filename ?? e.detail.name ?? e.detail.title ?? e.detail.number;
const hello = () => { const h = new Date().getHours(); return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening"; };
export default function Dashboard() {
  const me = useMe(), own = !me.supportUntil, boss = me.role === "partner" && own, { data, error } = useApi<any[]>("/matters"), { data: diary, error: noDiary } = useApi(own ? "/hearings/todo" : null), { data: tasks, error: noTasks } = useApi<Task[]>(own ? "/tasks" : null), lawyer = ["partner", "senior", "junior"].includes(me.role);
  const { data: ahead } = useApi<Hearing[]>(diary ? `/hearings?from=${diary.today}&to=${plus(diary.today, 13)}` : null), { data: filings } = useApi<Deadline[]>(own ? "/deadlines" : null), { data: log } = useApi<any[]>(boss ? "/activity" : null);
  if (error && !data) return <Problem>{error}</Problem>;
  const work = tasks?.filter((t) => (t.mine && (t.status === "open" || t.status === "returned")) || (t.review && t.status === "submitted")) ?? [], late = work.filter((t) => t.late).length;
  const open = data?.filter((m) => m.status === "open") ?? [], sum = (k: string) => open.reduce((n, m) => n + m[k], 0), todo = open.filter((m) => m.failed || m.unread || m.unchecked), next: Hearing[] = diary?.next ?? [], now = next.filter((h) => h.date === diary.today).length, past = diary?.past.length ?? 0, papers = sum("unread") + sum("unchecked");
  const soon = diary ? filings?.filter((d) => d.due <= plus(diary.today, 13)) ?? [] : [];
  const tiles = [["Hearings this week", next.length, now ? `${now} today` : "None today", CalendarDays, "/calendar", now ? "info" : "", ""], ["Tasks for you", work.length, late ? `${late} late` : "None late", ListChecks, "/tasks", late ? "bad" : "", "teal"],
    ["Results to enter", past, past ? "Past dates with no result" : "Every past date is recorded", CalendarClock, "/calendar", past ? "warn" : "", past ? "amber" : "grey"], ["Pages to read or check", papers, papers ? `In ${plural(todo.length, "case")}` : "Nothing waiting", FileSearch, "/cases", papers ? "warn" : "", papers ? "amber" : "grey"]] as const;
  return <>
    <Head title={`${hello()}, ${me.name.split(" ")[0]}`} sub={<>{long(diary?.today ?? iso(new Date()))}{data && `. ${plural(open.length, "open case")}`}</>}>{lawyer && own && <><Link className="button ai" href="/assistant"><Sparkles size={17} />Ask the papers</Link><Link className="button primary" href="/cases?new=1"><Plus size={17} />New case</Link></>}</Head>
    {!data || (own && ((!diary && !noDiary) || (!tasks && !noTasks))) ? <Loading rows={7} /> : <>
      {(noDiary || noTasks) && <Problem>Part of this page could not be loaded. {noDiary || noTasks}</Problem>}
      {boss && <Start cases={data} />}
      <ul className="tiles">{tiles.map(([name, n, say, Icon, href, tone, tile]) => <li key={name}><Link href={href}><span className={`tile ${tile}`} aria-hidden="true"><Icon size={19} /></span><span><span className="name">{name}</span><b>{n}</b><small className={tone}>{say}</small></span></Link></li>)}</ul>
      <div className="split">
        <Panel title="Case progress" note="Papers read, chronology reviewed, drafts approved" action={<Link className="more" href="/cases">All cases<ChevronRight size={16} /></Link>} flush>{open.length ? <ul className="list">{open.slice(0, 5).map((m) => <li key={m.id}><Link href={`/cases/${m.id}`}><span><b>{m.title}</b><small>{[m.case_number || "No case number", m.next && `next ${short(m.next)}`].filter(Boolean).join(", ")}</small></span><Stage m={m} /></Link></li>)}</ul> : <Empty icon={Briefcase} title="No open cases">{lawyer ? "Create your first case to begin." : "You will see a case here once someone assigns you to it."}</Empty>}</Panel>
        {own && diary && <Panel title="Hearings ahead" note="Each day of the next two weeks" action={<Link className="more" href="/calendar">Calendar<ChevronRight size={16} /></Link>}>{ahead ? <Ahead list={ahead} today={diary.today} /> : <Loading rows={3} />}</Panel>}
      </div>
      <div className="cols home"><div>
        <Panel title="Next hearings" note="Today and the next 7 days" flush>{next.length ? <ul className="list agenda">{next.slice(0, 6).map((h) => <li key={h.id}><Link href={`/cases/${h.matter_id}/hearings`}><DateBox date={h.date} today={diary.today} /><span><b>{h.title}</b><small>{[h.purpose || "Hearing", h.court].filter(Boolean).join(", ")}</small></span><span className="when">{h.date === diary.today && <Badge tone="info">Today</Badge>}{h.time ?? <span className="soft">No time</span>}</span></Link></li>)}</ul> : <Empty icon={CalendarDays} title="No hearings in the next 7 days">Dates you add to a case are listed here.</Empty>}
          {next.length > 6 && <p className="strip"><Link href="/calendar">{next.length - 6} more this week</Link></p>}</Panel>
        {!!soon.length && <Panel title="Filing dates" note="Past, and the next 14 days" action={<Link className="more" href="/calendar">All filing dates<ChevronRight size={16} /></Link>} flush><ul className="list agenda">{soon.slice(0, 6).map((d) => <li key={d.id}><Link href={`/cases/${d.matter_id}/hearings`}><DateBox date={d.due} today={diary.today} /><span><b>{d.what}</b><small>{d.title}</small></span>{d.late ? <Badge tone="bad">Past</Badge> : !d.confirmed_by ? <Badge tone="warn">To be confirmed</Badge> : d.due === diary.today && <Badge tone="info">Today</Badge>}</Link></li>)}</ul></Panel>}
        <Panel title="Your tasks" note="To do or to review" action={<Link className="more" href="/tasks">All tasks<ChevronRight size={16} /></Link>} flush>{work.length ? <TaskList list={work.slice(0, 6)} /> : <Empty icon={ClipboardList} title="Nothing for you to do">Tasks given to you, and work you need to review, are listed here.</Empty>}</Panel>
      </div><aside>
        {!!todo.length && <Panel title={<><AlertTriangle size={16} aria-hidden="true" />Papers that need you</>} flush><ul className="list">{todo.slice(0, 5).map((m) => <li key={m.id}><Link href={`/cases/${m.id}/documents`}><span><b>{m.title}</b><small>{[m.failed && `${plural(m.failed, "file")} could not be read`, m.unread && `${plural(m.unread, "page")} to read`, m.unchecked && `${plural(m.unchecked, "AI reading")} to check`].filter(Boolean).join(", ")}</small></span><ChevronRight size={16} aria-hidden="true" /></Link></li>)}</ul></Panel>}
        {boss && me.aiPercent !== null && <Panel title="AI this month" action={<Link className="more" href="/usage">Usage<ChevronRight size={16} /></Link>}><div className="gauge"><p><span>Allowance used</span><b>{me.aiPercent}%</b></p><div className={`meter ${me.aiPercent >= 100 ? "full" : me.aiPercent >= 80 ? "near" : ""}`} aria-hidden="true"><i style={{ width: `${Math.min(100, me.aiPercent)}%` }} /></div><p className="soft">AI work stops at 100% until next month. Everything else keeps working.</p></div></Panel>}
        {!!log?.length && <Panel title="Recent work" action={<Link className="more" href="/activity">All<ChevronRight size={16} /></Link>} flush><ul className="list feed">{log.filter((e) => e.person && SAY[e.action] && !SEEN.test(e.action)).slice(0, 6).map((e) => <li key={e.id}><Avatar name={e.person} /><div><p><b>{e.person}</b> {SAY[e.action]}{what(e) && `: ${what(e)}`}</p><small>{[e.matter, moment(e.at)].filter(Boolean).join(", ")}</small></div></li>)}</ul></Panel>}
      </aside></div>
    </>}
  </>;
}

/** Hearings on each of the next 14 days. The same numbers are given as a list to anyone who cannot see the bars. */
function Ahead({ list, today }: { list: Hearing[]; today: string }) {
  const days = Array.from({ length: 14 }, (_, i) => plus(today, i)).map((d) => ({ d, n: list.filter((h) => h.date === d).length })), top = Math.max(4, Math.ceil(Math.max(...days.map((x) => x.n)) / 4) * 4), f = (d: string, o: Intl.DateTimeFormatOptions) => local(d).toLocaleDateString("en-GB", o);
  return <><div className="chart"><div className="axis" aria-hidden="true">{[0, top / 2, top].map((n) => <i key={n} style={{ bottom: `${(n / top) * 100}%` }}>{n}</i>)}</div>
    <div className="plot">{[top / 2, top].map((n) => <i key={n} aria-hidden="true" style={{ bottom: `${(n / top) * 100}%` }} />)}{days.map(({ d, n }) => <Link key={d} className="col" href={`/calendar?day=${d}`} aria-label={`${long(d)}: ${plural(n, "hearing")}`}>{n > 0 && <b style={{ height: `${(n / top) * 100}%` }} />}<span aria-hidden="true">{f(d, { weekday: "short", day: "numeric", month: "short" })}: {plural(n, "hearing")}</span></Link>)}</div>
    <div className="days-of" aria-hidden="true">{days.map(({ d }) => <span key={d} className={d === today ? "now" : undefined}>{f(d, { weekday: "narrow" })}<b>{local(d).getDate()}</b></span>)}</div></div>
    {!list.length && <p className="soft small">No hearing is entered for the next two weeks.</p>}</>;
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
