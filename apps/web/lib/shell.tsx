"use client";
import { Activity, Building2, Gauge, Archive, Briefcase, CalendarDays, ChevronDown, CircleHelp, CircleUser, Contact, Ban, FilePen, FileText, LayoutDashboard, LibraryBig, LifeBuoy, ListChecks, LogOut, Menu as Bars, Plus, ScrollText, Search, Sparkles, Users, Wallet, X, BookMarked, Scale } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Bell } from "./bell";
import { api, day, moment, PLAN, ROLE, toSignIn, useApi, User } from "./api";
import { Find } from "./find";
import { helpFor } from "./help";
import { Ask, Avatar, Confirm, Empty, Head, Loading, Mark, mayLeave, Me, Menu, Panel, Problem, Tools } from "./ui";

/** The signed-in frame. It stays in place while pages change inside it. */
export function Shell({ children }: { children: ReactNode }) {
  const { data: me, error, reload } = useApi<User>("/auth/me"), path = usePathname(), router = useRouter(), [open, setOpen] = useState(false), [ask, setAsk] = useState<Ask | null>(null), [said, setSaid] = useState(""), timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => { if (me && !me.twoStepDone) toSignIn("/two-step"); }, [me]);
  useEffect(() => setOpen(false), [path]);
  const toast = useCallback((m: string) => { setSaid(m); clearTimeout(timer.current); timer.current = setTimeout(() => setSaid(""), 4500); }, []);
  const tools = useMemo(() => ({ toast, confirm: setAsk, refresh: reload }), [toast, reload]);
  // How much waits, beside its page in the menu. Asked again when the page changes, at most twice a minute.
  const [finding, setFinding] = useState(false), [due, setDue] = useState<Record<string, number>>({}), last = useRef(0), own = !!me?.twoStepDone && !me.supportUntil;
  useEffect(() => {
    if (!own || Date.now() - last.current < 30_000) return; last.current = Date.now();
    Promise.all([api<any[]>("/tasks"), api("/hearings/todo"), api<any[]>("/deadlines")]).then(([t, h, f]) => setDue({ "/tasks": t.filter((x) => (x.mine && (x.status === "open" || x.status === "returned")) || (x.review && x.status === "submitted")).length, "/calendar": h.past.length + f.filter((x) => x.late).length }), () => {});
  }, [own, path]);
  useEffect(() => { if (!own) return; const k = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "k") { e.preventDefault(); if (!document.querySelector("dialog[open]")) setFinding(true); } }; addEventListener("keydown", k); return () => removeEventListener("keydown", k); }, [own]);
  if (error) return <main className="page"><Problem>{error}</Problem></main>;
  if (!me?.twoStepDone) return <div className="app"><div className="side" /><div className="top" /><main className="page"><Loading /></main></div>;
  const partner = me.role === "partner", groups: [string, [string, string, typeof Users][]][] = [["", [["/", "Dashboard", LayoutDashboard], ["/calendar", "Calendar", CalendarDays], ["/tasks", "Tasks", ListChecks]]], ["Cases", [["/cases", "Cases", Briefcase], ["/clients", "Clients", Contact], ["/fees", "Time and fees", Wallet]]], ["AI work", [["/assistant", "AI workspace", Sparkles], ...(["partner", "senior", "junior"].includes(me.role) ? [["/research", "Legal research", Scale]] : []) as [string, string, typeof Users][], ["/drafts", "Drafts", FilePen]]], ["Library", [["/library", "Judgments and Acts", BookMarked], ["/knowledge", "Knowledge base", LibraryBig], ["/formats", "Formats", FileText]]],
    ["Firm", [["/team", "Team", Users], ...(partner ? [["/usage", "Plan and usage", Gauge], ["/activity", "Activity log", ScrollText], ["/data", "Data and retention", Archive]] : []) as [string, string, typeof Users][]]], ...(me.staff ? [["Auxzon", [["/support", "Support access", LifeBuoy], ["/firms", "All firms", Building2], ["/health", "System health", Activity]]]] : []) as [string, [string, string, typeof Users][]][]];
  if (me.supportUntil) groups.splice(0, 5, ["Support", [["/cases", "Cases", Briefcase]]]);
  const lawyer = me.role === "partner" || me.role === "senior" || me.role === "junior", create = [...(lawyer ? [["New case", Briefcase, "/cases?new=1"], ["New task", ListChecks, "/tasks?new=1"]] : []), ["Add a hearing", CalendarDays, "/calendar?new=1"], ["Add time or an expense", Wallet, "/fees?new=1"], ...(lawyer ? [["Ask the papers", Sparkles, "/assistant"]] : [])] as [string, typeof Users, string][];
  const out = () => api("/auth/logout", "POST", { everywhere: false }).finally(() => { location.href = "/login"; });
  const shut = /^\/(usage|activity|data)(\/|$)/.test(path) && !partner ? "Only partners can open this page." : /^\/(support|firms|health)(\/|$)/.test(path) && !me.staff && !me.supportUntil ? "This page is for Auxzon’s own team." : null, name = <Link className="brand" href="/"><Mark />Auxzon Legal</Link>;
  return <Me.Provider value={me}><Tools.Provider value={tools}><div className="app">
    <a className="skip" href="#content">Skip to content</a>
    <aside className={open ? "side open" : "side"} id="menu" aria-label="Menu">
      {name}
      <nav aria-label="Main">{groups.map(([title, links]) => <section key={title}>{title && <h2>{title}</h2>}{links.map(([href, label, Icon]) => <Link key={href} href={href} onClick={() => setOpen(false)} aria-current={(href === "/" ? path === "/" : path === href || path.startsWith(href + "/")) ? "page" : undefined}><Icon size={17} aria-hidden="true" />{label}{!!due[href] && <i title={href === "/tasks" ? "Waiting for you" : "Past dates with no result"}>{due[href]! > 99 ? "99+" : due[href]}<span className="hide">{href === "/tasks" ? " waiting for you" : " past dates with no result"}</span></i>}</Link>)}</section>)}</nav>
      <div className="firm"><i aria-hidden="true">{(me.firm ?? "A").slice(0, 1).toUpperCase()}</i><span><b>{me.firm ?? "Auxzon"}</b>{me.plan && <small>{PLAN[me.plan]} plan</small>}</span></div>
    </aside>
    <header className="top">
      <button className="icon bars" aria-label={open ? "Close menu" : "Open menu"} aria-expanded={open} aria-controls="menu" onClick={() => setOpen(!open)}>{open ? <X size={20} /> : <Bars size={20} />}</button>{name}
      {own && <button className="finds" onClick={() => setFinding(true)} aria-label="Search cases, clients, papers and tasks" aria-keyshortcuts="Control+K"><Search size={17} aria-hidden="true" /><span>Search cases, clients, papers and tasks</span><kbd>Ctrl K</kbd></button>}
      <div className="top-end">{own && <Menu label="Create something new" look="primary make" trigger={<><Plus size={17} /><span className="new-word">New</span></>} items={create.map(([label, icon, to]) => ({ label, icon, run: () => { if (mayLeave()) router.push(to); } }))} />}
      {own && <Bell />}
      <Link className="button round" href={path.startsWith("/help") ? "/help" : helpFor(path)} title="Help with this page" aria-label="Help with this page"><CircleHelp size={19} aria-hidden="true" /></Link>
      <Menu label={`Account menu for ${me.name}`} trigger={<><Avatar name={me.name} /><span className="who"><b>{me.name}</b><small>{me.supportUntil ? "Auxzon support" : ROLE[me.role]}</small></span><ChevronDown size={16} /></>} items={[{ label: "Your account", icon: CircleUser, run: () => { if (mayLeave()) router.push("/account"); } }, { label: "Sign out", icon: LogOut, run: out }]} /></div>
    </header>
    <main className="page" id="content">
      {me.supportUntil && <div className="note warnish bar"><span><b>Support access to {me.firm}.</b> For looking only, until {moment(me.supportUntil)}. Everything you open is recorded in the firm’s activity log.</span><button onClick={() => api("/support/leave", "POST").finally(() => { location.href = "/support"; })}>Leave</button></div>}
      {me.closing && !me.supportUntil && <div className="note warnish bar"><span><b>This account will be deleted on {day(me.closing)}.</b> All cases and papers go with it.{!partner && " A partner can stop this."}</span>{partner && <Link className="button" href="/data">Review</Link>}</div>}
      {me.planLeft !== null && me.planLeft <= 7 && !me.supportUntil && path !== "/usage" && <div className="note warnish bar"><span><b>{`Your ${me.plan === "trial" ? "free trial" : "plan"} ${me.planLeft < 0 ? "has ended" : `ends after ${day(me.planUntil!)}`}.`}</b> {me.planLeft < 0 ? "You can still open, download and delete everything, and keep hearing dates up to date. New work has stopped." : "Your cases and papers stay available after that. New work stops."}</span>{partner && <Link className="button" href="/usage">See plan</Link>}</div>}
      {(me.aiPercent ?? 0) >= 80 && !me.supportUntil && me.role !== "assistant" && me.role !== "intern" && path !== "/usage" && <div className="note warnish bar"><span><b>{me.aiPercent! >= 100 ? "This month’s AI allowance is used up." : `${me.aiPercent}% of this month’s AI allowance is used.`}</b> {me.aiPercent! >= 100 ? "AI work starts again next month. Everything else keeps working." : "When it is used up, AI work stops until next month."}</span>{partner && <Link className="button" href="/usage">See usage</Link>}</div>}
      {shut ? <><Head title="Not available" /><Panel><Empty icon={Ban} title={shut}><p>{partner ? "Nothing for your firm is kept here." : "Ask a partner if you need something from it."}</p></Empty></Panel></> : children}</main>
    {finding && <Find onClose={() => setFinding(false)} />}
    {ask && <Confirm ask={ask} onClose={() => setAsk(null)} />}
    <div className="toast" role="status">{said && <p>{said}</p>}</div>
  </div></Tools.Provider></Me.Provider>;
}
