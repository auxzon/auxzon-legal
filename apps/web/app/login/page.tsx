"use client";
import Link from "next/link";
import { api, Card, Field, Form } from "@/lib/ui";

export default function Login() {
  return <Card title="Sign in" sub="Welcome back. Use your work email.">
    <Form label="Sign in" submit={async (v) => { await api("/auth/login", "POST", v); location.href = "/two-step"; }}>
      <Field label="Email" name="email" type="email" autoComplete="username" />
      <Field label="Password" name="password" type="password" autoComplete="current-password" />
    </Form>
    <p className="alt"><Link href="/forgot">Forgot your password?</Link></p><p className="alt line">New here? <Link href="/signup">Open an account for your firm</Link></p>
  </Card>;
}
