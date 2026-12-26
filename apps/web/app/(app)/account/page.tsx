"use client";
import { LogOut, Monitor, Pencil, Smartphone } from "lucide-react";
import { useState } from "react";
import { moment, ROLE, useApi } from "@/lib/api";
import { api, Avatar, Badge, Dialog, Field, Form, Head, Loading, Panel, Problem, Switch, useAction, useMe, useTools, WithCode } from "@/lib/ui";

interface Device { id: string; name: string; phone: boolean; ip: string | null; since: string; seen: string; here: boolean }
export default function Account() {
  const me = useMe(), a = useAction(), [remind, setRemind] = useState(me.reminders ?? true), [tasks, setTasks] = useState(me.taskMail ?? true), { confirm, toast, refresh } = useTools(), { data, error, reload } = useApi<{ devices: Device[] }>("/account/devices"), [open, setOpen] = useState<"profile" | "email" | null>(null), shut = () => setOpen(null);
  const out = async (everywhere: boolean) => { await api("/auth/logout", "POST", { everywhere }); location.href = "/login"; };
  return <><Head title="Your account" sub="Your profile, where you are signed in, and the emails you get" />{a.note}
    <div className="narrow">
      <Panel title="Profile" action={<button onClick={() => setOpen("profile")}><Pencil size={15} />Edit profile</button>}><div className="me"><Avatar name={me.name} /><span><b>{me.name}</b><small>{me.email}</small></span></div>
        <dl className="facts"><div><dt>Firm</dt><dd>{me.firm}</dd></div><div><dt>Role</dt><dd>{ROLE[me.role]}</dd></div><div><dt>Phone</dt><dd>{me.phone || <span className="soft">Not given</span>}</dd></div><div><dt>Enrolment number</dt><dd>{me.enrolment || <span className="soft">Not given</span>}</dd></div><div><dt>Downloads</dt><dd>{me.mayDownload ? "Allowed" : "Stopped by a partner"}</dd></div></dl></Panel>
      <Panel title="Where you are signed in" note="A device is signed out after 2 hours without activity, and after 12 hours in any case" flush action={<button onClick={() => confirm({ title: "Sign out on every device?", body: "You will need your password and a code to sign in again, here too.", action: "Sign out everywhere", run: () => out(true) })}>Sign out everywhere</button>}>
        {error && !data ? <div className="pad"><Problem>{error}</Problem></div> : !data ? <div className="pad"><Loading rows={2} /></div> : <ul className="list set devices">{data.devices.map((d) => { const Icon = d.phone ? Smartphone : Monitor; return <li key={d.id}><Icon size={20} aria-hidden="true" /><span><b>{d.name} {d.here && <Badge tone="good">This device</Badge>}</b><small>{d.here ? "In use now" : `Last used ${moment(d.seen)}`}. Signed in {moment(d.since)}{d.ip && `, from the address ${d.ip}`}</small></span>
          {d.here ? <button disabled={a.busy} onClick={() => a.run(() => out(false))}><LogOut size={16} />Sign out</button> : <button disabled={a.busy} aria-label={`Sign out ${d.name}`} onClick={() => a.run(async () => { try { await api(`/account/devices/${d.id}`, "DELETE"); toast(`${d.name} was signed out`); } finally { await reload(); } })}><LogOut size={16} />Sign out</button>}</li>; })}</ul>}
        <p className="pad soft">Do you see one you do not know? Sign it out, then change your password.</p></Panel>
      <Panel title="Signing in" flush><ul className="list set">
        <li><span><b>Email address</b><small>{me.email}. You sign in with it, and we write to it.</small></span><button onClick={() => setOpen("email")}>Change email</button></li>
        <li><span><b>Password</b><small>We email you a link to choose a new one.</small></span><a className="button" href="/forgot">Change password</a></li>
        <li><span><b>Two-step sign-in</b><small>A code from your authenticator app is needed every time. If you lose your phone, use a recovery code or ask a partner to reset it.</small></span><Badge tone="good">On</Badge></li>
      </ul></Panel>
      <Panel title="Emails"><Switch label="Hearing reminders" checked={remind} disabled={a.busy} hint="One email in the evening if a case you are on is listed the next day, or in a week. It gives the number and the first time, never the case." onChange={(v) => a.run(async () => { await api("/account/reminders", "PATCH", { on: v }); setRemind(v); })} />
        <Switch label="Tasks" checked={tasks} disabled={a.busy} hint="An email when you are given a task, or when one is handed in, returned, approved or commented on. It names neither the case nor the task." onChange={(v) => a.run(async () => { await api("/account/reminders", "PATCH", { tasks: v }); setTasks(v); })} /></Panel>
    </div>
    {open === "profile" && <Dialog title="Edit profile" onClose={shut}><Form label="Save" onCancel={shut} submit={async (v) => { await api("/account/profile", "PATCH", v); await refresh(); shut(); toast("Profile saved"); }}>
      <Field label="Name" name="name" minLength={2} maxLength={120} defaultValue={me.name} autoComplete="name" hint="It stands beside everything you write, check and approve, also earlier work." />
      <Field label="Phone" name="phone" type="tel" optional maxLength={30} defaultValue={me.phone} autoComplete="tel" /><Field label="Enrolment number" name="enrolment" optional maxLength={60} defaultValue={me.enrolment} placeholder="K/1234/2015" />
      <p className="soft">Everyone in your firm sees these on the Team page.</p></Form></Dialog>}
    {open === "email" && <WithCode title="Change your email address" label="Send the link" onClose={shut} run={async (v) => { await api("/account/email", "POST", { email: v.email }); toast(`Open the link that we sent to ${v.email}`); }} extra={<Field label="New email address" name="email" type="email" maxLength={254} autoComplete="email" />}><p>We send a link to the new address. It works for one hour, and until you open it nothing changes. We also tell your present address.</p></WithCode>}</>;
}
