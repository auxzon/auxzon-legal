"use client";
import { Dictate } from "@/lib/dictate";
import { FileCheck, FilePen, Plus } from "lucide-react";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { day, plural, useApi, working } from "@/lib/api";
import { CaseHead, noCase } from "@/lib/case";
import { DraftKind, Kinds, StartCheck } from "@/lib/check";
import { api, Badge, Dialog, Empty, Form, Loading, Panel, Problem, Select, useMe } from "@/lib/ui";

export default function Page() { return <Suspense><Drafts /></Suspense>; }
function Drafts() {
  const router = useRouter(), asked = useSearchParams().get("check") === "1", [check, setCheck] = useState(asked), { id } = useParams<{ id: string }>(), me = useMe(), { data: c, error, reload } = useApi(`/matters/${id}/drafts`), { data: f } = useApi("/formats"), [open, setOpen] = useState(false);
  const lawyer = ["partner", "senior", "junior"].includes(me.role), busy = c?.drafts.some((d: any) => working(d));
  useEffect(() => { if (!busy) return; const t = setInterval(reload, 2000); return () => clearInterval(t); }, [busy, reload]);
  if (error && !c) return <Problem>{noCase(error)}</Problem>;
  if (!c || !f) return <><CaseHead id={id} tab="Drafts" /><Loading /></>;
  const label = (k: string) => f.kinds.find((x: any) => x.kind === k)?.label, can = lawyer && c.ai && c.ai_allowed;
  return <>
    <CaseHead id={id} tab="Drafts">{can && <><button onClick={() => setCheck(true)}><FileCheck size={16} />Check a draft</button><button className="primary" onClick={() => setOpen(true)}><Plus size={16} />New draft</button></>}</CaseHead>
    {!c.ai ? <p className="note plain">AI is not set up on this server.</p> : !c.ai_allowed && <p className="note plain">AI is off for this case. A partner or senior advocate can allow it on the Overview page.</p>}
    {can && !c.accepted && <p className="note plain">A draft uses only what your team has accepted. <Link href={`/cases/${id}/chronology`}>Accept events on the Chronology page</Link> first. An agreement can be made from your instructions alone.</p>}
    <Panel flush>{!c.drafts.length ? <Empty icon={FilePen} title="No drafts yet"><p>A first draft in your format, with a source for each fact and gaps marked for you to fill.</p></Empty>
      : <ul className="list">{c.drafts.map((d: any) => <li key={d.id}><Link href={`/cases/${id}/drafts/${d.id}`}><span><b>{label(d.kind)}</b><small>{d.n ? `Version ${d.n}, ${d.origin === "ai" ? "by AI" : `saved by ${d.saved_by}`}, ${day(d.saved_at)}` : `Started by ${d.by}, ${day(d.created_at)}`}. Format: {d.format_name}</small></span>
        {working(d) ? <Badge tone="info" busy>Drafting</Badge> : !d.n ? <Badge tone="bad">Not finished</Badge> : d.approved_by ? <Badge tone="good">Approved by {d.approved_by}</Badge> : <Badge tone="warn">{d.ever ? "Changed since approval" : "Not approved"}</Badge>}</Link></li>)}</ul>}</Panel>
    {!!c.checks.length && <Panel title="Drafts made elsewhere" note="Papers of yours that AI has checked. They stay with the documents" flush><ul className="list">{c.checks.map((x: any) => <li key={x.doc}><Link href={`/cases/${id}/documents/${x.doc}?view=check`}><span><b>{x.title}</b><small>Checked by AI on {day(x.at)}</small></span>{x.state === "checked" ? <Badge tone="good">Looked at by {x.by}</Badge> : <Badge tone="warn">To look at</Badge>}</Link></li>)}</ul></Panel>}
    {check && can && <StartCheck id={id} onClose={() => setCheck(false)} done={(doc) => router.push(`/cases/${id}/documents/${doc}?view=check`)} />}
    {open && <Start id={id} c={c} f={f} onClose={() => setOpen(false)} />}
  </>;
}
const HINT: Record<string, string> = { agreement: "For example: Rent of the ground floor for 11 months from 1 February 2027, Rs. 14,000 a month. We act for the owner.", case_brief: "For example: Keep it to two pages. The hearing is about the injunction.", opinion: "For example: Can the buyer force the sale? Must the advance be returned?", bail: "For example: The petitioner is the only earning member and will surrender the passport.", maintenance: "For example: Ask for Rs. 15,000 a month for the wife and Rs. 8,000 for the child.", divorce: "For example: Rely only on what happened after June 2024. Do not mention the child’s school.", submissions: "For example: Deal with readiness first, then the June receipt." };
function Start({ id, c, f, onClose }: { id: string; c: any; f: any; onClose: () => void }) {
  const router = useRouter(), [kind, setKind] = useState(!c.accepted ? "agreement" : /plaint|petition|applicant/i.test(c.side) ? "plaint" : "written_statement"), kinds = (f.kinds as DraftKind[]).filter((k) => c.accepted || k.alone), its = kinds.find((k) => k.kind === kind), need = its?.answers;
  const mine = f.formats.filter((x: any) => x.kind === kind && x.approved_by), papers = c.documents.filter((d: any) => !d.do_not_quote && !d.no_ai && !d.own_draft && d.pages && !d.unread);
  return <Dialog title="New draft" onClose={onClose}><Form label="Send to AI" onCancel={onClose} submit={async (v) => { const r = await api(`/matters/${id}/drafts`, "POST", { ...v, kind }); router.push(`/cases/${id}/drafts/${r.id}`); }}>
    <Select label="Document" value={kind} onChange={(e) => setKind(e.target.value)}><Kinds list={kinds} /></Select>
    <Select key={kind} label="Format" name="format">{mine.map((x: any) => <option key={x.id} value={x.id}>{x.name}</option>)}<option value="standard">Standard outline</option></Select>
    {need && (papers.length ? <Select key={"a" + kind} label={`The ${need} being answered`} name="answers" required defaultValue=""><option value="" disabled>Choose a document</option>{papers.map((d: any) => <option key={d.id} value={d.id}>{d.title}</option>)}</Select>
      : <p className="note plain">No document can be used as the {need}. It must be fully read, not kept from AI and not marked “Do not quote”.</p>)}
    <label className="field"><span>Instructions{c.accepted > 0 && <em> (optional)</em>}</span><textarea name="note" rows={4} maxLength={4000} required={!c.accepted} placeholder={HINT[kind] ?? "For example: Deny the payment of June 2025. Ask for costs."} /></label>
    <Dictate id={id} />
    <p className="soft">These go to the outside AI service: {plural(c.accepted, "accepted event")}, the accepted parties and disputes, the format{need ? `, the full ${need}` : ""} and your instructions. Entries resting on a “Do not quote” paper are left out{c.fresh > 0 && `, and so ${c.fresh === 1 ? "is" : "are"} ${plural(c.fresh, "entry", "entries")} nobody has reviewed`}.</p>
  </Form></Dialog>;
}
