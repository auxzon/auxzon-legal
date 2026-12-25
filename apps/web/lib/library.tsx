"use client";
import { BookMarked } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import type { Job, Tone } from "./api";
import { api, Badge, Dialog, Field, Form, Select, Switch } from "./ui";

export interface Book { id: string; kind: "judgment" | "act"; title: string; court: string; date: string; citation: string; subject: string; source: string; from: string; to: string; later: string; filename: string; by: string; mine: boolean; at: string; rev: number; checker: string | null; checkedAt: string | null; mime: string; size: number; pages: number; unread: number; job: Job | null }
export const COURTS = ["Supreme Court of India", "High Court of Kerala"];
/** A date as it was typed, without moving it to another day in another time zone. */
export const onDay = (d: string) => (d ? new Date(d + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : "");
export const force = (x: Pick<Book, "from" | "to">) => (x.from && x.to ? `${onDay(x.from)} to ${onDay(x.to)}` : x.from ? `From ${onDay(x.from)}` : x.to ? `Until ${onDay(x.to)}` : "");

/** Adds a file, or changes its details. A partner or senior advocate checks it next. */
export function BookDialog({ old, onClose }: { old?: Book; onClose: (id?: string) => void }) {
  const [kind, setKind] = useState<string>(old?.kind ?? "judgment"), [sure, setSure] = useState(false), law = kind === "act";
  return <Dialog title={old ? "Edit details" : "Add to the library"} onClose={() => onClose()}><Form label={old ? "Save" : "Add"} onCancel={() => onClose()} submit={async (v) => {
    if (old) { await api(`/library/${old.id}`, "PATCH", { ...v, kind, rev: old.rev }); return onClose(old.id); }
    const f = new FormData(), file = (document.querySelector("dialog[open] input[type=file]") as HTMLInputElement).files?.[0]; if (!file) throw new Error("Choose a file."); if (file.size > 25 * 1024 * 1024) throw new Error("This file is larger than 25 MB.");
    for (const [k, x] of Object.entries({ ...v, kind, published: String(sure) })) if (k !== "file") f.set(k, x as string); f.set("file", file); onClose((await api("/library", "POST", f)).id);
  }}>
    {!old && <Field label="File" name="file" type="file" accept=".pdf,.docx,.txt,image/jpeg,image/png,image/webp" hint="PDF, Word, text or a picture, up to 25 MB." />}
    <div className="two"><Select label="Kind" value={kind} onChange={(e) => setKind(e.target.value)}><option value="judgment">Judgment</option><option value="act">Act or rules</option></Select>
      <Field label="Citation" name="citation" optional maxLength={500} defaultValue={old?.citation} placeholder={law ? "Act 36 of 1963" : "2019 (3) KLT 456"} hint={law ? undefined : "Put a semicolon between two citations."} /></div>
    <Field label={law ? "Name of the Act" : "Names of the parties"} name="title" minLength={3} maxLength={300} defaultValue={old?.title} placeholder={law ? undefined : "Appellant v. Respondent"} />
    {law ? <div className="two"><Field label="In force from" name="from" type="date" optional defaultValue={old?.from} /><Field label="In force until" name="to" type="date" optional defaultValue={old?.to} /></div>
      : <div className="two"><Field label="Court" name="court" maxLength={200} list="courts" defaultValue={old?.court} /><Field label="Date of the judgment" name="date" type="date" defaultValue={old?.date} /></div>}
    <datalist id="courts">{COURTS.map((c) => <option key={c}>{c}</option>)}</datalist>
    <Field label="Subject" name="subject" optional maxLength={500} defaultValue={old?.subject} placeholder="For example: specific performance, readiness" />
    <Field label="Where the file is from" name="source" minLength={5} maxLength={500} defaultValue={old?.source} hint="For example the court’s website. Check the terms of a paid service before you add its copy or headnotes." />
    <Field label="What happened later" name="later" optional maxLength={500} defaultValue={old?.later} hint={law ? "For example: section 10 was changed in 2018." : "For example: overruled by a larger bench. It is shown wherever this judgment is used."} />
    {!old && <Switch label="This is a published judgment or Act" hint="It is not a client’s paper. Everyone in the firm can read it once it is checked, and its pages can be sent to the outside AI service." checked={sure} onChange={setSure} />}</Form></Dialog>;
}

export type State = "same" | "name" | "differs" | "other";
export interface Match { cite: string; state: State | null; id?: string; title?: string; line?: string; later?: string; checked?: boolean; unread?: number; quotes?: { words: string; page: number | null }[] }
/** Many places on one screen ask at the same moment, so they are asked together. */
let waiting: { cite: string; text?: string; ok: (m: Match) => void; no: (e: unknown) => void }[] = [];
const ask = (cite: string, text?: string) => new Promise<Match>((ok, no) => {
  if (!waiting.length) setTimeout(async () => {
    const all = waiting; waiting = [];
    for (let i = 0; i < all.length; i += 100) { const some = all.slice(i, i + 100); try { const r = await api<Match[]>("/library/match", "POST", { cites: some.map(({ cite, text }) => ({ cite: cite.slice(0, 600), text: text?.slice(0, 20_000) })) }); some.forEach((x, n) => x.ok(r[n]!)); } catch (e) { some.forEach((x) => x.no(e)); } }
  }, 30);
  waiting.push({ cite, text, ok, no });
});
export function useMatches(list: { cite: string; text?: string }[]) {
  const [got, setGot] = useState<Match[] | null>(null), key = JSON.stringify(list);
  useEffect(() => { let on = true; setGot(null); if (list.length) Promise.all(list.map((x) => ask(x.cite, x.text))).then((r) => on && setGot(r), () => {}); return () => { on = false; }; }, [key]);
  return got;
}
/** The line about a judgment without the firm's own note, which is shown apart from it as a warning. */
export const about = (x: { line?: string; later?: string }) => (x.later ? (x.line ?? "").replace(`Note by the firm: ${x.later}`, "").replace(/\. $/, "") : x.line ?? "");
/** What the library has under this name or citation. It never says that a judgment is verified. */
export function InLibrary({ m }: { m: Match }) {
  if (!m.state) return <span className="inlib">Not in the library.</span>;
  const [say, tone] = ({ same: ["In the library", ""], name: ["The library has a judgment with this name", ""], differs: ["The library has this name with another citation", "bad-line"], other: ["The library has this citation under another name", "bad-line"] } as const)[m.state];
  return <span className="inlib"><BookMarked size={14} aria-hidden="true" /><span><span className={tone}>{say}:</span> <Link href={`/library/${m.id}`}>{m.title}</Link>{about(m) && `, ${about(m)}`}{!m.checked && ". Nobody has checked this file yet"}.{m.later && <b className="bad-line"> Note by the firm: {m.later}</b>}</span></span>;
}
export function Held({ cites }: { cites: string[] }) { const got = useMatches(cites.map((cite) => ({ cite }))); return got && <>{got.map((m, i) => <span key={i} className="soft held">{got.length > 1 && `${m.cite}: `}<InLibrary m={m} /></span>)}</>; }

export const checkedTag = (x: Pick<Book, "checker" | "pages" | "unread" | "job">): [Tone, string] => (x.job?.status === "queued" || x.job?.status === "running" ? ["info", "Reading"] : !x.pages ? ["bad", "Could not read"] : x.checker ? ["good", "Checked"] : ["warn", "To check"]);
export const Checked = ({ x }: { x: Book }) => { const [tone, label] = checkedTag(x); return <Badge tone={tone} busy={tone === "info"}>{label}</Badge>; };
