"use client";
import { Check, Copy, RotateCcw, Send, Trash2 } from "lucide-react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { moment, useApi, working } from "@/lib/api";
import { long } from "@/lib/hearings";
import { api, CaseTabs, Head, Loading, Menu, Panel, Problem, useAction, useMe, useTools } from "@/lib/ui";
import { LANG, State } from "@/lib/updates";

export default function Update() {
  const { id, update } = useParams<{ id: string; update: string }>(), base = `/matters/${id}/updates/${update}`, me = useMe(), router = useRouter(), { toast, confirm } = useTools(), a = useAction(), { data: d, error, reload } = useApi(base), [edit, setEdit] = useState<{ subject: string; text: string } | null>(null);
  const busy = working({ status: d?.job } as any) || (d?.status === "sending" && !d.stuck);
  useEffect(() => { if (!busy) return; const t = setInterval(reload, 2000); return () => clearInterval(t); }, [busy, reload]);
  useEffect(() => { if (!edit) return; const f = (e: BeforeUnloadEvent) => e.preventDefault(); addEventListener("beforeunload", f); return () => removeEventListener("beforeunload", f); }, [edit]);
  if (error && !d) return <Problem>{error === "Not found." ? "This update does not exist, or you are not assigned to its case." : error}</Problem>;
  if (!d) return <Loading />;
  const lawyer = !me.supportUntil && ["partner", "senior", "junior"].includes(me.role), lead = me.role === "partner" || me.role === "senior", open = d.status === "draft" || d.status === "failed", written = d.text !== undefined, ready = written && !edit && (open || d.stuck) && !d.todo && d.client;
  const send = (how: "email" | "other") => confirm({ title: how === "email" ? `Send this to ${d.client}?` : "Record that the client was told?", safe: true, action: how === "email" ? "Approve and send" : "Approve and record", body: <>
    {how === "email" ? <>It goes to <b>{d.email}</b> now and cannot be taken back. Email can be read by others who use that mailbox.</> : "Nothing is sent. The text is kept on the case as what the client was told, for example by phone or WhatsApp."} Your name is recorded as the advocate who approved this text.
    {d.stuck && <> <b>It may already have gone out once.</b></>}{!!d.strange.length && <> <b>It names a date that nobody entered: {d.strange.map(long).join(", ")}.</b></>}</>,
    run: async () => { try { await api(`${base}/send`, "POST", { rev: d.rev, how, email: d.email ?? "" }); toast(how === "email" ? "Sent" : "Recorded"); } finally { await reload(); } } });
  const save = () => a.run(async () => { await api(base, "PATCH", { rev: d.rev, ...edit }); setEdit(null); await reload(); toast("Saved"); });
  return <>
    <Head title={d.client ? `Update for ${d.client}` : "Update"} crumbs={[["/cases", "Cases"], [`/cases/${id}`, d.matter], [`/cases/${id}/updates`, "Updates"]]} tags={<State u={{ ...d, written }} />}>
      {ready && lead && <><button onClick={() => send("other")}><Check size={16} />Told another way</button><button className="primary" disabled={!d.email} title={d.email ? undefined : "This client has no email address"} onClick={() => send("email")}><Send size={16} />Approve and send</button></>}
      {lawyer && open && !edit && <Menu label="Actions for this update" items={[{ label: "Delete", icon: Trash2, danger: true, run: () => confirm({ title: "Delete this update?", body: "It has not been sent. The text will be deleted for good.", action: "Delete update", run: async () => { await api(base, "DELETE"); toast("Update deleted"); router.push(`/cases/${id}/updates`); } }) }]} />}</Head>
    <CaseTabs id={id} />{a.note}
    {d.status === "failed" && <p className="note bad">The email could not be sent. Check the address and try again.</p>}{d.stuck && <p className="note bad">Sending stopped half way, so the client may or may not have received it. Ask them before you send it again.</p>}
    {written && (open || d.stuck) && <>{!!d.strange.length && <p className="note bad">This text names {d.strange.length === 1 ? "a date" : "dates"} that nobody entered for this case: {d.strange.map(long).join(", ")}. Check before you send it.</p>}{d.silent && <p className="note warnish">The next date, {long(d.silent)}, is not in this text.</p>}</>}
    <div className="cols"><div><Panel title={d.status === "sent" ? "What the client was told" : "Message"} action={written && !edit ? <span className="tags">{lawyer && open && <button onClick={() => setEdit({ subject: d.subject, text: d.text })}>Edit</button>}<button onClick={() => a.run(async () => { await navigator.clipboard.writeText(d.text); toast("Copied"); })}><Copy size={15} />Copy</button></span> : undefined}>
      {!written ? d.job === "failed" ? <><p>{d.message}</p>{lawyer && <div className="foot"><button onClick={() => a.run(async () => { await api(`${base}/again`, "POST"); await reload(); })}><RotateCcw size={16} />Try again</button></div>}</> : <p className="soft" role="status">AI is writing this. It takes about a minute. You can leave this page.</p>
        : edit ? <div className="fields"><label className="field"><span>Subject</span><input value={edit.subject} maxLength={200} onChange={(e) => setEdit({ ...edit, subject: e.target.value })} /></label><label className="field"><span>Text</span><textarea className="tall" value={edit.text} maxLength={8000} autoFocus onChange={(e) => setEdit({ ...edit, text: e.target.value })} /></label><div className="foot"><button onClick={() => setEdit(null)}>Cancel</button><button className="primary" disabled={a.busy || !edit.text.trim() || !edit.subject.trim()} onClick={save}>{a.busy ? "Please wait…" : "Save"}</button></div></div>
        : <><p className="mailhead"><span>Subject</span><b>{d.subject}</b></p><p className="text letter">{d.text}</p>{(d.status !== "sent" || d.how === "email") && <p className="soft letter">{d.foot.trim()}</p>}</>}</Panel></div>
      <aside><Panel title="Details"><dl className="facts">{([["Client", d.client ?? "Removed"], ["Email", d.how === "other" ? null : d.email || "None on file"], ["Language", LANG[d.lang as "en"]], ["Written by", d.origin === "ai" ? `AI, for ${d.by}` : d.by], ["Approved by", d.approver], [d.how === "other" ? "Recorded" : "Sent", d.sentAt && moment(d.sentAt)]] as [string, string | null][]).filter(([, v]) => v).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
        {open && !d.email && d.client && <p className="about">Add an email address on the <Link href="/clients">client’s page</Link>, or record that they were told another way.</p>}{open && lawyer && !lead && <p className="about">A partner or senior advocate approves and sends it.</p>}</Panel>
        <Panel title="What was entered">{d.hearing ? <><p className="soft">{long(d.hearing.date)}{d.hearing.purpose && `, ${d.hearing.purpose}`}</p><p className="letter">{d.hearing.result}</p></> : <p className="soft">Not about a hearing.</p>}{d.next[0] && <p><span className="soft">Next date:</span> {long(d.next[0].date)}{d.next[0].purpose && `, ${d.next[0].purpose}`}</p>}{d.note && <p className="letter"><span className="soft">To tell the client:</span> {d.note}</p>}</Panel></aside></div>
  </>;
}
