"use client";
import { CalendarClock, CalendarDays, Contact, FilePen, FolderOpen, LayoutGrid, Lightbulb, ListChecks, ListOrdered, Lock, Scale, Search, Sparkles, Wallet } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ReactNode, useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { api, plural, toSignIn } from "./api";
import { local } from "./hearings";
import { Badge, Head, Select, useAction, useMe, useTools } from "./ui";

/* The case someone is working in, shared by its header and its pages, so that the header stays in place from tab to tab.
   Held in memory only, for one case at a time. Every page still asks the server, which decides who may see it. */
interface Held { id: string; m?: any; error: string }
const NONE: Held = { id: "", error: "" }, subs = new Set<() => void>(), listen = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
let held = NONE, asked = 0, shown = 0, flight: { id: string; p: Promise<void> } | null = null;
async function load(id: string) {
  const n = ++asked, put = (h: Held) => { if (n < shown) return; shown = n; held = h; subs.forEach((f) => f()); }; // an older answer never replaces a newer one
  try { put({ id, m: await api(`/matters/${id}`), error: "" }); }
  catch (e: any) { if (e.status === 401) toSignIn(); else put({ id, error: e.message, m: held.id === id && (!e.status || e.status >= 429) ? held.m : undefined }); }
}
export function useCase(id: string) {
  const h = useSyncExternalStore(listen, () => held, () => NONE), reload = useCallback(() => load(id), [id]);
  useEffect(() => { if (flight?.id === id) return; const f = { id, p: load(id).finally(() => { if (flight === f) flight = null; }) }; flight = f; }, [id]);
  return h.id === id ? { data: h.m, error: h.error, reload } : { data: undefined, error: "", reload };
}
/** The same list as CASE_TYPES in the API. */
export const CASE_TYPES = ["Civil suit", "Property", "Rent control", "Family", "Criminal", "Bail", "Cheque case", "Motor accident", "Consumer", "Labour and service", "Writ petition", "Company and commercial", "Arbitration", "Appeal or revision", "Execution", "Other"];
export const CaseType = ({ value }: { value?: string }) => <Select label="Type of case" name="kind" defaultValue={value ?? ""}><option value="">Not chosen</option>{CASE_TYPES.map((t) => <option key={t}>{t}</option>)}</Select>;
export const noCase = (error: string) => (error === "Not found." ? "This case does not exist, or you are not assigned to it." : error);
const near = (d: string, today: string) => { const n = Math.round((+local(d) - +local(today)) / 864e5); return n === 0 ? "today" : n === 1 ? "tomorrow" : local(d).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: d.slice(0, 4) === today.slice(0, 4) ? undefined : "numeric" }); };

/** The same heading on every page of a case: its name, number and court, whether it is open, the next date, and the page's own buttons. */
export function CaseHead({ id, tab, children }: { id: string; tab: string; children?: ReactNode }) {
  const { data: m, error } = useCase(id), at = usePathname(), base = `/cases/${id}`;
  useEffect(() => { if (m) document.title = `${tab === "Overview" ? "" : tab + ": "}${m.title} | Auxzon Legal`; }, [m, tab]);
  // On a phone the tabs scroll sideways. The open one should be in sight.
  const nav = useRef<HTMLElement>(null), there = !!m; useEffect(() => { const n = nav.current, t = n?.querySelector<HTMLElement>("[aria-current]"); if (n && t) n.scrollLeft = t.offsetLeft - n.offsetLeft - (n.clientWidth - t.offsetWidth) / 2; }, [there, at]);
  if (!m) return error ? null : <div className="head-wait" aria-hidden="true"><i /><i /></div>;
  const tabs: [string, string, typeof Lock, number?][] = [["", "Overview", LayoutGrid], ["/documents", "Documents", FolderOpen, m.documents.length], ["/chronology", "Chronology", ListOrdered], ["/strategy", "Strategy", Lightbulb], ["/ask", "Ask", Sparkles], ["/drafts", "Drafts", FilePen, m.drafts], ["/hearings", "Hearings", CalendarDays], ["/tasks", "Tasks", ListChecks, m.tasks], ["/contact", "Client", Contact], ["/fees", "Fees", Wallet], ["/search", "Search", Search]];
  return <div className="casehead"><Head title={m.title} silent icon={<span className="tile" aria-hidden="true"><Scale size={22} /></span>} crumbs={[["/cases", "Cases"]]} tags={<>{m.sample && <Badge tone="info">Sample</Badge>}{m.restricted && <Badge><Lock size={12} />Restricted</Badge>}<Badge tone={m.status === "open" ? "good" : "plain"}>{m.status === "open" ? "Open" : "Closed"}</Badge></>}
    sub={<span className="dots">{[m.kind, m.case_number, m.court].filter(Boolean).map((x: string) => <span key={x}>{x}</span>)}{m.next && m.status === "open" && <Link href={`${base}/hearings`}><CalendarDays size={14} aria-hidden="true" />Next hearing {near(m.next.date, m.today)}</Link>}{m.filing && m.status === "open" && <Link href={`${base}/hearings`}><CalendarClock size={14} aria-hidden="true" />{m.filing.what} due {near(m.filing.date, m.today)}{!m.filing.sure && ", to be confirmed"}</Link>}</span>}>{children}</Head>
    <nav ref={nav} className="tabs" aria-label="Parts of this case">{tabs.map(([href, label, Icon, n]) => <Link key={label} href={base + href} aria-current={at === base + href || (href && at.startsWith(base + href + "/")) || (href === "/contact" && at.startsWith(base + "/updates")) ? "page" : undefined}><Icon size={16} aria-hidden="true" />{label}{!!n && <span>{n}</span>}</Link>)}</nav></div>;
}

/** Adding files, from the overview or the documents page. */
export function useUpload(id: string, done: () => Promise<unknown>) {
  const a = useAction(), { toast } = useTools(), me = useMe(), file = useRef<HTMLInputElement>(null), [now, setNow] = useState("");
  // Closing the page in the middle would lose the files that are still waiting.
  useEffect(() => { if (!a.busy) return; const stay = (e: BeforeUnloadEvent) => e.preventDefault(); addEventListener("beforeunload", stay); return () => removeEventListener("beforeunload", stay); }, [a.busy]);
  const send = (files: File[]) => a.busy ? toast("Wait until the files before these are added, then add them again") : a.run(async () => {
    const failed: string[] = [];
    for (const [i, f] of files.entries()) {
      if (f.size > 25 * 1024 * 1024) { failed.push(`${f.name}: larger than 25 MB.`); continue; }
      setNow(`Adding ${i + 1} of ${files.length}: ${f.name}`);
      const b = new FormData(); b.set("file", f);
      try { await api(`/matters/${id}/documents`, "POST", b); } catch (e: any) { failed.push(`${f.name}: ${e.message}`); }
    }
    setNow(""); if (file.current) file.current.value = "";
    await done(); if (failed.length < files.length) toast(`${plural(files.length - failed.length, "document")} added`);
    if (failed.length) throw new Error(failed.join(" "));
  });
  return { send, busy: a.busy, choose: () => file.current?.click(), may: !me.supportUntil, strip: (now || a.note) && <div className="strip">{now && <p role="status">{now}</p>}{a.note}</div>,
    input: <input ref={file} type="file" hidden multiple aria-label="Add documents" accept=".pdf,.docx,.txt,image/jpeg,image/png,image/webp" onChange={(e) => e.target.files?.length && send([...e.target.files])} /> };
}
