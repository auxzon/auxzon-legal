"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { createContext, FormEvent, ReactNode, useContext, useEffect, useState } from "react";
import { api, ROLE, useApi, User } from "./api";

const Me = createContext<User | null>(null);
export const useMe = () => useContext(Me)!;

/** The signed-in frame around every page. */
export function Shell({ children }: { children: ReactNode }) {
  const { data: me, error } = useApi<User>("/auth/me"), path = usePathname();
  useEffect(() => { if (me && !me.twoStepDone) location.href = "/two-step"; }, [me]);
  if (error) return <main className="wrap"><p className="error" role="alert">{error}</p></main>;
  if (!me?.twoStepDone) return <main className="wrap"><p className="soft">Loading…</p></main>;
  const nav = [["/cases", "Cases"], ["/team", "Team"], ...(me.role === "partner" ? [["/activity", "Activity"]] : []), ["/account", "Account"]];
  return <Me.Provider value={me}>
    <header className="top"><div className="wrap">
      <div><strong>{me.firm}</strong><span>{me.name}, {ROLE[me.role].toLowerCase()}</span></div>
      <nav>{nav.map(([h, l]) => <Link key={h} href={h!} aria-current={path.startsWith(h!) ? "page" : undefined}>{l}</Link>)}</nav>
    </div></header>
    <main className="wrap">{children}</main>
  </Me.Provider>;
}

/** The narrow card used before sign-in. */
export function Card({ title, children }: { title: string; children: ReactNode }) {
  return <div className="gate"><p className="brand">Auxzon Legal</p><main className="card"><h1>{title}</h1>{children}</main></div>;
}

/** Runs one action at a time and shows its error beside the control that caused it. */
export function useAction() {
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const run = async (fn: () => Promise<unknown>) => { if (busy) return; setBusy(true); setError(""); try { await fn(); } catch (e: any) { setError(e.message); } finally { setBusy(false); } };
  return { busy, run, note: error ? <p className="error" role="alert">{error}</p> : null };
}
export function Form({ submit, label, children, onDone }: { submit: (v: Record<string, string>) => Promise<unknown>; label: string; children: ReactNode; onDone?: () => void }) {
  const a = useAction();
  const go = (e: FormEvent<HTMLFormElement>) => { e.preventDefault(); const f = e.currentTarget, v = Object.fromEntries(new FormData(f)) as Record<string, string>; a.run(async () => { await submit(v); onDone?.(); }); };
  return <form onSubmit={go}>{children}{a.note}<button className="go" disabled={a.busy}>{a.busy ? "Please wait…" : label}</button></form>;
}
export const Field = ({ label, hint, ...p }: { label: string; hint?: string } & React.InputHTMLAttributes<HTMLInputElement>) =>
  <label className="field">{label}<input required {...p} />{hint && <small>{hint}</small>}</label>;

/** Asks once more, in place, before something that cannot be undone. */
export function Confirm({ label, ask, act }: { label: string; ask: string; act: () => Promise<unknown> }) {
  const [on, setOn] = useState(false), a = useAction();
  if (!on) return <button onClick={() => setOn(true)}>{label}</button>;
  return <span className="confirm">{ask}<button className="danger" disabled={a.busy} onClick={() => a.run(async () => { await act(); setOn(false); })}>Yes</button><button onClick={() => setOn(false)}>No</button>{a.note}</span>;
}
/** The token arrives after # in an emailed link. It is taken out of the address bar as soon as it is read. */
export function useLinkToken() {
  const [t, setT] = useState<string | null>(null);
  useEffect(() => { const h = location.hash.slice(1); if (h) { setT(h); history.replaceState(null, "", location.pathname); } else setT((v) => v ?? ""); }, []);
  return t;
}
export { api };
