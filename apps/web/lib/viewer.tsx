"use client";
import { ChevronLeft, ChevronRight, LoaderCircle } from "lucide-react";
import { useEffect, useRef, useState } from "react";

/** The picture of one page of a file. */
export function Picture({ src, n }: { src: string; n: number }) {
  const [state, setState] = useState<"wait" | "here" | "gone">("wait"), [again, setAgain] = useState(0), img = useRef<HTMLImageElement>(null);
  useEffect(() => { if (img.current?.complete && img.current.naturalWidth) setState("here"); }, []); // it can arrive before the page is ready to notice
  return <div className={`desk ${state}`}>{state === "gone" ? <p>The picture of this page could not be shown.<button onClick={() => { setState("wait"); setAgain(again + 1); }}>Try again</button></p>
    : <img ref={img} src={again ? `${src}?again=${again}` : src} alt={`Page ${n} as it looks in the file`} onLoad={() => setState("here")} onError={() => setState("gone")} />}{state === "wait" && <p role="status"><LoaderCircle size={16} className="spin" aria-hidden="true" />Loading the page</p>}</div>;
}
/** Words the AI could not read stand out, so they are checked first. */
export const marked = (t: string) => t.split(/(\[unclear\])/i).map((x, i) => (i % 2 ? <mark key={i} className="unclear">{x}</mark> : x));
export const blank = (how: string) => how === "scan" || how === "font";
export const Pager = ({ n, pages, off, go }: { n: number; pages: { n: number; how: string }[]; off?: boolean; go: (n: number) => void }) =>
  <div className="tools"><nav className="pager" aria-label="Pages"><button className="icon" aria-label="Previous page" disabled={off || n <= 1} onClick={() => go(n - 1)}><ChevronLeft size={18} /></button>
    <label>Page <select aria-label="Page" disabled={off} value={n} onChange={(e) => go(Number(e.target.value))}>{pages.map((p) => <option key={p.n} value={p.n}>{p.n}{blank(p.how) ? ", not read" : p.how === "ai" ? ", to check" : ""}</option>)}</select> of {pages.length}</label>
    <button className="icon" aria-label="Next page" disabled={off || n >= pages.length} onClick={() => go(n + 1)}><ChevronRight size={18} /></button></nav></div>;
