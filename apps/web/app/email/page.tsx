"use client";
import { useState } from "react";
import { api, Card, Form, useLinkToken } from "@/lib/ui";

export default function NewEmail() {
  const token = useLinkToken(), [now, setNow] = useState("");
  if (token === "") return <Card title="This link is not complete"><p>Open the link from your email again, or ask for a new one on the page Your account.</p></Card>;
  if (now) return <Card title="Email address changed"><p>Sign in with <b>{now}</b> from now on. Your password and your authenticator app stay the same.</p><p><a href="/">Go to Auxzon Legal</a></p></Card>;
  return <Card title="Use this email address?" sub="It takes the place of the old one, for signing in and for every email we send you."><Form label="Use this address" submit={async () => { setNow((await api("/auth/email", "POST", { token })).email); }}>{null}</Form></Card>;
}
