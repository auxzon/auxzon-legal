"use client";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { day, readState, useApi, working } from "@/lib/api";
import { api, Confirm, useAction, useMe } from "@/lib/ui";

const HOW: Record<string, string> = {
  file: "Text from the file itself.", ai: "Read by AI. Compare it with the page before relying on it.",
  scan: "This page is a picture and has not been read.", font: "This page uses an old font that turns into wrong letters, so its text cannot be used. AI can read it from the picture.",
};
export default function Page() { return <Suspense><Paper /></Suspense>; }
function Paper() {
  const { id, doc } = useParams<{ id: string; doc: string }>(), me = useMe(), router = useRouter(), base = `/matters/${id}/documents/${doc}`;
  const { data: d, error, reload } = useApi(base), a = useAction(), lawyer = ["partner", "senior", "junior"].includes(me.role), busy = working(d?.job);
  const n = Math.min(Math.max(1, Number(useSearchParams().get("page")) || 1), d?.pages.length || 1), here = d?.pages[n - 1];
  useEffect(() => { if (!busy) return; const t = setInterval(reload, 2000); return () => clearInterval(t); }, [busy, reload]);
  if (error) return <p className="error" role="alert">{error === "Not found." ? "This document does not exist, or you are not assigned to its case." : error}</p>;
  if (!d) return <p className="soft">Loading…</p>;
  const go = (p: number) => router.replace(`/cases/${id}/documents/${doc}?page=${p}`, { scroll: false }), picture = d.mime === "application/pdf" || d.mime.startsWith("image/");
  const read = (pages?: number[]) => api(base + "/read", "POST", pages ? { pages } : {}).then(reload);
  const unread = d.pages.filter((p: any) => p.how === "scan" || p.how === "font").length, ai = d.ai && d.ai_allowed && !d.no_ai && lawyer && picture;
  return <>
    <p><Link href={`/cases/${id}`}>Back to the case</Link></p>
    <div className="head"><div><h1>{d.title}</h1><p className="soft" role="status">{readState({ pages: d.pages.length, unread, job: d.job })}{d.do_not_quote && <span className="tag">Do not quote</span>}{d.no_ai && <span className="tag">Keep from AI</span>}</p></div>
      <div className="acts">{ai && unread > 0 && <button disabled={busy || a.busy} onClick={() => a.run(() => read())}>Read {unread} page{unread > 1 && "s"} with AI</button>}<a className="button" href={`/api${base}/file`}>Download</a></div></div>
    {a.note}
    {!d.pages.length && !busy && <button onClick={() => a.run(() => api(base + "/retry", "POST").then(reload))}>Try reading it again</button>}
    {here && <>
      <nav className="pager" aria-label="Pages"><button disabled={n <= 1} onClick={() => go(n - 1)}>Previous</button>
        <label>Page <select value={n} onChange={(e) => go(Number(e.target.value))}>{d.pages.map((p: any) => <option key={p.n} value={p.n}>{p.n}{p.how === "scan" || p.how === "font" ? ", not read" : ""}</option>)}</select> of {d.pages.length}</label>
        <button disabled={n >= d.pages.length} onClick={() => go(n + 1)}>Next</button></nav>
      <div className={picture ? "sheet" : ""}>
        {picture && <img key={n} src={`/api${base}/pages/${n}/picture`} alt={`Page ${n} as it looks in the file`} />}
        <Text key={`${n}-${here.how}`} base={base} n={n} edit={lawyer} again={ai && !busy && !["scan", "font"].includes(here.how) ? () => read([n]) : undefined} done={reload} />
      </div>
    </>}
  </>;
}

function Text({ base, n, edit, again, done }: { base: string; n: number; edit: boolean; again?: () => Promise<unknown>; done: () => Promise<unknown> }) {
  const { data: p, error, reload } = useApi(`${base}/pages/${n}`), [draft, setDraft] = useState<string | null>(null), [old, setOld] = useState(false), a = useAction();
  if (error) return <p className="error" role="alert">{error}</p>;
  if (!p) return <p className="soft">Loading…</p>;
  const unread = p.how === "scan" || p.how === "font";
  const save = () => a.run(async () => { await api(`${base}/pages/${n}`, "PATCH", { text: draft }); setDraft(null); await reload(); await done(); });
  return <section aria-label={`Text of page ${n}`}>
    <p className={p.how === "ai" || unread ? "note" : "soft"}>{p.how === "person" ? `Checked by ${p.by} on ${day(p.at)}.` : HOW[p.how]}</p>
    {draft !== null ? <><textarea aria-label={`Text of page ${n}`} rows={22} maxLength={100000} value={draft} onChange={(e) => setDraft(e.target.value)} />{a.note}<div className="acts"><button className="go" disabled={a.busy} onClick={save}>{a.busy ? "Please wait…" : "Save as checked"}</button><button onClick={() => setDraft(null)}>Cancel</button></div></>
      : <>{(!unread || p.text) && (p.text ? <div className="text">{old ? p.before : p.text}</div> : <p className="soft">Nothing is written on this page.</p>)}{a.note}
        <div className="acts">{edit && !old && <button onClick={() => setDraft(p.text)}>{unread ? "Type it in" : p.how === "ai" ? "Check or correct" : "Correct"}</button>}
          {p.before !== null && <button onClick={() => setOld(!old)}>{old ? "Show the checked text" : "Show the text before correction"}</button>}
          {again && !old && <Confirm label={p.how === "ai" ? "Read again with AI" : "Read this page with AI"} ask="Replace this text with a new AI reading?" act={again} />}</div></>}
  </section>;
}
