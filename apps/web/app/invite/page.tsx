"use client";
import { api, Card, Field, Form, useLinkToken } from "@/lib/ui";

export default function Invite() {
  const token = useLinkToken();
  if (token === "") return <Card title="This link is not complete"><p>Open the link from your email again, or ask your firm for a new invitation.</p></Card>;
  return <Card title="Join your firm">
    <Form label="Continue" submit={async (v) => { await api("/auth/invite/accept", "POST", { ...v, token }); location.href = "/two-step"; }}>
      <Field label="Your name" name="name" minLength={2} maxLength={120} autoComplete="name" />
      <Field label="Password" name="password" type="password" minLength={12} maxLength={200} autoComplete="new-password" hint="At least 12 characters. A few unrelated words work well." />
    </Form>
  </Card>;
}
