"use client";
import { Bell as Icon, CalendarClock, CalendarDays, FileWarning, FilePen, ListChecks, ListOrdered } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { ComponentType, useEffect, useRef, useState } from "react";
import { api, plural } from "./api";
import type { Deadline } from "./deadlines";
import { Hearing, plus, short } from "./hearings";
import { Task } from "./tasks";
import { mayLeave, Menu, useMe } from "./ui";

interface Note { key: string; label: string; note: string; icon: ComponentType<{ size?: number }>; tile: string; to: string }
/** What waits for this person, worked out from their own cases. Nothing here is stored: it goes when the work is done. */
export function Bell() {
  const me = useMe(), router = useRouter(), path = usePathname(), last = useRef(0), mark = `seen-${me.id}`, [list, setList] = useState<Note[]>([]), [seen, setSeen] = useState<string[]>([]);
  useEffect(() => { try { setSeen(JSON.parse(localStorage.getItem(mark) ?? "[]")); } catch {} }, [mark]);
  useEffect(() => {
    if (Date.now() - last.current < 30_000) return; last.current = Date.now();
    const lead = me.role === "partner" || me.role === "senior", lawyer = lead || me.role === "junior";
    Promise.all([api<{ today: string; next: Hearing[]; past: Hearing[] }>("/hearings/todo"), api<Task[]>("/tasks"), api<any[]>("/matters"), lead ? api<any[]>("/drafts") : [], api<Deadline[]>("/deadlines")]).then(([h, tasks, cases, drafts, filings]) => {
      const soon = plus(h.today, 1), mine = tasks.filter((t) => t.mine && (t.status === "open" || t.status === "returned")).sort((a, b) => +b.late - +a.late || (a.due ?? "9").localeCompare(b.due ?? "9"));
      setList([
        ...h.next.filter((x) => x.date <= soon).map((x) => ({ key: `h${x.id}${x.date}`, label: `Hearing ${x.date === h.today ? "today" : "tomorrow"}${x.time ? ` at ${x.time}` : ""}`, note: x.title!, icon: CalendarDays, tile: "", to: `/cases/${x.matter_id}/hearings` })),
        ...filings.filter((d) => d.due <= plus(h.today, 6)).slice(0, 6).map((d) => ({ key: `l${d.id}${d.due}${d.late}${!d.confirmed_by}`, label: d.late ? "Filing date has passed" : `To file by ${d.due === h.today ? "today" : short(d.due)}${d.confirmed_by ? "" : ", to be confirmed"}`, note: `${d.what}, ${d.title}`, icon: CalendarClock, tile: d.late || d.due <= soon ? "red" : "amber", to: `/cases/${d.matter_id}/hearings` })),
        ...tasks.filter((t) => t.review && t.status === "submitted").map((t) => ({ key: `r${t.id}`, label: "Work handed in for you to review", note: t.title, icon: ListChecks, tile: "", to: `/cases/${t.matter_id}/tasks/${t.id}` })),
        ...mine.slice(0, 5).map((t) => ({ key: `t${t.id}${t.status}${t.late}`, label: t.status === "returned" ? "Task returned to you" : t.late ? "Task is late" : "Task for you", note: t.title + (t.due ? `, due ${short(t.due)}` : ""), icon: ListChecks, tile: t.late ? "red" : "amber", to: `/cases/${t.matter_id}/tasks/${t.id}` })),
        ...(mine.length > 5 ? [{ key: `more${mine.length}`, label: `${plural(mine.length - 5, "more task")} for you`, note: "Open the task list", icon: ListChecks, tile: "grey", to: "/tasks" }] : []),
        ...h.past.slice(0, 5).map((x) => ({ key: `p${x.id}`, label: "Hearing result not entered", note: `${x.title}, ${short(x.date)}`, icon: CalendarClock, tile: "amber", to: `/cases/${x.matter_id}/hearings` })),
        ...cases.filter((m) => m.status === "open" && m.failed).map((m) => ({ key: `f${m.id}${m.failed}`, label: `${plural(m.failed, "file")} could not be read`, note: m.title, icon: FileWarning, tile: "red", to: `/cases/${m.id}/documents` })),
        ...(lawyer ? cases.filter((m) => m.status === "open" && m.fresh && !m.sample).map((m) => ({ key: `c${m.id}`, label: `${plural(m.fresh, "chronology entry", "chronology entries")} to review`, note: m.title, icon: ListOrdered, tile: "teal", to: `/cases/${m.id}/chronology` })) : []),
        ...drafts.filter((d) => d.n && !d.approved_by && !d.sample && d.status !== "running" && d.status !== "queued").map((d) => ({ key: `d${d.id}${d.n}`, label: `${d.label} to approve`, note: d.matter, icon: FilePen, tile: "teal", to: `/cases/${d.matter_id}/drafts/${d.id}` })),
      ].slice(0, 30));
    }, () => {});
  }, [path, me]);
  const fresh = list.filter((x) => !seen.includes(x.key)).length, look = () => { const all = list.map((x) => x.key); setSeen(all); try { localStorage.setItem(mark, JSON.stringify(all)); } catch {} };
  return <span onClickCapture={look} style={{ display: "contents" }}><Menu wide look="button round" label={fresh ? `Notifications, ${fresh} new` : "Notifications"} trigger={<><Icon size={19} />{!!fresh && <i aria-hidden="true">{fresh > 9 ? "9+" : fresh}</i>}</>}
    items={list.length ? list.map(({ label, note, icon, tile, to }) => ({ label, note, icon, tile, run: () => { if (mayLeave()) router.push(to); } })) : [{ label: "Nothing is waiting for you", note: "Hearings, tasks and reviews appear here.", icon: Icon, tile: "grey", run: () => {} }]} /></span>;
}
