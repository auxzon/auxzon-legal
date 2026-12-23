"use client";
import { api, Card, Field, Form, useLinkToken } from "@/lib/ui";

export default function Complete() {
  const token = useLinkToken();
  if (token === "") return <Card title="This link is not complete"><p>Open the link from your email again, or <a href="/signup">ask for a new one</a>.</p></Card>;
  return <Card title="Set up your firm">
    <Form label="Continue" submit={async (v) => { await api("/auth/signup/complete", "POST", { ...v, token }); location.href = "/two-step"; }}>
      <Field label="Firm or practice name" name="firm" minLength={2} maxLength={200} autoComplete="organization" />
      <Field label="Your name" name="name" minLength={2} maxLength={120} autoComplete="name" />
      <Field label="Password" name="password" type="password" minLength={12} maxLength={200} autoComplete="new-password" hint="At least 12 characters. A few unrelated words work well." />
    </Form>
  </Card>;
}
