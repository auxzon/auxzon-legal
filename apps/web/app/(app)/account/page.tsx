"use client";
import { useState } from "react";
import { LogOut } from "lucide-react";
import { ROLE } from "@/lib/api";
import { api, Avatar, Badge, Head, Panel, useAction, Switch, useMe, useTools } from "@/lib/ui";

export default function Account() {
  const me = useMe(), a = useAction(), [remind, setRemind] = useState(me.reminders ?? true), [tasks, setTasks] = useState(me.taskMail ?? true), { confirm } = useTools(), out = async (everywhere: boolean) => { await api("/auth/logout", "POST", { everywhere }); location.href = "/login"; };
  return <><Head title="Your account" sub="Your details and how you sign in" />{a.note}
    <div className="narrow">
      <Panel><div className="me"><Avatar name={me.name} /><span><b>{me.name}</b><small>{me.email}</small></span></div><dl className="facts"><div><dt>Firm</dt><dd>{me.firm}</dd></div><div><dt>Role</dt><dd>{ROLE[me.role]}</dd></div></dl></Panel>
      <Panel title="Emails"><Switch label="Hearing reminders" checked={remind} disabled={a.busy} hint="One email in the evening if a case you are on is listed the next day, or in a week. It gives the number and the first time, never the case." onChange={(v) => a.run(async () => { await api("/account/reminders", "PATCH", { on: v }); setRemind(v); })} />
        <Switch label="Tasks" checked={tasks} disabled={a.busy} hint="An email when you are given a task, or when one is handed in, returned, approved or commented on. It names neither the case nor the task." onChange={(v) => a.run(async () => { await api("/account/reminders", "PATCH", { tasks: v }); setTasks(v); })} /></Panel>
      <Panel title="Signing in" flush><ul className="list set">
        <li><span><b>Password</b><small>We email you a link to choose a new one.</small></span><a className="button" href="/forgot">Change password</a></li>
        <li><span><b>Two-step sign-in</b><small>A code from your authenticator app is needed every time. If you lose your phone, use a recovery code or ask a partner to reset it.</small></span><Badge tone="good">On</Badge></li>
        <li><span><b>This device</b><small>You are signed out after 2 hours without activity, and after 12 hours in any case.</small></span><button onClick={() => a.run(() => out(false))}><LogOut size={16} />Sign out</button></li>
        <li><span><b>All devices</b><small>Use this if you left yourself signed in somewhere else.</small></span><button onClick={() => confirm({ title: "Sign out on every device?", body: "You will need your password and a code to sign in again, here too.", action: "Sign out everywhere", run: () => out(true) })}>Sign out everywhere</button></li>
      </ul></Panel>
    </div></>;
}
