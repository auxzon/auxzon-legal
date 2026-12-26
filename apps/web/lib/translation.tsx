"use client";
import { Check, Download, Languages, RotateCcw, Sparkles, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { day, plural, useApi, working } from "./api";
import { api, Badge, Empty, Loading, Menu, Panel, Problem, useAction, useMe, useTools, useUnsaved } from "./ui";
import { marked, Pager, Picture } from "./viewer";

export const TONGUE: Record<string, string> = { en: "English", ml: "Malayalam" };
type State = "unread" | "blank" | "none" | "stale" | "checked" | "look" | "new";
interface Made { lang: string; by: string; at: string; pages: { n: number; state: State }[] }
interface One { n: number; unread: boolean; from: string; text: string | null; same: boolean; stale: boolean; faults: { missing: string[]; added: string[]; unclear: boolean; short: boolean; terms: { en: string; ml: string }[] } | null; byAi: boolean; rev: number; checker: string | null; checkedAt: string | null }

/** A paper in the other language, page by page beside the original. */
export function Translation({ id, doc, picture, off, onEdit }: { id: string; doc: string; picture: boolean; off: string; onEdit: (on: boolean) => void }) {
  const me = useMe(), router = useRouter(), q = useSearchParams(), { toast, confirm } = useTools(), a = useAction(), at = `/matters/${id}/documents/${doc}/translations`, { data, error, reload } = useApi<{ made: Made[]; job: any; suggest: string; ready: boolean }>(at), busy = working(data?.job), lawyer = !me.supportUntil && ["partner", "senior", "junior"].includes(me.role), [ask, setAsk] = useState<string | null>(null), [editing, setEditing] = useState(false), done = data?.job?.done ?? 0;
  useEffect(() => { if (!busy) return; const t = setInterval(reload, 2000); return () => clearInterval(t); }, [busy, reload]);
  if (error && !data) return <Problem>{error}</Problem>;
  if (!data) return <Loading rows={4} />;
  const chosen = q.get("lang"), lang = chosen && TONGUE[chosen] ? chosen : data.made.some((m) => m.lang === data.suggest) ? data.suggest : data.made[0]?.lang ?? data.suggest, made = data.made.find((m) => m.lang === lang), to = TONGUE[lang]!, base = `${at}/${lang}`;
  const turn = (l: string, p: number) => router.replace(`/cases/${id}/documents/${doc}?view=translation&lang=${l}&page=${p}`, { scroll: false });
  const run = (pages?: number[]) => api(at, "POST", { lang, ...(pages && { pages }) }).then(reload), edit = (on: boolean) => { setEditing(on); onEdit(on); };
  const mine = busy && data.job.lang === lang, notes = <>{busy && <p className="note info" role="status">{mine ? `AI is translating${data.job.total ? `: ${data.job.done} of ${plural(data.job.total, "page")} done` : ""}. ` : `AI is translating this paper into ${TONGUE[data.job.lang]}. `}You can leave this page.</p>}{!busy && data.job?.lang === lang && data.job.message && <p className="note warnish">{data.job.message}</p>}{a.note}</>;
  const some = !!made?.pages.some((p) => !["unread", "blank", "none"].includes(p.state)), pick = <div className="bar"><div className="seg" role="group" aria-label="Translate into">{Object.entries(TONGUE).map(([k, l]) => <button key={k} aria-pressed={k === lang} disabled={editing} onClick={() => turn(k, 1)}>In {l}</button>)}</div>
    {made && some && <div className="acts">{me.mayDownload && <Menu label="Download translation" look="button" trigger={<><Download size={16} />Download translation</>} items={[{ label: "Word file", href: `/api${base}/file` }, { label: "PDF", href: `/api${base}/file?as=pdf` }]} />}
      {lawyer && !busy && <Menu label="Actions for this translation" items={[{ label: "Delete this translation", icon: Trash2, danger: true, run: () => confirm({ title: `Delete the ${to} translation?`, body: "All its pages and corrections go. The paper itself stays as it is.", action: "Delete", run: async () => { await api(base, "DELETE"); await reload(); toast("Translation deleted"); } }) }]} />}</div>}</div>;
  if (!made || (busy && mine && !some)) return <>{pick}{notes}<Panel title="Translation" flush><Empty icon={Languages} title={mine ? "The first pages come in a minute" : `Not translated into ${to} yet`}><p>AI translates each page. You then compare it with the original, which stays as it is. This is an unofficial translation, for reading.</p>
    {!mine && (off || !lawyer ? <p className="soft">{off || "An advocate on the case can ask for it."}</p> : <button className="ai" disabled={busy || a.busy} onClick={() => a.run(() => run())}><Sparkles size={16} />Translate into {to}</button>)}</Empty></Panel></>;
  const n = Math.min(Math.max(1, Math.trunc(Number(q.get("page"))) || 1), made.pages.length), of = (...s: State[]) => made.pages.filter((p) => s.includes(p.state)), left = of("none"), old = of("stale"), look = of("look"), read = made.pages.filter((p) => p.state !== "unread" && p.state !== "blank"), jump = (l: typeof left) => l.slice(0, 12).map((p, i) => <span key={p.n}>{i > 0 && ", "}<button className="link" disabled={editing} onClick={() => turn(lang, p.n)}>{p.n}</button></span>);
  return <>{pick}{notes}
    <div className="note plain unofficial"><div><p><b>Unofficial translation.</b> For reading only. It is not certified, and it is never used as a source for answers, chronologies or drafts.</p>
      <p>{of("checked").length} of {plural(read.length, "page")} checked{!!look.length && <>. Look closely at page {jump(look)}</>}{!!old.length && <>. Original changed on page {jump(old)}</>}{!!left.length && <>. Not translated: page {jump(left)}</>}.</p></div>
      {lawyer && !off && !busy && left.length > 0 && <button className="ai" disabled={a.busy || editing} onClick={() => a.run(() => run())}><Sparkles size={16} />Translate the rest</button>}</div>
    <div className="viewer both"><Pager n={n} off={editing} go={(p) => turn(lang, p)} pages={made.pages.map((p) => ({ n: p.n, how: p.state === "unread" ? "scan" : p.state === "checked" || p.state === "blank" ? "file" : "ai" }))} />
      <Two key={`${lang}-${n}-${mine ? done : "x"}`} src={picture ? `/api/matters/${id}/documents/${doc}/pages/${n}/picture` : null} base={base} n={n} to={to} edit={lawyer} again={lawyer && !off && !busy ? () => run([n]) : undefined} done={reload} onEdit={edit} /></div></>;
}

function Two({ src, base, n, to, edit, again, done, onEdit }: { src: string | null; base: string; n: number; to: string; edit: boolean; again?: () => Promise<unknown>; done: () => Promise<unknown>; onEdit: (on: boolean) => void }) {
  const { data: p, error, reload } = useApi<One>(`${base}/pages/${n}`), { toast, confirm } = useTools(), a = useAction(), [draft, setDraft] = useState<string | null>(null), [pic, setPic] = useState(false), f = p?.faults;
  useUnsaved(draft !== null && draft !== p?.text); useEffect(() => { onEdit(draft !== null); return () => onEdit(false); }, [draft !== null]);
  if (error && !p) return <Problem>{error}</Problem>;
  if (!p) return <section className="words"><Loading rows={4} /></section>;
  const save = (text?: string) => a.run(async () => { await api(`${base}/pages/${n}`, "PATCH", { rev: p.rev, ...(text !== undefined && { text }) }); setDraft(null); await reload(); await done(); toast(`Page ${n} saved as checked`); });
  const say = !f ? [] : [f.missing.length && `In the original but not here: ${f.missing.join(", ")}`, f.added.length && `Here but not in the original: ${f.added.join(", ")}`, f.unclear && "The original has words that could not be read. The translation does not show all of them", f.short && "The translation is much shorter than the original", ...f.terms.map((t) => `Your office’s word is not used: ${t.ml} = ${t.en}`)].filter(Boolean) as string[];
  const checked = p.checker && !p.stale;
  return <><section className="words" aria-label={`Original of page ${n}`}><div className="how"><Badge>Original</Badge>{src && <button className="link" onClick={() => setPic(!pic)}>{pic ? "Show its text" : "Show the page itself"}</button>}</div>
    {pic && src ? <Picture src={src} n={n} /> : p.from.trim() ? <div className="text">{marked(p.from)}</div> : <p className="text soft">{p.unread ? "This page has not been read yet. Read it on the Pages tab first." : "Nothing is written on this page."}</p>}</section>
    <section className="words" aria-label={`Translation of page ${n}`}>
      <div className="how">{p.text === null ? <Badge>{to}</Badge> : <><Badge tone={p.stale ? "warn" : checked ? "good" : say.length ? "warn" : "info"}>{p.stale ? "Original changed" : checked ? "Checked" : say.length ? "Look closely" : "To check"}</Badge><span>{p.stale ? "The text of this page was changed after it was translated." : checked ? `Checked by ${p.checker} on ${day(p.checkedAt!)}.` : p.same ? `This page was already in ${to}, so it was not sent to AI.` : "Translated by AI. Compare it with the original."}</span></>}</div>
      {!!say.length && !checked && draft === null && <div className="note warnish"><ul>{say.map((s) => <li key={s}>{s}.</li>)}</ul></div>}
      {draft !== null ? <textarea aria-label={`Translation of page ${n}`} maxLength={100000} value={draft} autoFocus onChange={(e) => setDraft(e.target.value)} /> : p.text === null ? <p className="text soft">{p.from.trim() ? "This page is not translated yet." : "There is nothing to translate."}</p> : <div className="text">{marked(p.text)}</div>}
      {a.note}
      <div className="foot">{draft !== null ? <><button onClick={() => setDraft(null)}>Cancel</button><button className="primary" disabled={a.busy || !draft.trim()} onClick={() => save(draft)}>{a.busy ? "Please wait…" : "Save as checked"}</button></> : <>
        {again && p.from.trim() && (p.text === null ? <button className="ai" disabled={a.busy} onClick={() => a.run(again)}><Sparkles size={16} />Translate this page</button> : !p.same && <button disabled={a.busy} onClick={() => confirm({ title: "Translate this page again?", body: "The text shown now, with any corrections, is replaced. You will need to check it again.", action: "Translate again", safe: true, run: again })}><RotateCcw size={15} />Translate again</button>)}
        {edit && p.text !== null && <><button onClick={() => setDraft(p.text)}>Correct</button>{!checked && <button className="primary" disabled={a.busy} onClick={() => save()}><Check size={16} />I have checked this page</button>}</>}</>}</div>
      {edit && p.text !== null && draft === null && <p className="soft more-words">Does your office use other words? <Link href="/knowledge/terms">Add them to your list</Link></p>}
    </section></>;
}
