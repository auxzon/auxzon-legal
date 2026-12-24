"use client";
import { Building2, Gauge, Archive, Briefcase, CalendarDays, ChevronDown, CircleHelp, CircleUser, Contact, FileText, LayoutDashboard, LibraryBig, LifeBuoy, ListChecks, LogOut, Menu as Bars, ScrollText, Search, Users, X } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { FormEvent, ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, day, moment, ROLE, useApi, User } from "./api";
import { helpFor } from "./help";
import { Ask, Avatar, Confirm, Loading, Mark, Me, Menu, Problem, Tools } from "./ui";

/** The signed-in frame. It stays in place while pages change inside it. */
export function Shell({ children }: { children: ReactNode }) {
  const { data: me, error } = useApi<User>("/auth/me"), path = usePathname(), router = useRouter(), [open, setOpen] = useState(false), [ask, setAsk] = useState<Ask | null>(null), [said, setSaid] = useState(""), timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => { if (me && !me.twoStepDone) location.href = "/two-step"; }, [me]);
  useEffect(() => setOpen(false), [path]);
  const toast = useCallback((m: string) => { setSaid(m); clearTimeout(timer.current); timer.current = setTimeout(() => setSaid(""), 4500); }, []);
  const tools = useMemo(() => ({ toast, confirm: setAsk }), [toast]);
  if (error) return <main className="page"><Problem>{error}</Problem></main>;
  if (!me?.twoStepDone) return <div className="app"><div className="top" /><div className="side" /><main className="page"><Loading /></main></div>;
  const groups: [string, [string, string, typeof Users][]][] = [["Work", [["/", "Dashboard", LayoutDashboard], ["/calendar", "Calendar", CalendarDays], ["/tasks", "Tasks", ListChecks], ["/cases", "Cases", Briefcase], ["/clients", "Clients", Contact]]], ["Firm", [["/knowledge", "Knowledge base", LibraryBig], ["/formats", "Formats", FileText], ["/team", "Team", Users], ...(me.role === "partner" ? [["/usage", "Plan and usage", Gauge], ["/activity", "Activity log", ScrollText], ["/data", "Data and retention", Archive]] : []), ...(me.staff ? [["/support", "Support access", LifeBuoy], ["/firms", "All firms", Building2]] : [])] as [string, string, typeof Users][]]];
  if (me.supportUntil) groups.splice(0, 2, ["Support", [["/cases", "Cases", Briefcase]]]);
  const out = () => api("/auth/logout", "POST", { everywhere: false }).finally(() => { location.href = "/login"; });
  const find = (e: FormEvent<HTMLFormElement>) => { e.preventDefault(); const q = String(new FormData(e.currentTarget).get("q")).trim(); e.currentTarget.reset(); router.push(q ? `/cases?q=${encodeURIComponent(q)}` : "/cases"); };
  return <Me.Provider value={me}><Tools.Provider value={tools}><div className="app">
    <a className="skip" href="#content">Skip to content</a>
    <header className="top">
      <button className="icon bars" aria-label={open ? "Close menu" : "Open menu"} aria-expanded={open} onClick={() => setOpen(!open)}>{open ? <X size={20} /> : <Bars size={20} />}</button>
      <Link className="brand" href="/"><Mark />Auxzon Legal</Link>
      <form className="search" role="search" onSubmit={find}><Search size={16} aria-hidden="true" /><input type="search" name="q" aria-label="Search all cases" placeholder="Search all cases" /></form>
      <Link className="helper" href={path.startsWith("/help") ? "/help" : helpFor(path)} title="Help with this page"><CircleHelp size={18} aria-hidden="true" /><span>Help</span></Link>
      <Menu label={`Account menu for ${me.name}`} trigger={<><Avatar name={me.name} /><span className="who"><b>{me.name}</b><small>{me.supportUntil ? "Auxzon support" : ROLE[me.role]}</small></span><ChevronDown size={16} /></>} items={[{ label: "Your account", icon: CircleUser, run: () => router.push("/account") }, { label: "Sign out", icon: LogOut, run: out }]} />
    </header>
    <div className={open ? "side open" : "side"}>
      <p className="firm">{me.firm}</p>
      <nav aria-label="Main">{groups.map(([name, links]) => <section key={name}><h2>{name}</h2>{links.map(([href, label, Icon]) => <Link key={href} href={href} aria-current={(href === "/" ? path === "/" : path.startsWith(href)) ? "page" : undefined}><Icon size={17} />{label}</Link>)}</section>)}</nav>
    </div>
    <main className="page" id="content">
      {me.supportUntil && <div className="note warnish bar"><span><b>Support access to {me.firm}.</b> For looking only, until {moment(me.supportUntil)}. Everything you open is recorded in the firm’s activity log.</span><button onClick={() => api("/support/leave", "POST").finally(() => { location.href = "/support"; })}>Leave</button></div>}
      {me.closing && !me.supportUntil && <div className="note warnish bar"><span><b>This account will be deleted on {day(me.closing)}.</b> All cases and papers go with it.{me.role !== "partner" && " A partner can stop this."}</span>{me.role === "partner" && <Link className="button" href="/data">Review</Link>}</div>}
      {me.planLeft !== null && me.planLeft <= 7 && !me.supportUntil && path !== "/usage" && <div className="note warnish bar"><span><b>{`Your ${me.plan === "trial" ? "free trial" : "plan"} ${me.planLeft < 0 ? "has ended" : `ends after ${day(me.planUntil!)}`}.`}</b> {me.planLeft < 0 ? "You can still open, download and delete everything, and keep hearing dates up to date. New work has stopped." : "Your cases and papers stay available after that. New work stops."}</span>{me.role === "partner" && <Link className="button" href="/usage">See plan</Link>}</div>}
      {(me.aiPercent ?? 0) >= 80 && !me.supportUntil && me.role !== "assistant" && me.role !== "intern" && path !== "/usage" && <div className="note warnish bar"><span><b>{me.aiPercent! >= 100 ? "This month’s AI allowance is used up." : `${me.aiPercent}% of this month’s AI allowance is used.`}</b> {me.aiPercent! >= 100 ? "AI work starts again next month. Everything else keeps working." : "When it is used up, AI work stops until next month."}</span>{me.role === "partner" && <Link className="button" href="/usage">See usage</Link>}</div>}
      {children}</main>
    {ask && <Confirm ask={ask} onClose={() => setAsk(null)} />}
    <div className="toast" role="status">{said && <p>{said}</p>}</div>
  </div></Tools.Provider></Me.Provider>;
}
