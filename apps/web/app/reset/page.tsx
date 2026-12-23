"use client";
import { useState } from "react";
import { api, Card, Field, Form, useLinkToken } from "@/lib/ui";

export default function Reset() {
  const token = useLinkToken(), [done, setDone] = useState(false);
  if (token === "") return <Card title="This link is not complete"><p>Open the link from your email again, or <a href="/forgot">ask for a new one</a>.</p></Card>;
  if (done) return <Card title="Password changed"><p>You were signed out everywhere. <a href="/login">Sign in</a> with your new password.</p></Card>;
  return <Card title="Choose a new password">
    <Form label="Change password" submit={async (v) => { await api("/auth/reset", "POST", { ...v, token }); setDone(true); }}>
      <Field label="New password" name="password" type="password" minLength={12} maxLength={200} autoComplete="new-password" hint="At least 12 characters. A few unrelated words work well." />
    </Form>
  </Card>;
}
