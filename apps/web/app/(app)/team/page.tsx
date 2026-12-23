"use client";
import { KeyRound, UserCheck, UserPlus, UserX, X } from "lucide-react";
import { useState } from "react";
import { day, ROLE, Role, useApi } from "@/lib/api";
import { api, Avatar, Badge, Dialog, Field, Form, Head, Item, Loading, Menu, Panel, Problem, Select, useAction, useMe, useTools } from "@/lib/ui";

const options = Object.entries(ROLE).map(([k, l]) => <option key={k} value={k}>{l}</option>);
const CAN: [string, string][] = [["See every case that is not restricted", "p"], ["Manage the team and read the activity log", "p"], ["Edit cases, assign people, delete documents, allow AI", "ps"], ["Create cases, start AI reading, correct text", "psj"], ["Read and add documents in assigned cases", "psjia"]];
export default function Team() {
  const me = useMe(), { toast, confirm } = useTools(), { data, error, reload } = useApi("/team"), a = useAction(), [invite, setInvite] = useState(false), boss = me.role === "partner";
  const change = async (p: any, b: object, said: string) => { try { await api(`/team/${p.id}`, "PATCH", b); toast(said); } finally { await reload(); } };
  const items = (p: any): Item[] => [
    ...(p.two_step && p.active ? [{ label: "Reset two-step sign-in", icon: KeyRound, run: () => confirm({ title: "Reset two-step sign-in?", body: `${p.name} will be signed out and must set up their authenticator app again. Do this only if you are sure it is them asking.`, action: "Reset", run: async () => { await api(`/team/${p.id}/reset-two-step`, "POST"); await reload(); toast(`Two-step sign-in reset for ${p.name}`); } }) }] : []),
    p.active ? { label: "End access", icon: UserX, danger: true, run: () => confirm({ title: `End access for ${p.name}?`, body: "They will be signed out and can no longer open anything. Their past work stays.", action: "End access", run: () => change(p, { active: false }, `Access ended for ${p.name}`) }) }
      : { label: "Give access back", icon: UserCheck, run: () => a.run(() => change(p, { active: true }, `${p.name} has access again`)) }];
  return <>
    <Head title="Team" sub={data && `${data.people.filter((p: any) => p.active).length} with access to ${me.firm}`}>{boss && <button className="primary" onClick={() => setInvite(true)}><UserPlus size={17} />Invite someone</button>}</Head>
    {invite && <Dialog title="Invite someone" onClose={() => setInvite(false)}><Form label="Send invitation" onCancel={() => setInvite(false)} submit={async (v) => { await api("/team/invites", "POST", v); await reload(); setInvite(false); toast(`Invitation sent to ${v.email}`); }}>
      <Field label="Email" name="email" type="email" autoFocus hint="They get a link that works for 7 days." /><Select label="Role" name="role" defaultValue="junior">{options}</Select></Form></Dialog>}
    {error && <Problem>{error}</Problem>}{a.note}
    {!data ? !error && <Loading /> : <>
      <div className="grid"><table><thead><tr><th>Name</th><th>Role</th><th>Status</th>{boss && <th><span className="hide">Actions</span></th>}</tr></thead><tbody>{data.people.map((p: any) => <tr key={p.id}>
        <td className="main person"><Avatar name={p.name} off={!p.active} /><span><b>{p.name}{p.id === me.id && <em> (you)</em>}</b><small>{p.email}</small></span></td>
        <td data-l="Role">{boss ? <select className="quiet" aria-label={`Role of ${p.name}`} value={p.role} onChange={(e) => a.run(() => change(p, { role: e.target.value }, `${p.name} is now ${ROLE[e.target.value as Role].toLowerCase()}`))}>{options}</select> : ROLE[p.role as Role]}</td>
        <td data-l="Status">{!p.active ? <Badge>No access</Badge> : p.two_step ? <Badge tone="good">Active</Badge> : <Badge tone="warn">Setup not finished</Badge>}</td>
        {boss && <td className="end">{p.id !== me.id && <Menu label={`Actions for ${p.name}`} items={items(p)} />}</td>}</tr>)}</tbody></table></div>
      {!!data.invites.length && <Panel title="Waiting to join" flush><ul className="list">{data.invites.map((i: any) => <li key={i.id}><span><b>{i.email}</b><small>{ROLE[i.role as Role]}. The link works until {day(i.expires_at)}</small></span><button className="icon" aria-label={`Cancel the invitation to ${i.email}`} title="Cancel invitation" onClick={() => confirm({ title: "Cancel this invitation?", body: `The link sent to ${i.email} will stop working.`, action: "Cancel invitation", run: async () => { await api(`/team/invites/${i.id}`, "DELETE"); await reload(); toast("Invitation cancelled"); } })}><X size={17} /></button></li>)}</ul></Panel>}
      <Panel title="What each role can do" flush><div className="grid"><table className="can"><thead><tr><th>Permission</th>{Object.values(ROLE).map((r) => <th key={r}>{r}</th>)}</tr></thead><tbody>{CAN.map(([l, who]) => <tr key={l}><td>{l}</td>{Object.entries(ROLE).map(([k, r]) => <td key={k} data-l={r}>{who.includes(k === "assistant" ? "a" : k[0]!) ? "Yes" : <span className="soft">No</span>}</td>)}</tr>)}</tbody></table></div></Panel>
    </>}
  </>;
}
