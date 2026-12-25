"use client";
import { Archive, Briefcase, CalendarDays, CircleHelp, Contact, CornerDownLeft, FilePen, FileText, Gauge, LayoutDashboard, LibraryBig, ListChecks, Plus, ScrollText, Search, Sparkles, Users, BookMarked, Scale, Wallet } from "lucide-react";
import { useRouter } from "next/navigation";
import { KeyboardEvent, useEffect, useRef, useState } from "react";
import { api } from "./api";
import { mayLeave, useMe } from "./ui";

interface Row { group: string; label: string; note?: string; icon: typeof Search; to: string }
interface Found { cases: any[]; clients: any[]; papers: any[]; tasks: any[] }
/** Finds a case, client, paper, task or page by name. The arrow keys move, Enter opens. */
export function Find({ onClose }: { onClose: () => void }) {
  const me = useMe(), router = useRouter(), box = useRef<HTMLDialogElement>(null), list = useRef<HTMLUListElement>(null), [words, setWords] = useState(""), [got, setGot] = useState<{ words: string; r: Found } | null>(null), [bad, setBad] = useState(""), [at, setAt] = useState(0), w = words.trim(), lawyer = ["partner", "senior", "junior"].includes(me.role), boss = me.role === "partner";
  useEffect(() => { const d = box.current!; if (!d.open) d.showModal(); return () => d.close(); }, []);
  useEffect(() => {
    setAt(0); setBad(""); if (w.length < 2) return;
    let on = true; const t = setTimeout(() => api<Found>("/find", "POST", { words: w }).then((r) => { if (on) { setGot({ words: w, r }); setAt(0); } }, (e) => { if (on) setBad(e.message); }), 180);
    return () => { on = false; clearTimeout(t); };
  }, [w]);
  const pages: Row[] = ([...(lawyer ? [["New case", Plus, "/cases?new=1"], ["New task", Plus, "/tasks?new=1"]] : []), ["Add a hearing", Plus, "/calendar?new=1"], ["Add time or an expense", Plus, "/fees?new=1"], ["Dashboard", LayoutDashboard, "/"], ["Calendar", CalendarDays, "/calendar"], ["Tasks", ListChecks, "/tasks"], ["Cases", Briefcase, "/cases"], ["Clients", Contact, "/clients"], ["Time and fees", Wallet, "/fees"], ["AI workspace", Sparkles, "/assistant"], ...(lawyer ? [["Legal research", Scale, "/research"]] : []), ["Judgments and Acts", BookMarked, "/library"], ["Drafts", FilePen, "/drafts"], ["Knowledge base", LibraryBig, "/knowledge"], ["Formats", FileText, "/formats"], ["Team", Users, "/team"],
    ...(boss ? [["Plan and usage", Gauge, "/usage"], ["Activity log", ScrollText, "/activity"], ["Data and retention", Archive, "/data"]] : []), ["Help", CircleHelp, "/help"]] as [string, typeof Search, string][]).map(([label, icon, to]) => ({ group: "Go to", label, icon, to }));
  const r = w.length >= 2 ? got?.r : undefined, waiting = w.length >= 2 && got?.words !== w && !bad;
  const rows: Row[] = [...(r ? [
    ...r.cases.map((m) => ({ group: "Cases", label: m.title, note: [m.case_number, m.court, m.status === "closed" && "closed"].filter(Boolean).join(", "), icon: Briefcase, to: `/cases/${m.id}` })),
    ...r.clients.map((c) => ({ group: "Clients", label: c.name, note: c.phone, icon: Contact, to: `/clients/${c.id}` })),
    ...r.papers.map((d) => ({ group: "Papers", label: d.title, note: d.matter, icon: FileText, to: `/cases/${d.matter_id}/documents/${d.id}` })),
    ...r.tasks.map((t) => ({ group: "Tasks", label: t.title, note: t.matter, icon: ListChecks, to: `/cases/${t.matter_id}/tasks/${t.id}` }))] : []),
    ...pages.filter((p) => p.label.toLowerCase().includes(w.toLowerCase())).slice(0, w ? 5 : 8)];
  const open = (x?: Row) => { if (x) { onClose(); router.push(x.to); } };
  const keys = (e: KeyboardEvent) => {
    const to = { ArrowDown: at + 1, ArrowUp: at - 1 + rows.length, Home: e.ctrlKey ? 0 : undefined, End: e.ctrlKey ? rows.length - 1 : undefined }[e.key];
    if (to !== undefined && rows.length) { e.preventDefault(); const n = to % rows.length; setAt(n); list.current?.querySelector(`#found-${n}`)?.scrollIntoView({ block: "nearest" }); }
    // Enter waits for the answer to what is typed now, so that it never opens a result of an earlier word.
    if (e.key === "Enter" && !e.nativeEvent.isComposing) { e.preventDefault(); if (!waiting && mayLeave()) open(rows[at]); }
  };
  return <dialog ref={box} className="finder" aria-label="Search" onCancel={(e) => { e.preventDefault(); onClose(); }} onMouseDown={(e) => { if (e.target === box.current) onClose(); }}>
    <div className="ask-box"><Search size={18} aria-hidden="true" /><input type="text" role="combobox" aria-expanded="true" aria-controls="found" aria-activedescendant={rows.length ? `found-${at}` : undefined} aria-autocomplete="list" aria-label="Search cases, clients, papers and tasks" placeholder="Search cases, clients, papers and tasks" maxLength={100} autoComplete="off" spellCheck={false} autoFocus value={words} onChange={(e) => setWords(e.target.value)} onKeyDown={keys} /><button type="button" onClick={onClose}>Close</button></div>
    <ul ref={list} id="found" role="listbox" aria-label="Results">{rows.map((x, i) => <li key={x.group + x.to} role="presentation">{rows[i - 1]?.group !== x.group && <p aria-hidden="true">{x.group}</p>}<a id={`found-${i}`} role="option" aria-selected={i === at} tabIndex={-1} href={x.to} onMouseMove={() => i !== at && setAt(i)} onClick={(e) => { if (e.ctrlKey || e.metaKey) return; e.preventDefault(); open(x); }}><x.icon size={17} aria-hidden="true" /><span><b>{x.label}</b>{x.note && <small>{x.note}</small>}</span>{i === at && <CornerDownLeft size={15} aria-hidden="true" />}</a></li>)}</ul>
    <p className="said" role="status">{bad || (waiting ? "Searching…" : w.length >= 2 && r && !rows.length ? `Nothing is called “${w}”. To find words inside papers, open the case and use Search.` : w.length === 1 ? "Type one more letter." : "")}</p>
  </dialog>;
}
