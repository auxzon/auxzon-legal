"use client";
import { Ban, Download, KeyRound, LogOut, UserCheck, UserPlus, UserX, X } from "lucide-react";
import { useState } from "react";
import { day, ROLE, Role, useApi } from "@/lib/api";
import { api, Avatar, Badge, Dialog, Field, Form, Head, Item, Loading, Menu, Panel, Problem, Select, Switch, useAction, useMe, useTools, WithCode } from "@/lib/ui";

const options = Object.entries(ROLE).map(([k, l]) => <option key={k} value={k}>{l}</option>);
const CAN: [string, string][] = [["See every case that is not restricted", "p"], ["Manage the team and read the activity log", "p"], ["Edit cases, assign people, delete documents, allow AI", "ps"], ["Create cases, start AI reading, correct text", "psj"], ["See fee notes and payments, and everyone’s time, in their cases", "ps"], ["Read and add documents in assigned cases", "psjia"], ["Download papers and drafts, unless a partner stops it", "psjia"], ["Record calls and meetings, and their own time", "psjia"]];
export default function Team() {
  const me = useMe(), { toast, confirm } = useTools(), { data, error, reload } = useApi("/team"), a = useAction(), [invite, setInvite] = useState(false), [files, setFiles] = useState(true), [ask, setAsk] = useState<{ title: string; label: string; body: string; run: () => Promise<unknown> } | null>(null), boss = me.role === "partner";
  const change = async (p: any, b: object, said: string) => { try { await api(`/team/${p.id}`, "PATCH", b); toast(said); } finally { await reload(); } };
  // A partner can open and download everything, so making one needs a code. So does taking away someone's second step.
  const partner = (p: any, b: object, said: string) => setAsk({ title: `Make ${p.name} a partner?`, label: "Make partner", body: `${p.name} will see every case that is not restricted, manage the team, and be able to download or delete everything.`, run: () => change(p, b, said) });
  const items = (p: any): Item[] => [
    ...(p.active && p.role !== "partner" ? [p.download ? { label: "Stop downloads", icon: Ban, run: () => confirm({ title: `Stop downloads for ${p.name}?`, body: "They can still read papers and drafts on the screen, and copy or photograph what they see. They can no longer download the files.", action: "Stop downloads", run: () => change(p, { download: false }, `${p.name} can no longer download`) }) } : { label: "Allow downloads", icon: Download, run: () => a.run(() => change(p, { download: true }, `${p.name} can download`)) }] : []),
    ...(p.active ? [{ label: "Sign out everywhere", icon: LogOut, run: () => confirm({ title: `Sign ${p.name} out everywhere?`, body: "Use this if a phone or computer was lost. They can sign in again with their password and a code.", action: "Sign out", run: async () => { await api(`/team/${p.id}/sign-out`, "POST"); toast(`${p.name} was signed out everywhere`); } }) }] : []),
    ...(p.two_step && p.active ? [{ label: "Reset two-step sign-in", icon: KeyRound, run: () => setAsk({ title: "Reset two-step sign-in?", body: `${p.name} will be signed out and must set up their authenticator app again. Do this only if you are sure it is them asking.`, label: "Reset", run: async () => { await api(`/team/${p.id}/reset-two-step`, "POST"); await reload(); toast(`Two-step sign-in reset for ${p.name}`); } }) }] : []),
    p.active ? { label: "End access", icon: UserX, danger: true, run: () => confirm({ title: `End access for ${p.name}?`, body: "They will be signed out and can no longer open anything. Their past work stays.", action: "End access", run: () => change(p, { active: false }, `Access ended for ${p.name}`) }) }
      : { label: "Give access back", icon: UserCheck, run: () => (p.role === "partner" ? partner(p, { active: true }, `${p.name} has access again`) : a.run(() => change(p, { active: true }, `${p.name} has access again`))) }];
  return <>
    <Head title="Team" sub={data && `${data.people.filter((p: any) => p.active).length} with access to ${me.firm}`}>{boss && <button className="primary" onClick={() => setInvite(true)}><UserPlus size={17} />Invite someone</button>}</Head>
    {invite && <Dialog title="Invite someone" onClose={() => setInvite(false)}><Form label="Send invitation" onCancel={() => setInvite(false)} submit={async (v) => {
      const go = async () => { await api("/team/invites", "POST", { ...v, download: files }); await reload(); setInvite(false); toast(`Invitation sent to ${v.email}`); };
      if (v.role !== "partner") return go(); setInvite(false); setAsk({ title: "Invite a partner?", label: "Send invitation", body: `${v.email} will see every case that is not restricted, manage the team, and be able to download or delete everything.`, run: go });
    }}>
      <Field label="Email" name="email" type="email" autoFocus hint="They get a link that works for 7 days." /><Select label="Role" name="role" defaultValue="junior">{options}</Select><Switch label="May download files" hint="Papers, drafts and library files. You can change this later. A partner always may." checked={files} onChange={setFiles} /></Form></Dialog>}
    {ask && <WithCode title={ask.title} label={ask.label} onClose={() => setAsk(null)} run={ask.run}><p>{ask.body}</p></WithCode>}
    {error && <Problem>{error}</Problem>}{a.note}
    {!data ? !error && <Loading /> : <>
      <div className="grid"><table><thead><tr><th>Name</th><th>Role</th><th>Status</th>{boss && <th><span className="hide">Actions</span></th>}</tr></thead><tbody>{data.people.map((p: any) => <tr key={p.id}>
        <td className="main person"><Avatar name={p.name} off={!p.active} /><span><b>{p.name}{p.id === me.id && <em> (you)</em>}</b><small>{[p.email, p.phone].filter(Boolean).join(", ")}</small>{p.enrolment && <small>Enrolment no. {p.enrolment}</small>}</span></td>
        <td data-l="Role">{boss ? <select className="quiet" aria-label={`Role of ${p.name}`} value={p.role} onChange={(e) => { const b = { role: e.target.value }, said = `${p.name} is now ${ROLE[b.role as Role].toLowerCase()}`; if (b.role === "partner" && p.active) partner(p, b, said); else a.run(() => change(p, b, said)); }}>{options}</select> : ROLE[p.role as Role]}</td>
        <td data-l="Status">{!p.active ? <Badge>No access</Badge> : p.two_step ? <Badge tone="good">Active</Badge> : <Badge tone="warn">Setup not finished</Badge>}{p.active && !p.download && <> <Badge>No downloads</Badge></>}</td>
        {boss && <td className="end">{p.id !== me.id && <Menu label={`Actions for ${p.name}`} items={items(p)} />}</td>}</tr>)}</tbody></table></div>
      {!!data.invites.length && <Panel title="Waiting to join" flush><ul className="list">{data.invites.map((i: any) => <li key={i.id}><span><b>{i.email}</b><small>{ROLE[i.role as Role]}. The link works until {day(i.expires_at)}</small></span><button className="icon" aria-label={`Cancel the invitation to ${i.email}`} title="Cancel invitation" onClick={() => confirm({ title: "Cancel this invitation?", body: `The link sent to ${i.email} will stop working.`, action: "Cancel invitation", run: async () => { await api(`/team/invites/${i.id}`, "DELETE"); await reload(); toast("Invitation cancelled"); } })}><X size={17} /></button></li>)}</ul></Panel>}
      <Panel title="What each role can do" flush><div className="grid"><table className="can"><thead><tr><th>Permission</th>{Object.values(ROLE).map((r) => <th key={r}>{r}</th>)}</tr></thead><tbody>{CAN.map(([l, who]) => <tr key={l}><td>{l}</td>{Object.entries(ROLE).map(([k, r]) => <td key={k} data-l={r}>{who.includes(k === "assistant" ? "a" : k[0]!) ? "Yes" : <span className="soft">No</span>}</td>)}</tr>)}</tbody></table></div></Panel>
    </>}
  </>;
}
