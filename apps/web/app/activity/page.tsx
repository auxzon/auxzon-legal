"use client";
import { useState } from "react";
import { useApi } from "@/lib/api";
import { api, useAction } from "@/lib/ui";

const SAY: Record<string, string> = { login: "signed in", "login.failed": "had a failed sign-in", "login.code_failed": "entered a wrong two-step code", logout: "signed out", "logout.everywhere": "signed out everywhere", "password.reset": "reset their password", "two_step.set_up": "set up two-step sign-in", "two_step.reset": "reset someone's two-step sign-in", "firm.created": "opened the firm's account", "team.invited": "invited someone", "team.invite_cancelled": "cancelled an invitation", "team.joined": "joined the team", "team.changed": "changed someone's role or access", "case.created": "created a case", "case.changed": "changed a case", "case.person_added": "gave someone access", "case.person_removed": "ended someone's access", "document.added": "added a document", "document.opened": "opened a document", "document.changed": "changed a document's details", "document.deleted": "deleted a document", "page.viewed": "read a page of", "page.corrected": "corrected a page of", "ai.pages_sent": "had AI read" };
export default function Activity() {
  const { data, error } = useApi<any[]>("/activity"), [more, setMore] = useState<any[]>([]), [end, setEnd] = useState(false), [ok, setOk] = useState<string>(), a = useAction();
  const all = [...(data ?? []), ...more], fits = (e: any) => e.detail.filename ?? e.detail.email ?? e.detail.name ?? e.detail.title;
  return <>
    <div className="head"><div><h1>Activity</h1><p className="soft">Who did what in your firm. Entries cannot be edited here. Restricted cases you are not on are left out.</p></div><button disabled={a.busy} onClick={() => a.run(async () => { const r = await api("/activity/check"); setOk(r.brokenAt ? `Entry ${r.brokenAt} was changed, or one before it was removed. Contact support.` : "Checked. No entry has been altered."); })}>Check for tampering</button></div>
    {ok && <p className="note" role="status">{ok}</p>}{a.note}{error && <p className="error" role="alert">{error}</p>}
    {all.map((e) => <div className="row" key={e.id}><div><strong>{e.person ?? "Someone"}</strong> {SAY[e.action] ?? e.action}{fits(e) && <>: {fits(e)}</>}{(e.detail.page || e.detail.pages) && <small>{e.detail.page ? `Page ${e.detail.page}` : `${e.detail.pages.length} page${e.detail.pages.length > 1 ? "s" : ""}: ${e.detail.pages.slice(0, 20).join(", ")}${e.detail.pages.length > 20 ? "…" : ""}`}</small>}{e.matter && <small>{e.matter}</small>}</div><small>{new Date(e.at).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" })}{e.ip && ", from " + e.ip}</small></div>)}
    {all.length >= 100 && !end && <button onClick={() => a.run(async () => { const n = await api("/activity?before=" + all.at(-1).id); setMore([...more, ...n]); setEnd(n.length < 100); })}>Show older</button>}
  </>;
}
