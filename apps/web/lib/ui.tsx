"use client";
import { ChevronDown, Ellipsis, Eye, EyeOff, LoaderCircle, ShieldCheck, Sparkles, X } from "lucide-react";
import Link from "next/link";
import { ComponentType, createContext, FormEvent, Fragment, ReactNode, useContext, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { api, Tone, User } from "./api";

export const Me = createContext<User | null>(null);
export const useMe = () => useContext(Me)!;
export interface Ask { title: string; body: ReactNode; action: string; safe?: boolean; run: () => Promise<unknown> }
/** From the frame around every page: a short message that goes away, and a question before something serious. */
export const Tools = createContext<{ toast: (m: string) => void; confirm: (a: Ask) => void }>({ toast: () => {}, confirm: () => {} });
export const useTools = () => useContext(Tools);

export const Mark = ({ size = 28 }: { size?: number }) => <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true"><rect width="32" height="32" rx="7" fill="#2447d8" /><path d="M9 7h10l5 5v13H9z" fill="#fff" /><path d="M19 7v5h5" fill="#b9c2f5" /><path d="M12 16h9M12 20h9" stroke="#2447d8" strokeWidth="2" /></svg>;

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
export function Field({ label, hint, optional, wide, type, ...p }: { label: string; hint?: string; optional?: boolean; wide?: boolean } & React.InputHTMLAttributes<HTMLInputElement>) {
  const id = useId(), [seen, setSeen] = useState(false), secret = type === "password";
  return <div className={wide ? "field wide" : "field"}><label htmlFor={id}>{label}{optional && <em> (optional)</em>}</label>
    <span className={secret ? "secret" : undefined}><input id={id} required={!optional} aria-describedby={hint && id + "h"} type={secret && seen ? "text" : type} {...p} />{secret && <button type="button" className="icon" aria-label={seen ? "Hide password" : "Show password"} onClick={() => setSeen(!seen)}>{seen ? <EyeOff size={18} /> : <Eye size={18} />}</button>}</span>{hint && <small id={id + "h"}>{hint}</small>}</div>;
}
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
export function Card({ title, sub, children }: { title: string; sub?: string; children: ReactNode }) {
  useEffect(() => { document.title = `${title} | Auxzon Legal`; }, [title]);
  return <div className="gate">
    <main><p className="brand"><Mark size={32} />Auxzon Legal</p><div className="card"><h1>{title}</h1>{sub && <p className="lead">{sub}</p>}{children}</div><p className="base"><ShieldCheck size={16} aria-hidden="true" />Every account is protected by two-step sign-in</p></main>
    <aside><h2>AI reads the scanned papers. You check them against the page.</h2><Demo /></aside>
  </div>;
}
/** What the product does, played once: a scanned receipt is read line by line. The receipt is invented. */
const Demo = () => <div className="demo" aria-hidden="true">
  <div className="paper"><h3>രസീത്</h3><p>പുത്തൻകാവല വില്ലേജിൽ റീസർവ്വെ നമ്പർ 218/4-ൽ പെട്ട 12.40 സെന്റ് വസ്തുവിന്റെ വിൽപ്പന കരാർ പ്രകാരം</p><p><mark>അഡ്വാൻസ് തുകയായി 5,00,000/- രൂപ</mark> 12-03-2025 തീയതി ഞാൻ കൈപ്പറ്റിയിരിക്കുന്നു.</p><p>ബാക്കി തുക 11-09-2025-ന് മുമ്പായി നൽകേണ്ടതാണ്.</p><p className="sign">സുമ ദേവി കെ.ആർ.<br />(ഒപ്പ്)</p><i className="scan" /></div>
  <div className="result"><header><b>Text of page 1</b><Badge tone="info"><Sparkles size={12} />Read by AI</Badge></header>
    <p>രസീത്</p><p>റീസർവ്വെ നമ്പർ 218/4, 12.40 സെന്റ്</p><p><mark>അഡ്വാൻസ് തുകയായി 5,00,000/- രൂപ</mark></p><p>ബാക്കി തുക 11-09-2025-ന് മുമ്പായി <mark className="unclear">[unclear]</mark></p>
    <footer><span>1 word to check</span><span className="fake">Check or correct</span></footer></div>
</div>;
export { api };
