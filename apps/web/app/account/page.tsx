"use client";
import { ROLE } from "@/lib/api";
import { api, Confirm, useAction, useMe } from "@/lib/ui";

export default function Account() {
  const me = useMe(), a = useAction(), out = async (everywhere: boolean) => { await api("/auth/logout", "POST", { everywhere }); location.href = "/login"; };
  return <><h1>{me.name}</h1><p>{me.email}<br />{ROLE[me.role]} at {me.firm}</p>
    <p className="soft">You are signed out after 2 hours without activity, and after 12 hours in any case.</p>
    <div className="acts"><button className="go" onClick={() => a.run(() => out(false))}>Sign out</button><Confirm label="Sign out on every device" ask="Sign out everywhere?" act={() => out(true)} /></div>{a.note}
    <h2>Password</h2><p>To change it, <a href="/forgot">send yourself a reset link</a>.</p></>;
}
