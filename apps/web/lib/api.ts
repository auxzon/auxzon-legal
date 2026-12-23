"use client";
import { useCallback, useEffect, useState } from "react";

export type Role = "partner" | "senior" | "junior" | "intern" | "assistant";
export const ROLE: Record<Role, string> = { partner: "Partner", senior: "Senior advocate", junior: "Junior advocate", intern: "Intern", assistant: "Legal assistant" };
export interface User { id: string; name: string; email: string; role: Role; firm: string | null; twoStepDone: boolean; twoStepSetUp: boolean }

export class ApiError extends Error { constructor(public status: number, message: string) { super(message); } }

export async function api<T = any>(path: string, method = "GET", body?: unknown): Promise<T> {
  const form = body instanceof FormData;
  let r: Response;
  try { r = await fetch("/api" + path, { method, body: form ? body : body ? JSON.stringify(body) : undefined, headers: body && !form ? { "content-type": "application/json" } : {}, cache: "no-store" }); }
  catch { throw new ApiError(0, "Could not reach the server. Check your connection."); }
  const data = await r.json().catch(() => null);
  if (!r.ok) throw new ApiError(r.status, data?.message ?? "Something went wrong. Please try again.");
  return data;
}

/** Loads data for a page. Someone who is no longer signed in goes to the sign-in page. */
export function useApi<T = any>(path: string | null) {
  const [data, setData] = useState<T>(), [error, setError] = useState("");
  const reload = useCallback(async () => {
    if (!path) return;
    try { setData(await api<T>(path)); setError(""); }
    catch (e: any) { if (e.status === 401) location.href = "/login"; else setError(e.message); }
  }, [path]);
  useEffect(() => { reload(); }, [reload]);
  return { data, error, reload };
}
export const day = (v: string) => new Date(v).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
export const size = (n: number) => (n > 1e6 ? (n / 1e6).toFixed(1) + " MB" : Math.max(1, Math.round(n / 1e3)) + " KB");
