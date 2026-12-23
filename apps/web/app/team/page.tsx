"use client";
import { useState } from "react";
import { day, ROLE, Role, useApi } from "@/lib/api";
import { api, Confirm, Field, Form, useAction, useMe } from "@/lib/ui";

const options = Object.entries(ROLE).map(([k, l]) => <option key={k} value={k}>{l}</option>);
export default function Team() {
  const me = useMe(), { data, error, reload } = useApi("/team"), a = useAction(), [sent, setSent] = useState(""), boss = me.role === "partner";
  const change = async (id: string, b: object) => { try { await api(`/team/${id}`, "PATCH", b); } finally { await reload(); } };
  return <>
    <h1>Team</h1>{error && <p className="error" role="alert">{error}</p>}
    {boss && <div className="panel"><h2 style={{ marginTop: 0 }}>Invite someone</h2><Form label="Send invitation" submit={async (v) => { setSent(""); await api("/team/invites", "POST", v); setSent(v.email!); await reload(); }}><div className="two"><Field label="Email" name="email" type="email" /><label className="field">Role<select name="role" defaultValue="junior">{options}</select></label></div></Form>{sent && <p role="status">Invitation sent to {sent}.</p>}
      <details><summary>What each role can do</summary><p>Partners manage the team, read the activity log and see every case that is not restricted. Everyone else sees only the cases they are assigned to.</p><p>Senior advocates create cases, assign people and delete documents. Junior advocates create cases. Interns and assistants can read and add documents in their assigned cases.</p></details></div>}
    {a.note}
    {data?.people.map((p: any) => <div className="row" key={p.id}><div><span className="title">{p.name}</span>{!p.active && <span className="tag">No access</span>}{p.active && !p.two_step && <span className="tag">Setup not finished</span>}<small>{p.email}</small></div>
      {boss ? <div className="acts"><select aria-label={`Role of ${p.name}`} value={p.role} onChange={(e) => a.run(() => change(p.id, { role: e.target.value }))}>{options}</select>
        {p.id !== me.id && p.two_step && p.active && <Confirm label="Reset two-step" ask="Sign them out and set up again?" act={async () => { await api(`/team/${p.id}/reset-two-step`, "POST"); await reload(); }} />}
        {p.id !== me.id && (p.active ? <Confirm label="End access" ask={`End access for ${p.name}?`} act={() => change(p.id, { active: false })} /> : <button onClick={() => a.run(() => change(p.id, { active: true }))}>Give access back</button>)}</div> : <span>{ROLE[p.role as Role]}</span>}</div>)}
    {!!data?.invites.length && <><h2>Waiting to join</h2>{data.invites.map((i: any) => <div className="row" key={i.id}><div>{i.email}<small>{ROLE[i.role as Role]}. The link works until {day(i.expires_at)}</small></div><Confirm label="Cancel" ask="Cancel this invitation?" act={async () => { await api(`/team/invites/${i.id}`, "DELETE"); await reload(); }} /></div>)}</>}
  </>;
}
