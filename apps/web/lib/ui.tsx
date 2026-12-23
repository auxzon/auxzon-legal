"use client";
import { ChevronDown, Ellipsis, LoaderCircle, X } from "lucide-react";
import Link from "next/link";
import { ComponentType, createContext, FormEvent, Fragment, ReactNode, useContext, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { api, Tone, User } from "./api";

export const Me = createContext<User | null>(null);
export const useMe = () => useContext(Me)!;
export interface Ask { title: string; body: ReactNode; action: string; safe?: boolean; run: () => Promise<unknown> }
/** From the frame around every page: a short message that goes away, and a question before something serious. */
export const Tools = createContext<{ toast: (m: string) => void; confirm: (a: Ask) => void }>({ toast: () => {}, confirm: () => {} });
export const useTools = () => useContext(Tools);

export const Mark = ({ size = 28 }: { size?: number }) => <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true"><rect width="32" height="32" rx="7" fill="#4d5fd6" /><path d="M9 7h10l5 5v13H9z" fill="#fff" /><path d="M19 7v5h5" fill="#b9c2f5" /><path d="M12 16h9M12 20h9" stroke="#2f3fae" strokeWidth="2" /></svg>;

/** Title, facts and actions at the top of a page. */
export function Head({ title, crumbs, tags, sub, children }: { title: string; crumbs?: [string, string][]; tags?: ReactNode; sub?: ReactNode; children?: ReactNode }) {
  useEffect(() => { document.title = `${title} | Auxzon Legal`; }, [title]);
  return <header className="head">
    <div>{crumbs && <nav className="crumbs" aria-label="Where you are">{crumbs.map(([href, label], i) => <Fragment key={href}>{i > 0 && <span aria-hidden="true">/</span>}<Link href={href}>{label}</Link></Fragment>)}</nav>}
      <h1>{title}{tags && <span className="tags">{tags}</span>}</h1>{sub && <p className="sub">{sub}</p>}</div>
    {children && <div className="acts">{children}</div>}
  </header>;
}
export const Badge = ({ tone = "plain", busy, children }: { tone?: Tone; busy?: boolean; children: ReactNode }) => <span className={`badge ${tone}`}>{busy && <LoaderCircle size={13} className="spin" aria-hidden="true" />}{children}</span>;
export function Avatar({ name, off }: { name: string; off?: boolean }) {
  const w = name.trim().split(/\s+/), first = (s?: string) => (s ? [...s][0]! : "");
  return <span className={off ? "avatar off" : "avatar"} aria-hidden="true">{(first(w[0]) + (w.length > 1 ? first(w.at(-1)) : "")).toUpperCase()}</span>;
}
export const Panel = ({ title, note, action, children, flush }: { title?: ReactNode; note?: ReactNode; action?: ReactNode; children: ReactNode; flush?: boolean }) =>
  <section className={flush ? "panel flush" : "panel"}>{title && <header><div><h2>{title}</h2>{note && <p className="soft">{note}</p>}</div>{action}</header>}<div className="body">{children}</div></section>;
export const Empty = ({ icon: Icon, title, children }: { icon: ComponentType<{ size?: number; strokeWidth?: number }>; title: string; children?: ReactNode }) =>
  <div className="empty"><Icon size={28} strokeWidth={1.5} /><h3>{title}</h3>{children && <div className="soft">{children}</div>}</div>;
export const Loading = ({ rows = 5 }: { rows?: number }) => <div className="loading" role="status" aria-label="Loading">{Array.from({ length: rows }, (_, i) => <i key={i} />)}</div>;
export const Problem = ({ children }: { children: ReactNode }) => <p className="error" role="alert">{children}</p>;

/** Runs one action at a time and shows its error beside the control that caused it. */
export function useAction() {
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const run = async (fn: () => Promise<unknown>) => { if (busy) return; setBusy(true); setError(""); try { await fn(); } catch (e: any) { setError(e.message); } finally { setBusy(false); } };
  return { busy, run, note: error ? <Problem>{error}</Problem> : null };
}
export function Form({ submit, label, children, onDone, onCancel }: { submit: (v: Record<string, string>) => Promise<unknown>; label: string; children: ReactNode; onDone?: () => void; onCancel?: () => void }) {
  const a = useAction();
  const go = (e: FormEvent<HTMLFormElement>) => { e.preventDefault(); const f = e.currentTarget, v = Object.fromEntries(new FormData(f)) as Record<string, string>; a.run(async () => { await submit(v); onDone?.(); }); };
  return <form onSubmit={go}><div className="fields">{children}{a.note}</div><div className="foot">{onCancel && <button type="button" onClick={onCancel}>Cancel</button>}<button className="primary" disabled={a.busy}>{a.busy ? "Please wait…" : label}</button></div></form>;
}
export const Field = ({ label, hint, optional, wide, ...p }: { label: string; hint?: string; optional?: boolean; wide?: boolean } & React.InputHTMLAttributes<HTMLInputElement>) =>
  <label className={wide ? "field wide" : "field"}><span>{label}{optional && <em> (optional)</em>}</span><input required={!optional} {...p} />{hint && <small>{hint}</small>}</label>;
export const Select = ({ label, children, ...p }: { label: string; children: ReactNode } & React.SelectHTMLAttributes<HTMLSelectElement>) =>
  <label className="field"><span>{label}</span><span className="select"><select {...p}>{children}</select><ChevronDown size={16} aria-hidden="true" /></span></label>;
export const Switch = ({ label, hint, checked, disabled, onChange }: { label: string; hint?: ReactNode; checked: boolean; disabled?: boolean; onChange: (v: boolean) => void }) =>
  <label className="switch"><input type="checkbox" role="switch" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} /><span>{label}{hint && <small>{hint}</small>}</span></label>;

/** A real dialog: focus stays inside, Escape closes it, and focus returns to where it was. */
export function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null), id = useId();
  useEffect(() => { const d = ref.current!; if (!d.open) d.showModal(); return () => d.close(); }, []);
  return <dialog ref={ref} aria-labelledby={id} onCancel={(e) => { e.preventDefault(); onClose(); }} onMouseDown={(e) => { if (e.target === ref.current) onClose(); }}>
    <div className="sheet"><header><h2 id={id}>{title}</h2><button type="button" className="icon" aria-label="Close" onClick={onClose}><X size={18} /></button></header>{children}</div>
  </dialog>;
}
export function Confirm({ ask, onClose }: { ask: Ask; onClose: () => void }) {
  const a = useAction();
  return <Dialog title={ask.title} onClose={onClose}><div className="fields"><div>{ask.body}</div>{a.note}</div>
    <div className="foot"><button autoFocus onClick={onClose}>Cancel</button><button className={ask.safe ? "primary" : "danger"} disabled={a.busy} onClick={() => a.run(async () => { await ask.run(); onClose(); })}>{a.busy ? "Please wait…" : ask.action}</button></div></Dialog>;
}

export interface Item { label: string; icon?: ComponentType<{ size?: number }>; run?: () => void; href?: string; checked?: boolean; danger?: boolean }
/** The three-dot menu at the end of a row. Arrow keys move, Escape closes. */
export function Menu({ label, items }: { label: string; items: Item[] }) {
  const [at, setAt] = useState<{ top: number; right: number } | null>(null), btn = useRef<HTMLButtonElement>(null), box = useRef<HTMLDivElement>(null);
  const close = (focus = true) => { setAt(null); if (focus) btn.current?.focus(); };
  useLayoutEffect(() => {
    if (!at) return;
    const b = box.current!, over = b.getBoundingClientRect().bottom - innerHeight;
    if (over > 0) b.style.top = `${btn.current!.getBoundingClientRect().top - b.offsetHeight - 4}px`; // no room below: open upwards
    b.querySelector<HTMLElement>("[role^=menuitem]")?.focus({ preventScroll: true });
    const out = (e: Event) => { if (!b.contains(e.target as Node) && !btn.current!.contains(e.target as Node)) close(false); }, gone = () => close(false);
    document.addEventListener("pointerdown", out); addEventListener("scroll", gone, true); addEventListener("resize", gone);
    return () => { document.removeEventListener("pointerdown", out); removeEventListener("scroll", gone, true); removeEventListener("resize", gone); };
  }, [at]);
  const keys = (e: React.KeyboardEvent) => {
    if (e.key === "Escape" || e.key === "Tab") { if (e.key === "Escape") e.preventDefault(); close(); return; }
    const all = [...box.current!.querySelectorAll<HTMLElement>("[role^=menuitem]")], i = all.indexOf(document.activeElement as HTMLElement), to = { ArrowDown: i + 1, ArrowUp: i - 1 + all.length, Home: 0, End: all.length - 1 }[e.key];
    if (to !== undefined) { e.preventDefault(); all[to % all.length]!.focus(); }
  };
  return <>
    <button ref={btn} type="button" className="icon" aria-label={label} aria-haspopup="menu" aria-expanded={!!at} onClick={() => { if (at) return close(); const r = btn.current!.getBoundingClientRect(); setAt({ top: r.bottom + 4, right: document.documentElement.clientWidth - r.right }); }}><Ellipsis size={18} /></button>
    {at && <div ref={box} className="menu" role="menu" aria-label={label} style={at} onKeyDown={keys}>{items.map(({ label, icon: Icon, run, href, checked, danger }) => {
      const inside = <>{Icon && <Icon size={16} />}<span>{label}</span></>;
      return href ? <a key={label} role="menuitem" tabIndex={-1} href={href} onClick={() => close()}>{inside}</a>
        : <button key={label} type="button" tabIndex={-1} role={checked === undefined ? "menuitem" : "menuitemcheckbox"} aria-checked={checked} className={danger ? "red" : ""} onClick={() => { close(); run!(); }}>{inside}</button>;
    })}</div>}
  </>;
}

/** The token arrives after # in an emailed link. It is taken out of the address bar as soon as it is read. */
export function useLinkToken() {
  const [t, setT] = useState<string | null>(null);
  useEffect(() => { const h = location.hash.slice(1); if (h) { setT(h); history.replaceState(null, "", location.pathname); } else setT((v) => v ?? ""); }, []);
  return t;
}

/** Sign-in, sign-up and links from emails. */
export function Card({ title, children }: { title: string; children: ReactNode }) {
  useEffect(() => { document.title = `${title} | Auxzon Legal`; }, [title]);
  return <div className="gate">
    <aside><p className="brand"><Mark size={32} />Auxzon Legal</p>
      <div><h2>Every case paper, readable and in one place.</h2><p>English and Malayalam, typed or scanned. The page and its text stay side by side, so you can check one against the other.</p></div>
      <Art /></aside>
    <main><div className="card"><p className="brand small"><Mark />Auxzon Legal</p><h1>{title}</h1>{children}</div></main>
  </div>;
}
/** A scanned page on the left, the text taken from it on the right. */
const Art = () => <svg className="art" viewBox="0 0 520 300" aria-hidden="true">
  <g transform="rotate(-3 150 170)"><path d="M46 34h168l40 40v266H46z" fill="#ede7d8" /><path d="M214 34v40h40z" fill="#cfc6b1" /><text x="150" y="92" textAnchor="middle" fontSize="22" fontWeight="600" fill="#3b3a4a">രസീത്</text>
    {[118, 138, 158, 178, 198, 218, 238].map((y, i) => <path key={y} d={`M72 ${y}h${[156, 148, 158, 120, 152, 158, 90][i]}`} stroke={i === 2 || i === 3 ? "#3b3a4a" : "#a59d8b"} strokeWidth="5" />)}
    <path d="M66 149h170v38H66z" fill="#f3b63f" opacity=".45" /><circle cx="206" cy="276" r="24" fill="none" stroke="#9a4a52" strokeWidth="3" opacity=".7" /></g>
  <path d="M244 160C280 160 276 124 306 124" fill="none" stroke="#f3b63f" strokeWidth="2.5" /><circle cx="306" cy="124" r="5" fill="#f3b63f" />
  <path d="M306 62h260v300H306z" fill="#fff" /><text x="330" y="98" fontSize="15" fontWeight="600" fill="#1b2147">Text of page 1</text>
  <path d="M330 114h176v44H330z" fill="#fdefcf" /><text x="338" y="132" fontSize="13" fill="#1b2147">അഡ്വാൻസ് തുകയായി</text><text x="338" y="150" fontSize="13" fill="#1b2147">5,00,000 രൂപ</text>
  {[180, 200, 220, 240, 260].map((y, i) => <path key={y} d={`M330 ${y}h${[190, 170, 190, 180, 110][i]}`} stroke="#d5d8ea" strokeWidth="5" />)}
</svg>;
export { api };
