"use client";
import { useCallback, useEffect, useState } from "react";

export type Role = "partner" | "senior" | "junior" | "intern" | "assistant";
export const ROLE: Record<Role, string> = { partner: "Partner", senior: "Senior advocate", junior: "Junior advocate", intern: "Intern", assistant: "Legal assistant" };
export interface User { id: string; name: string; email: string; role: Role; firm: string | null; twoStepDone: boolean; twoStepSetUp: boolean; staff: boolean; supportUntil: string | null; closing: string | null; reminders: boolean | null; taskMail: boolean | null; aiPercent: number | null; plan: string | null; planUntil: string | null; planLeft: number | null; dictation: boolean; phone: string; enrolment: string; mayDownload: boolean }

export class ApiError extends Error { constructor(public status: number, message: string) { super(message); } }

export async function api<T = any>(path: string, method = "GET", body?: unknown): Promise<T> {
  const form = body instanceof FormData;
  let r: Response;
  const go = () => fetch("/api" + path, { method, body: form ? body : body ? JSON.stringify(body) : undefined, headers: body && !form ? { "content-type": "application/json" } : {}, cache: "no-store" });
  // Looking something up is safe to ask twice, so one lost connection is not shown to anyone. A change is never sent twice.
  const lost = (x: Response) => x.status >= 500 && !x.headers.get("content-type")?.includes("json");
  try { r = await go().catch((e) => { if (method !== "GET") throw e; return new Promise((ok) => setTimeout(ok, 400)).then(go); }); if (method === "GET" && lost(r)) r = await go(); }
  catch { throw new ApiError(0, "Could not reach the server. Check your connection."); }
  const data = await r.json().catch(() => null);
  if (!r.ok) throw new ApiError(r.status, data?.message ?? "Something went wrong. Please try again.");
  return data;
}

/** Signing in leads back to the page someone was on, or the link in an email that they opened. Kept for this browser tab only. */
export const toSignIn = (where: "/login" | "/two-step" = "/login") => { try { sessionStorage.setItem("back", location.pathname + location.search); } catch {} location.href = where; };
export const signedIn = () => { let to = "/"; try { to = sessionStorage.getItem("back") ?? "/"; sessionStorage.removeItem("back"); } catch {} location.href = /^\/(?![/\\])/.test(to) ? to : "/"; };

/** Loads data for a page. Someone who is no longer signed in goes to the sign-in page. */
export function useApi<T = any>(path: string | null) {
  const [data, setData] = useState<T>(), [error, setError] = useState("");
  const reload = useCallback(async () => {
    if (!path) return;
    try { setData(await api<T>(path)); setError(""); }
    catch (e: any) { if (e.status === 401) toSignIn(); else setError(e.message); }
  }, [path]);
  useEffect(() => { reload(); }, [reload]);
  return { data, error, reload };
}
export interface Job { kind: "extract" | "transcribe"; status: "queued" | "running" | "done" | "failed"; done: number; total: number; message: string }
export const working = (j?: Job | null) => j?.status === "queued" || j?.status === "running";
export type Tone = "good" | "warn" | "bad" | "info" | "plain";
/** How far a document has been read, as a short label and, if something went wrong, why. */
export function reading(d: { pages: number; unread: number; unchecked: number; job: Job | null }): { tone: Tone; label: string; note?: string } {
  const j = d.job, note = j?.message || undefined;
  if (working(j)) return { tone: "info", label: j!.kind === "extract" ? "Reading file" : j!.total ? `AI reading ${j!.done} of ${j!.total}` : "Waiting for AI" };
  if (!d.pages) return j?.status === "failed" ? { tone: "bad", label: "Could not read", note } : { tone: "plain", label: "Not read" };
  if (d.unread) return { tone: "warn", label: d.unread === d.pages ? "Not read" : `${d.unread} of ${d.pages} not read`, note };
  if (d.unchecked) return { tone: "info", label: `${d.unchecked} to check`, note };
  return { tone: "good", label: "Read", note };
}
export const plural = (n: number, one: string, many = one + "s") => `${n} ${n === 1 ? one : many}`;
export const day = (v: string) => new Date(v).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
export const moment = (v: string) => new Date(v).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
export const size = (n: number) => (n > 1e6 ? (n / 1e6).toFixed(1) + " MB" : Math.max(1, Math.round(n / 1e3)) + " KB");

export const PLAN: Record<string, string> = { trial: "Free trial", solo: "Solo", professional: "Professional", firm: "Firm" };
