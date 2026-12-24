"use client";
import { Check, ChevronDown, Pencil, Trash2, Undo2, Upload } from "lucide-react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useState } from "react";
import { day, moment, useApi } from "@/lib/api";
import { long } from "@/lib/hearings";
import { State, TaskDialog } from "@/lib/tasks";
import { api, Avatar, CaseTabs, Dialog, Form, Head, Loading, Menu, Panel, Problem, useMe, useTools } from "@/lib/ui";

const DID: Record<string, string> = { submitted: "handed in the work", returned: "returned it", approved: "approved it", comment: "commented" };
export default function TaskPage() {
  const { id, task } = useParams<{ id: string; task: string }>(), base = `/matters/${id}/tasks/${task}`, me = useMe(), router = useRouter(), { toast, confirm } = useTools(), { data: t, error, reload } = useApi(base), { data: m } = useApi(`/matters/${id}`), [open, setOpen] = useState<"submitted" | "returned" | "approved" | "edit" | null>(null), [n, setN] = useState(0);
  if (error && !t) return <Problem>{error === "Not found." ? "This task does not exist, or it is not for you to see." : error}</Problem>;
  if (!t || !m) return <Loading />;
  const lead = me.role === "partner" || me.role === "senior", owns = lead || (t.given && me.role === "junior"), live = m.status === "open", step = async (step: string, v: object, said: string) => { await api(`${base}/step`, "POST", { step, ...v }); setOpen(null); await reload(); toast(said); };
  const approve = live && t.review && (t.status === "submitted" || (t.mine && t.status !== "approved")), back = live && t.review && !t.mine && (t.status === "submitted" || t.status === "approved"), hand = live && t.mine && !t.given && (t.status === "open" || t.status === "returned");
  return <>
    <Head title={t.title} crumbs={[["/cases", "Cases"], [`/cases/${id}`, m.title], [`/cases/${id}/tasks`, "Tasks"]]} tags={<State t={t} />}>
      {back && <button onClick={() => setOpen("returned")}><Undo2 size={16} />Return</button>}{approve && <button className="primary" onClick={() => setOpen("approved")}><Check size={17} />{t.mine ? "Mark as done" : "Approve"}</button>}{hand && <button className="primary" onClick={() => setOpen("submitted")}><Upload size={16} />Hand in</button>}
      {owns && <Menu label="Actions for this task" items={[...(live && t.status !== "approved" ? [{ label: "Change", icon: Pencil, run: () => setOpen("edit") }] : []), { label: "Delete", icon: Trash2, danger: true, run: () => confirm({ title: "Delete this task?", body: "The task and everything written on it will be deleted for good. Papers and drafts handed in stay on the case.", action: "Delete task", run: async () => { await api(base, "DELETE"); toast("Task deleted"); router.push(`/cases/${id}/tasks`); } }) }]} />}</Head>
    <CaseTabs id={id} />
    <div className="cols"><div>
      <Panel title="What to do">{t.body ? <p className="text">{t.body}</p> : <p className="soft">Nothing more was written.</p>}</Panel>
      <Panel title="History" flush>{!!t.notes.length && <ul className="list notes">{t.notes.map((x: any) => <li key={x.id}><Avatar name={x.by} /><span><span><b>{x.by}</b> {DID[x.kind]} <small>{moment(x.at)}</small></span>{x.text && <span className="said">{x.text}</span>}{x.work && <Link href={x.document ? `/cases/${id}/documents/${x.document}` : `/cases/${id}/drafts/${x.draft}`}>{x.work}</Link>}</span></li>)}</ul>}
        <div className="pad" key={n}><Form label="Add comment" submit={async (v) => { await step("comment", v, "Comment added"); setN(n + 1); }}><label className="field"><span>Comment</span><textarea name="text" rows={2} maxLength={4000} required /><small>Seen by the two of you, and by partners and seniors who can open the case. Not sent to AI.</small></label></Form></div></Panel>
    </div><aside><Panel title="Details"><dl className="facts">{[["For", t.mine ? "You" : t.for], ["Given by", t.given ? "You" : t.by], ["Due", t.due ? long(t.due) : "No date"], ["Given on", day(t.created_at)]].map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
      {t.away && t.status !== "approved" && <p className="about">{t.for} is no longer on this case. Give the task to someone else.</p>}</Panel></aside></div>
    {open === "edit" && <TaskDialog matter={id} people={m.people} old={t} onClose={async (ok) => { setOpen(null); if (ok) { await reload(); toast("Task saved"); } }} />}
    {open === "submitted" && <Dialog title="Hand in your work" onClose={() => setOpen(null)}><Form label="Hand in" onCancel={() => setOpen(null)} submit={({ work, ...v }) => step("submitted", { ...v, ...(work && { [work[0] === "d" ? "documentId" : "draftId"]: work.slice(2) }) }, "Handed in")}>
      <label className="field"><span>Your work<em> (optional)</em></span><span className="select"><select name="work" defaultValue=""><option value="">Nothing attached</option>{!!t.work.documents.length && <optgroup label="Documents">{t.work.documents.map((d: any) => <option key={d.id} value={"d:" + d.id}>{d.title}</option>)}</optgroup>}{!!t.work.drafts.length && <optgroup label="Drafts">{t.work.drafts.map((d: any) => <option key={d.id} value={"r:" + d.id}>{d.title}</option>)}</optgroup>}</select><ChevronDown size={16} aria-hidden="true" /></span><small>To attach a new file, add it to the case’s documents first.</small></label>
      <label className="field"><span>Note<em> (optional)</em></span><textarea name="text" rows={4} maxLength={4000} autoFocus /></label></Form></Dialog>}
    {open === "returned" && <Dialog title="Return this task" onClose={() => setOpen(null)}><Form label="Return" onCancel={() => setOpen(null)} submit={(v) => step("returned", v, "Returned")}><label className="field"><span>What has to be changed</span><textarea name="text" rows={4} maxLength={4000} required autoFocus /></label></Form></Dialog>}
    {open === "approved" && <Dialog title={t.mine ? "Mark as done?" : "Approve this work?"} onClose={() => setOpen(null)}><Form label={t.mine ? "Mark as done" : "Approve"} onCancel={() => setOpen(null)} submit={(v) => step("approved", v, t.mine ? "Done" : "Approved")}>{!t.mine && <p className="soft">Your name is recorded. This does not approve a draft for court. That is done on the draft itself.</p>}<label className="field"><span>Note<em> (optional)</em></span><textarea name="text" rows={3} maxLength={4000} /></label></Form></Dialog>}
  </>;
}
