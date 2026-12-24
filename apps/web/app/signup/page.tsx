"use client";
import Link from "next/link";
import { useState } from "react";
import { api, Card, Field, Form } from "@/lib/ui";

export default function Signup() {
  const [sent, setSent] = useState("");
  if (sent) return <Card title="Check your email"><p>We sent a link to {sent}. It works for one hour.</p></Card>;
  return <Card title="Open an account for your firm" sub="Works for a single advocate too. Free for 30 days, with no payment details.">
    <Form label="Send me a link" submit={async (v) => { await api("/auth/signup", "POST", v); setSent(v.email!); }}><Field label="Work email" name="email" type="email" autoComplete="email" /></Form>
    <p className="alt line">Already have an account? <Link href="/login">Sign in</Link></p>
  </Card>;
}
