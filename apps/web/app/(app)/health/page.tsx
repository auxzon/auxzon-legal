"use client";
import { RefreshCw } from "lucide-react";
import { useState } from "react";
import { moment, plural, useApi } from "@/lib/api";
import { api, Badge, Head, Loading, Panel, Problem, useAction } from "@/lib/ui";

/** Each part, and what stops when it does not work. */
const PARTS: [string, string, string][] = [["database", "Database", "Nothing works without it."], ["storage", "Stored papers", "Papers cannot be opened or added."], ["malware scanner", "Malware scanner", "No papers can be added."], ["file reader", "File reader", "New papers are not read, and pages have no picture."], ["mail server", "Email", "Sign-up, invitations, reminders and our own alerts do not go out."], ["backup", "Backup", "The newest work could not be brought back."]];
interface Health { at: string; checks: { name: string; ok: boolean; why: string; since: string }[]; off: string[]; alerts: boolean; ai: boolean; payments: string; work: { waiting: number; oldest_minutes: number; running: number; failed: number; last_backup: string | null } }

export default function HealthPage() {
  const { data, error } = useApi<Health>("/support/health"), [newer, setNewer] = useState<Health>(), a = useAction(), h = newer ?? data;
  const bad = h?.checks.filter((c) => !c.ok) ?? [], late = !!h && h.work.oldest_minutes >= 15;
  return <><Head title="System health" sub={h ? `Checked ${moment(h.at)}. It is checked every five minutes by itself` : "What works and what does not"}><button disabled={a.busy} onClick={() => a.run(async () => setNewer(await api("/support/health?now=1")))}><RefreshCw size={16} aria-hidden="true" />{a.busy ? "Checking…" : "Check now"}</button></Head>
    {a.note}{!h ? error ? <Problem>{error}</Problem> : <Loading /> : <>
      <p className={bad.length ? "note bad" : "note"} role="status">{bad.length ? `${plural(bad.length, "part is", "parts are")} not working.` : "Everything that is checked works."}</p>
      {!h.alerts && <p className="note warnish">No alert address is set on this server, so nobody gets an email when something breaks.</p>}
      <Panel title="Parts" flush><ul className="list set">{PARTS.map(([key, name, stops]) => { const c = h.checks.find((x) => x.name === key), off = !c || h.off.includes(key);
        return <li key={key}><span><b>{name}</b><small>{off ? "Not set up on this server, so it is not checked." : c.ok ? key === "backup" && h.work.last_backup ? `Last made ${moment(h.work.last_backup)}.` : "Works." : `${stops} Since ${moment(c.since)}: ${c.why}`}</small></span><Badge tone={off ? "plain" : c.ok ? "good" : "bad"}>{off ? "Not checked" : c.ok ? "Works" : "Not working"}</Badge></li>; })}</ul></Panel>
      <Panel title="Background work" flush><ul className="list set">
        <li><span><b>{h.work.waiting ? `${plural(h.work.waiting, "job")} waiting` : "Nothing is waiting"}</b><small>{h.work.waiting ? `The oldest has waited ${plural(h.work.oldest_minutes, "minute")}. ` : ""}{h.work.running ? `${h.work.running} running now.` : "None running now."}</small></span><Badge tone={late ? "warn" : "good"}>{late ? "Slow" : "On time"}</Badge></li>
        <li><span><b>{h.work.failed ? `${plural(h.work.failed, "job")} failed in the last 24 hours` : "No job failed in the last 24 hours"}</b><small>Reading papers and AI work. A damaged file also counts. The reasons are in the server’s own log.</small></span></li></ul></Panel>
      <Panel title="Switched on" flush><ul className="list set">
        <li><span><b>AI</b><small>{h.ai ? "Set up. This page does not test it, because each request costs money." : "Not set up on this server."}</small></span><Badge tone={h.ai ? "good" : "plain"}>{h.ai ? "On" : "Off"}</Badge></li>
        <li><span><b>Payments</b><small>{h.payments === "none" ? "Not set up on this server." : h.payments === "test" ? "A stand-in for tests. No money moves." : "Connected."}</small></span><Badge tone={h.payments === "none" ? "plain" : h.payments === "test" ? "warn" : "good"}>{h.payments === "none" ? "Off" : h.payments === "test" ? "Test" : "On"}</Badge></li></ul></Panel>
    </>}</>;
}
