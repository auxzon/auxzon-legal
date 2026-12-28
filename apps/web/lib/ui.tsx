"use client";
import { Check, ChevronDown, Ellipsis, Eye, EyeOff, FileQuestion, FileText, LoaderCircle, X } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ComponentType, createContext, FormEvent, Fragment, ReactNode, useContext, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { api, Tone, User } from "./api";

export const Me = createContext<User | null>(null);
export const useMe = () => useContext(Me)!;
export interface Ask { title: string; body: ReactNode; action: string; safe?: boolean; run: () => Promise<unknown> }
/** From the frame around every page: a short message that goes away, and a question before something serious. */
export const Tools = createContext<{ toast: (m: string) => void; confirm: (a: Ask) => void; refresh: () => Promise<unknown> }>({ toast: () => {}, confirm: () => {}, refresh: async () => {} });
export const useTools = () => useContext(Tools);

export const Mark = ({ size = 28 }: { size?: number }) => <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true"><rect width="32" height="32" rx="8" fill="#2456d6" /><path d="M9 7h10l5 5v13H9z" fill="#fff" /><path d="M19 7v5h5" fill="#b9ccfb" /><path d="M12 16h9M12 20h9" stroke="#2456d6" strokeWidth="2" /></svg>;

/** Title, facts and actions at the top of a page. */
export function Head({ title, silent, crumbs, tags, sub, icon, children }: { title: string; icon?: ReactNode; silent?: boolean; crumbs?: [string, string][]; tags?: ReactNode; sub?: ReactNode; children?: ReactNode }) {
  useEffect(() => { if (!silent) document.title = `${title} | Auxzon Legal`; }, [title, silent]);
  const top = <><h1>{title}{tags && <span className="tags">{tags}</span>}</h1>{sub && <p className="sub">{sub}</p>}</>;
  return <header className="head">
    <div>{crumbs && <nav className="crumbs" aria-label="Where you are">{crumbs.map(([href, label], i) => <Fragment key={href}>{i > 0 && <span aria-hidden="true">/</span>}<Link href={href}>{label}</Link></Fragment>)}</nav>}
      {icon ? <div className="named">{icon}<div>{top}</div></div> : top}</div>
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
  <div className="empty"><Icon size={28} strokeWidth={1.5} /><h2>{title}</h2>{children && <div className="soft">{children}</div>}</div>;
export const Loading = ({ rows = 5 }: { rows?: number }) => <div className="loading" role="status" aria-label="Loading">{Array.from({ length: rows }, (_, i) => <i key={i} />)}</div>;
/** In place of a whole page that cannot be shown: what is wrong, and a way on. */
export const Missing = ({ children }: { children: ReactNode }) => <section className="panel"><div className="empty" role="alert"><FileQuestion size={28} strokeWidth={1.5} /><h1>This page cannot be opened</h1><div className="soft">{children}</div><Link className="button" href="/">Go to the dashboard</Link></div></section>;
export const Problem = ({ children }: { children: ReactNode }) => <p className="error" role="alert">{children}</p>;

/** Runs one action at a time and shows its error beside the control that caused it. */
export function useAction() {
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const run = async (fn: () => Promise<unknown>) => { if (busy) return; setBusy(true); setError(""); try { await fn(); } catch (e: any) { setError(e.message); } finally { setBusy(false); } };
  return { busy, run, note: error ? <Problem>{error}</Problem> : null };
}
let unsaved = false;
export const hold = (on: boolean) => { unsaved = on; };
export const mayLeave = () => !unsaved || window.confirm("Leave without saving your changes?");
/** Words typed and not saved yet: leaving the page asks first. */
export function useUnsaved(on: boolean) {
  useEffect(() => {
    if (!on) return; unsaved = true;
    const stay = (e: BeforeUnloadEvent) => e.preventDefault(), link = (e: MouseEvent) => { const a = (e.target as Element).closest?.("a[href]"); if (a && !a.hasAttribute("target") && !a.getAttribute("href")!.startsWith("/api/") && !e.ctrlKey && !e.metaKey && !mayLeave()) { e.preventDefault(); e.stopPropagation(); } };
    addEventListener("beforeunload", stay); document.addEventListener("click", link, true);
    return () => { unsaved = false; removeEventListener("beforeunload", stay); document.removeEventListener("click", link, true); };
  }, [on]);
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

/** For the most sensitive actions: a code first, then the action itself. */
export function WithCode({ title, label, children, run, onClose, extra }: { title: string; label: string; children: ReactNode; extra?: ReactNode; run: (v: Record<string, string>) => Promise<unknown>; onClose: () => void }) {
  return <Dialog title={title} onClose={onClose}><Form label={label} onCancel={onClose} submit={async (v) => { await api("/auth/confirm", "POST", { code: v.code }); await run(v); onClose(); }}>
    <div>{children}</div>{extra}<Field label="Code from your authenticator app" name="code" inputMode="numeric" autoComplete="one-time-code" minLength={6} maxLength={20} autoFocus hint="If you have just used a code, wait for the next one. A recovery code works too." /></Form></Dialog>;
}

export interface Item { label: string; note?: string; tile?: string; icon?: ComponentType<{ size?: number }>; run?: () => void; href?: string; checked?: boolean; danger?: boolean }
/** The three-dot menu at the end of a row, or the account menu. Arrow keys move, Escape closes. */
export function Menu({ label, items, trigger, look, wide }: { label: string; items: Item[]; trigger?: ReactNode; look?: string; wide?: boolean }) {
  const [at, setAt] = useState<{ top: number; right: number } | null>(null), btn = useRef<HTMLButtonElement>(null), box = useRef<HTMLDivElement>(null);
  const close = (focus = true) => { setAt(null); if (focus) btn.current?.focus(); };
  useLayoutEffect(() => {
    if (!at) return;
    const b = box.current!, over = b.getBoundingClientRect().bottom - innerHeight;
    if (over > 0) b.style.top = `${btn.current!.getBoundingClientRect().top - b.offsetHeight - 4}px`; // no room below: open upwards
    const left = b.getBoundingClientRect().left; if (left < 10) b.style.right = `${parseFloat(b.style.right) + left - 10}px`; // near the left edge of a phone
    b.querySelector<HTMLElement>("[role^=menuitem]")?.focus({ preventScroll: true });
    const out = (e: Event) => { if (!b.contains(e.target as Node) && !btn.current!.contains(e.target as Node)) close(false); }, gone = (e: Event) => { if (!b.contains(e.target as Node | null)) close(false); };
    document.addEventListener("pointerdown", out); addEventListener("scroll", gone, true); addEventListener("resize", gone);
    return () => { document.removeEventListener("pointerdown", out); removeEventListener("scroll", gone, true); removeEventListener("resize", gone); };
  }, [at]);
  const keys = (e: React.KeyboardEvent) => {
    if (e.key === "Escape" || e.key === "Tab") { if (e.key === "Escape") e.preventDefault(); close(); return; }
    const all = [...box.current!.querySelectorAll<HTMLElement>("[role^=menuitem]")], i = all.indexOf(document.activeElement as HTMLElement), to = { ArrowDown: i + 1, ArrowUp: i - 1 + all.length, Home: 0, End: all.length - 1 }[e.key];
    if (to !== undefined) { e.preventDefault(); all[to % all.length]!.focus(); }
  };
  return <>
    <button ref={btn} type="button" className={look ?? (trigger ? "account" : "icon")} aria-label={label} aria-haspopup="menu" aria-expanded={!!at} onClick={() => { if (at) return close(); const r = btn.current!.getBoundingClientRect(); setAt({ top: r.bottom + 4, right: document.documentElement.clientWidth - r.right }); }}>{trigger ?? <Ellipsis size={18} />}</button>
    {at && <div ref={box} className={wide ? "menu wide-menu" : "menu"} role="menu" aria-label={label} style={at} onKeyDown={keys}>{items.map(({ label, note, tile, icon: Icon, run, href, checked, danger }, i) => {
      const inside = <>{Icon && (tile === undefined ? <Icon size={16} /> : <span className={`tile ${tile}`}><Icon size={17} /></span>)}<span>{note ? <b>{label}</b> : label}{note && <small>{note}</small>}</span></>;
      return href ? <a key={i} role="menuitem" tabIndex={-1} href={href} onClick={() => close()}>{inside}</a>
        : <button key={i} type="button" tabIndex={-1} role={checked === undefined ? "menuitem" : "menuitemcheckbox"} aria-checked={checked} className={danger ? "red" : ""} onClick={() => { close(); run!(); }}>{inside}</button>;
    })}</div>}
  </>;
}

/** "New case" and the like, chosen from the search box: the address ends in ?new=1, and the page opens its own form. */
export function useNew(open: () => void) {
  const on = useSearchParams().get("new") === "1", router = useRouter(), path = usePathname();
  useEffect(() => { if (on) { open(); router.replace(path, { scroll: false }); } }, [on]); // eslint-disable-line react-hooks/exhaustive-deps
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
    <main><a className="brand" href="/"><Mark size={32} />Auxzon Legal</a><div className="card"><h1>{title}</h1>{sub && <p className="lead">{sub}</p>}{children}</div><p className="base">Two-step sign-in is required for every account.</p></main>
    <aside><div><h2>From the case bundle to the first draft</h2><ul>{["A chronology where every date points to its page", "First drafts in your firm’s own format, for your advocates to check and approve", "Access by role and by case, with a record of who opened what"].map((t) => <li key={t}><Check size={18} aria-hidden="true" />{t}</li>)}</ul></div><Preview /></aside>
  </div>;
}
/** A small picture of the product. The case is invented. */
const Preview = () => <div className="preview" aria-hidden="true"><header><b>Mathew v. Coastal Builders</b><Badge tone="good">Open</Badge></header>
  <ol>{([["14 Mar 2025", "Agreement for sale signed. Balance due in six months.", "Agreement for sale, page 2", "good", "Accepted"], ["2 Sep 2025", "Buyer asks for two more months to arrange the loan.", "Letter, page 1", "good", "Accepted"], ["1 Oct 2025", "Seller’s lawyer sends a notice ending the agreement.", "Lawyer’s notice, page 3", "warn", "To review"]] as [string, string, string, Tone, string][]).map(([d, what, src, tone, state]) => <li key={d}><time>{d}</time><div><p>{what}</p><small><FileText size={13} />{src}</small></div><Badge tone={tone}>{state}</Badge></li>)}</ol>
</div>;
export { api };
