"use client";
import { Briefcase, House, LogOut, Menu as Bars, ScrollText, Users, X } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, ROLE, useApi, User } from "./api";
import { Ask, Avatar, Confirm, Loading, Mark, Me, Problem, Tools } from "./ui";

/** The signed-in frame. It stays in place while pages change inside it. */
export function Shell({ children }: { children: ReactNode }) {
  const { data: me, error } = useApi<User>("/auth/me"), path = usePathname(), [open, setOpen] = useState(false), [ask, setAsk] = useState<Ask | null>(null), [said, setSaid] = useState(""), timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => { if (me && !me.twoStepDone) location.href = "/two-step"; }, [me]);
  useEffect(() => setOpen(false), [path]);
  const toast = useCallback((m: string) => { setSaid(m); clearTimeout(timer.current); timer.current = setTimeout(() => setSaid(""), 4500); }, []);
  const tools = useMemo(() => ({ toast, confirm: setAsk }), [toast]);
  if (error) return <main className="page"><Problem>{error}</Problem></main>;
  if (!me?.twoStepDone) return <div className="app"><div className="side" /><main className="page"><Loading /></main></div>;
  const nav = [["/", "Home", House], ["/cases", "Cases", Briefcase], ["/team", "Team", Users], ...(me.role === "partner" ? [["/activity", "Activity", ScrollText]] : [])] as [string, string, typeof House][];
  const out = () => api("/auth/logout", "POST", { everywhere: false }).finally(() => { location.href = "/login"; });
  return <Me.Provider value={me}><Tools.Provider value={tools}><div className="app">
    <a className="skip" href="#content">Skip to content</a>
    <div className={open ? "side open" : "side"}>
      <div className="brand"><Mark /><span>Auxzon Legal</span><button className="icon bars" aria-label={open ? "Close menu" : "Open menu"} aria-expanded={open} onClick={() => setOpen(!open)}>{open ? <X size={20} /> : <Bars size={20} />}</button></div>
      <div className="fold">
        <p className="firm">{me.firm}</p>
        <nav aria-label="Main">{nav.map(([href, label, Icon]) => <Link key={href} href={href} aria-current={(href === "/" ? path === "/" : path.startsWith(href)) ? "page" : undefined}><Icon size={18} />{label}</Link>)}</nav>
        <div className="who"><Link href="/account" aria-current={path === "/account" ? "page" : undefined}><Avatar name={me.name} /><span><b>{me.name}</b><small>{ROLE[me.role]}</small></span></Link><button className="icon" aria-label="Sign out" title="Sign out" onClick={out}><LogOut size={18} /></button></div>
      </div>
    </div>
    <main className="page" id="content">{children}</main>
    {ask && <Confirm ask={ask} onClose={() => setAsk(null)} />}
    <div className="toast" role="status">{said && <p>{said}</p>}</div>
  </div></Tools.Provider></Me.Provider>;
}
