"use client";
import Link from "next/link";
import { useState } from "react";
import { api, Card, Field, Form } from "@/lib/ui";

export default function Forgot() {
  const [sent, setSent] = useState(false);
  return <Card title="Reset your password">
    {sent ? <p>If that email has an account, a link is on its way. It works for one hour.</p>
      : <Form label="Send me a link" submit={async (v) => { await api("/auth/forgot", "POST", v); setSent(true); }}><Field label="Email" name="email" type="email" autoComplete="username" /></Form>}
    <p className="alt line"><Link href="/login">Back to sign in</Link></p>
  </Card>;
}
