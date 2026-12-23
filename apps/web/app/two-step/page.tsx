"use client";
import { useEffect, useState } from "react";
import { useApi, User } from "@/lib/api";
import { api, Card, Field, Form } from "@/lib/ui";

export default function TwoStep() {
  const { data: me } = useApi<User>("/auth/me"), [setup, setSetup] = useState<{ secret: string; qr: string }>(), [codes, setCodes] = useState<string[]>(), [error, setError] = useState("");
  useEffect(() => { if (me?.twoStepDone && !codes) location.href = "/"; else if (me && !me.twoStepSetUp && !setup) api("/auth/two-step/setup", "POST").then(setSetup, (e) => setError(e.message)); }, [me, codes, setup]);
  if (codes) return <Card title="Save your recovery codes">
    <p>If you lose your phone, one of these signs you in. Each works once. You will not see them again.</p>
    <ul className="codes">{codes.map((c) => <li key={c}>{c}</li>)}</ul>
    <button className="block" onClick={() => navigator.clipboard.writeText(codes.join("\n"))}>Copy codes</button>
    <p><a className="button primary block" href="/">I have saved them</a></p>
  </Card>;
  if (!me || (!me.twoStepSetUp && !setup)) return <Card title="Two-step sign-in">{error ? <p className="error" role="alert">{error}</p> : <p className="soft">Loading…</p>}</Card>;
  return <Card title={setup ? "Set up two-step sign-in" : "Enter your code"}>
    {setup ? <><p>Everyone on Auxzon Legal uses a second step, to protect client papers. Scan this with an authenticator app such as Google Authenticator.</p>
      <img className="qr" src={setup.qr} alt="QR code for your authenticator app" width={220} height={220} /><p><small>Cannot scan it? Type this key into the app:</small><code>{setup.secret}</code></p></>
      : <p>Open your authenticator app and type the 6-digit code. You can also use a recovery code.</p>}
    <Form label="Continue" submit={async (v) => { const r = await api("/auth/two-step", "POST", v); if (r.recoveryCodes) setCodes(r.recoveryCodes); else location.href = "/"; }}>
      <Field label="Code" name="code" autoComplete="one-time-code" autoFocus minLength={6} maxLength={20} />
    </Form>
  </Card>;
}
