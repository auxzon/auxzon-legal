"use client";
import { FilePen, Plus, Sparkles } from "lucide-react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { day, plural, useApi, working } from "@/lib/api";
import { api, Badge, CaseTabs, Dialog, Empty, Form, Head, Loading, Panel, Problem, Select, useMe } from "@/lib/ui";

export default function Drafts() {
  const { id } = useParams<{ id: string }>(), me = useMe(), { data: c, error, reload } = useApi(`/matters/${id}/drafts`), { data: f } = useApi("/formats"), [open, setOpen] = useState(false);
  const lawyer = ["partner", "senior", "junior"].includes(me.role), busy = c?.drafts.some((d: any) => working(d));
  useEffect(() => { if (!busy) return; const t = setInterval(reload, 2000); return () => clearInterval(t); }, [busy, reload]);
  if (error && !c) return <Problem>{error === "Not found." ? "This case does not exist, or you are not assigned to it." : error}</Problem>;
  if (!c || !f) return <Loading />;
  const label = (k: string) => f.kinds.find((x: any) => x.kind === k)?.label, can = lawyer && c.ai && c.ai_allowed;
  return <>
    <Head title={c.title} crumbs={[["/cases", "Cases"]]} sub={[c.case_number, c.court].filter(Boolean).join(", ")}>{can && c.accepted > 0 && <button className="primary" onClick={() => setOpen(true)}><Plus size={16} />New draft</button>}</Head>
    <CaseTabs id={id} />
    {!c.ai ? <p className="note plain">AI is not set up on this server.</p> : !c.ai_allowed && <p className="note plain">AI is off for this case. A partner or senior advocate can allow it on the Documents page.</p>}
    {can && !c.accepted && <p className="note plain">A draft uses only what your team has accepted. <Link href={`/cases/${id}/chronology`}>Accept events on the Chronology page</Link> first.</p>}
    <Panel flush>{!c.drafts.length ? <Empty icon={FilePen} title="No drafts yet"><p>A first draft in your format, with a source for each fact and gaps marked for you to fill.</p></Empty>
      : <ul className="list">{c.drafts.map((d: any) => <li key={d.id}><Link href={`/cases/${id}/drafts/${d.id}`}><span><b>{label(d.kind)}</b><small>{d.n ? `Version ${d.n}, ${d.origin === "ai" ? "by AI" : `saved by ${d.saved_by}`}, ${day(d.saved_at)}` : `Started by ${d.by}, ${day(d.created_at)}`}. Format: {d.format_name}</small></span>
        {working(d) ? <Badge tone="info" busy>Drafting</Badge> : !d.n ? <Badge tone="bad">Not finished</Badge> : d.approved_by ? <Badge tone="good">Approved by {d.approved_by}</Badge> : <Badge tone="warn">{d.ever ? "Changed since approval" : "Not approved"}</Badge>}</Link></li>)}</ul>}</Panel>
    {open && <Start id={id} c={c} f={f} onClose={() => setOpen(false)} />}
  </>;
}
function Start({ id, c, f, onClose }: { id: string; c: any; f: any; onClose: () => void }) {
  const router = useRouter(), [kind, setKind] = useState(/plaint|petition|applicant/i.test(c.side) ? "plaint" : "written_statement"), need = f.kinds.find((k: any) => k.kind === kind)?.answers;
  const mine = f.formats.filter((x: any) => x.kind === kind && x.approved_by), papers = c.documents.filter((d: any) => !d.do_not_quote && !d.no_ai && d.pages && !d.unread);
  return <Dialog title="New draft" onClose={onClose}><Form label="Send to AI" onCancel={onClose} submit={async (v) => { const r = await api(`/matters/${id}/drafts`, "POST", { ...v, kind }); router.push(`/cases/${id}/drafts/${r.id}`); }}>
    <Select label="Document" value={kind} onChange={(e) => setKind(e.target.value)}>{f.kinds.map((k: any) => <option key={k.kind} value={k.kind}>{k.label}</option>)}</Select>
    <Select key={kind} label="Format" name="format">{mine.map((x: any) => <option key={x.id} value={x.id}>{x.name}</option>)}<option value="standard">Standard outline</option></Select>
    {need && (papers.length ? <Select key={"a" + kind} label={`The ${need} being answered`} name="answers" required defaultValue=""><option value="" disabled>Choose a document</option>{papers.map((d: any) => <option key={d.id} value={d.id}>{d.title}</option>)}</Select>
      : <p className="note plain">No document can be used as the {need}. It must be fully read, not kept from AI and not marked “Do not quote”.</p>)}
    <label className="field"><span>Instructions<em> (optional)</em></span><textarea name="note" rows={4} maxLength={4000} placeholder="For example: Deny the payment of June 2025. Ask for costs." /></label>
    <p className="soft">These go to the outside AI service: {plural(c.accepted, "accepted event")}, the accepted parties and disputes, the format{need ? `, the full ${need}` : ""} and your instructions. Entries resting on a “Do not quote” paper are left out{c.fresh > 0 && `, and so ${c.fresh === 1 ? "is" : "are"} ${plural(c.fresh, "entry", "entries")} nobody has reviewed`}.</p>
  </Form></Dialog>;
}
