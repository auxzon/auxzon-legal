"use client";
import { ArrowDown, ArrowUp, Camera, Images, RotateCw, Trash2 } from "lucide-react";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { day, plural, size, useApi } from "@/lib/api";
import { FULL, Shot, shot, toPdf } from "@/lib/scan";
import { hold, api, Empty, Field, Head, Loading, Panel, Problem, useAction, useMe, useTools } from "@/lib/ui";

export default function Scan() {
  const { id } = useParams<{ id: string }>(), me = useMe(), router = useRouter(), { toast, confirm } = useTools(), { data: m, error } = useApi(`/matters/${id}`), [shots, setShots] = useState<Shot[]>([]), [name, setName] = useState(() => `Scan ${day(new Date().toISOString())}`), [now, setNow] = useState(""), a = useAction();
  const camera = useRef<HTMLInputElement>(null), album = useRef<HTMLInputElement>(null), again = useRef<number | null>(null), done = useRef(false), any = shots.length > 0, back = `/cases/${id}`, total = shots.reduce((n, s) => n + s.jpeg.size, 0);
  // The pages exist only on this screen, so leaving it asks first.
  useEffect(() => {
    if (!any) return;
    const leave = (e: BeforeUnloadEvent) => { if (!done.current) e.preventDefault(); };
    const link = (e: MouseEvent) => {
      const l = (e.target as Element).closest?.("a[href]") as HTMLAnchorElement | null; if (!l || l.origin !== location.origin || l.target || l.hash || e.ctrlKey || e.metaKey || done.current) return;
      e.preventDefault(); e.stopPropagation(); drop(l.pathname + l.search);
    };
    hold(true); addEventListener("beforeunload", leave); document.addEventListener("click", link, true); return () => { hold(false); removeEventListener("beforeunload", leave); document.removeEventListener("click", link, true); };
  });
  // The back button of a phone, too: one extra step is kept in the history while there are pages.
  const ask = useRef(() => {});
  useEffect(() => {
    if (!any) return;
    const hold = () => history.pushState(history.state, "", location.href), went = () => { if (!done.current) { hold(); ask.current(); } };
    hold(); addEventListener("popstate", went); return () => removeEventListener("popstate", went);
  }, [any]);
  const drop = (to: string) => (any ? confirm({ title: "Leave without adding these pages?", body: `${plural(shots.length, "page")} will be lost. They are only on this screen.`, action: "Leave", run: async () => { done.current = true; router.push(to); } }) : router.push(to));
  ask.current = () => { if (!document.querySelector("dialog[open]")) drop(back); };
  if (error && !m) return <Problem>{error === "Not found." ? "This case does not exist, or you are not assigned to it." : error}</Problem>;
  if (!m) return <Loading />;
  const take = (files: File[]) => a.run(async () => {
    const at = again.current, got: Shot[] = [], bad: string[] = []; let sum = total - (at === null ? 0 : shots.find((s) => s.id === at)?.jpeg.size ?? 0), full = false; again.current = null;
    try {
      for (const [i, f] of files.entries()) {
        setNow(files.length > 1 ? `Preparing ${i + 1} of ${files.length}` : "Preparing the page");
        let s: Shot; try { s = await shot(f); } catch { bad.push(f.name); continue; }
        if (sum + s.jpeg.size > FULL) { full = true; break; } sum += s.jpeg.size; got.push(s);
      }
    } finally { setNow(""); for (const x of [camera, album]) if (x.current) x.current.value = ""; }
    setShots((old) => { const i = at === null ? -1 : old.findIndex((s) => s.id === at); return i < 0 ? [...old, ...got] : got.length ? [...old.slice(0, i), ...got, ...old.slice(i + 1)] : old; });
    if (full) throw new Error("This document is full. Add these pages to the case, then scan the rest as another document.");
    if (bad.length) throw new Error(`Could not open ${bad.join(", ")}. Take the photo again, or save it as JPEG.`);
  });
  const open = (from: typeof camera, replace: number | null = null) => { again.current = replace; from.current?.click(); };
  const move = (i: number, by: number) => setShots((old) => { const l = [...old], [x] = l.splice(i, 1); l.splice(i + by, 0, x!); return l; });
  const save = () => a.run(async () => {
    const clean = name.replace(/[\u0000-\u001f\u007f/\\]/g, " ").trim().slice(0, 150); if (!clean) throw new Error("Give the document a name.");
    setNow("Adding to the case");
    try { const b = new FormData(); b.set("file", await toPdf(shots, clean)); await api(`/matters/${id}/documents`, "POST", b); } finally { setNow(""); }
    done.current = true; toast(`Added with ${plural(shots.length, "page")}`); router.push(back);
  });
  const buttons = <><button className={any ? undefined : "primary"} disabled={a.busy} onClick={() => open(camera)}><Camera size={17} />{any ? "Next page" : "Take a photo"}</button><button disabled={a.busy} onClick={() => open(album)}><Images size={17} />Choose photos</button></>;
  return <><Head title="Scan pages" crumbs={[["/cases", "Cases"], [back, m.title]]} sub="Photos of paper pages, joined into one document" />
    <input ref={camera} type="file" hidden accept="image/*" capture="environment" aria-label="Take a photo" onChange={(e) => e.target.files?.length && take([...e.target.files])} />
    <input ref={album} type="file" hidden multiple accept="image/*" aria-label="Choose photos" onChange={(e) => e.target.files?.length && take([...e.target.files])} />
    {m.sample || me.supportUntil ? <p className="note plain">{m.sample ? "The sample case takes no papers. Create your own case to scan into it." : "Support can look at this case, but add nothing to it."}</p> : <div className="narrow">
      <Panel title={any ? plural(shots.length, "page") : undefined} note={any ? `${size(total)} of ${size(FULL)}` : undefined} flush={any}>{any ? <ul className="shots">{shots.map((s, i) => <li key={s.id}>
        <span className="shot"><img src={s.small} alt={`Page ${i + 1}`} style={{ transform: `rotate(${s.turn}deg)` }} /></span>
        <span className="which"><b>Page {i + 1}</b><span className="shot-keys">
          <button className="icon" disabled={a.busy} aria-label={`Turn page ${i + 1}`} title="Turn" onClick={() => setShots((l) => l.map((x) => (x.id === s.id ? { ...x, turn: ((x.turn + 90) % 360) as Shot["turn"] } : x)))}><RotateCw size={18} /></button>
          <button className="icon" disabled={a.busy || !i} aria-label={`Move page ${i + 1} up`} title="Move up" onClick={() => move(i, -1)}><ArrowUp size={18} /></button>
          <button className="icon" disabled={a.busy || i === shots.length - 1} aria-label={`Move page ${i + 1} down`} title="Move down" onClick={() => move(i, 1)}><ArrowDown size={18} /></button>
          <button className="icon" disabled={a.busy} aria-label={`Take page ${i + 1} again`} title="Take again" onClick={() => open(camera, s.id)}><Camera size={18} /></button>
          <button className="icon" disabled={a.busy} aria-label={`Remove page ${i + 1}`} title="Remove" onClick={() => setShots((l) => l.filter((x) => x.id !== s.id))}><Trash2 size={18} /></button></span></span></li>)}</ul>
        : <Empty as="h2" icon={Camera} title="No pages yet"><p>Lay the page flat in good light, and fill the picture with it. The photos stay on this screen until you add them to the case.</p><div className="pick">{buttons}</div></Empty>}</Panel>
      {(now || a.note) && <div className="said">{now && <p role="status">{now}</p>}{a.note}</div>}
      {any && <><div className="pick">{buttons}</div><Panel title="Add to the case"><Field label="Name of the document" value={name} maxLength={150} onChange={(e) => setName(e.target.value)} />
        <p className="soft key">Check that every page is sharp and complete before you put the paper away.</p></Panel></>}
      {any && <div className="savebar"><button disabled={a.busy} onClick={() => drop(back)}>Cancel</button><button className="primary" disabled={a.busy} onClick={save}>Add {plural(shots.length, "page")}</button></div>}
    </div>}
  </>;
}
