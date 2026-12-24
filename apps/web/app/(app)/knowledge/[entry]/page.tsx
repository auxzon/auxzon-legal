"use client";
import { BadgeCheck, Copy, Pencil, Trash2 } from "lucide-react";
import { useParams, useRouter } from "next/navigation";
import { useState } from "react";
import { day, useApi } from "@/lib/api";
import { EntryDialog, KIND } from "@/lib/knowledge";
import { api, Badge, Head, Loading, Menu, Panel, Problem, useAction, useMe, useTools } from "@/lib/ui";

export default function Entry() {
  const { entry } = useParams<{ entry: string }>(), base = `/knowledge/${entry}`, me = useMe(), router = useRouter(), { toast, confirm } = useTools(), a = useAction(), { data: d, error, reload } = useApi(base), [edit, setEdit] = useState(false);
  if (error && !d) return <Problem>{error === "Not found." ? "This entry does not exist, or a partner has not approved it yet." : error}</Problem>;
  if (!d) return <Loading />;
  const boss = me.role === "partner", lawyer = boss || me.role === "senior" || me.role === "junior", law = d.kind === "judgment", may = boss || (lawyer && d.mine), pass = (what: "approve" | "check", done: string) => async () => { try { await api(`${base}/${what}`, "POST", { rev: d.rev }); toast(done); } finally { await reload(); } };
  const approve = () => confirm({ title: "Approve this entry?", safe: true, action: "Approve", run: pass("approve", "Approved"), body: <>Everyone in your firm will be able to read it, including people who are not on the case it came from. Approve it only if you have read all of it and it has no client’s name or details.{!!d.found.length && <> <b>It has {d.found.join(", ")}.</b></>}</> });
  const check = () => confirm({ title: "Mark this judgment as checked?", safe: true, action: "Mark as checked", run: pass("check", "Marked as checked"), body: "Do this only if you have opened the judgment itself and compared this entry with it. Your name and today’s date are shown to everyone who reads it." });
  return <>
    <Head title={d.title} crumbs={[["/knowledge", "Knowledge base"]]} tags={<><Badge tone={d.approver ? "good" : "warn"}>{d.approver ? "Approved" : "Waiting for a partner"}</Badge>{law && <Badge tone={d.checker ? "good" : "bad"}>{d.checker ? "Checked against source" : "Not checked"}</Badge>}</>}>
      {law && !d.checker && lawyer && <button onClick={check}><BadgeCheck size={16} />Mark as checked</button>}{boss && !d.approver && <button className="primary" onClick={approve}><BadgeCheck size={16} />Approve</button>}
      {may && <Menu label="Actions for this entry" items={[{ label: "Edit", icon: Pencil, run: () => setEdit(true) }, ...(boss || !d.approver ? [{ label: "Delete", icon: Trash2, danger: true, run: () => confirm({ title: `Delete ${d.title}?`, body: "It will be deleted for the whole firm. This cannot be undone.", action: "Delete", run: async () => { await api(base, "DELETE"); toast("Entry deleted"); router.push("/knowledge"); } }) }] : [])]} />}</Head>
    {a.note}
    {law && !d.checker && <p className="note bad">Nobody has compared this with the judgment itself. Do not cite it until an advocate has.</p>}
    {!!d.found.length && <p className="note bad">This has names or case numbers from your firm’s cases: {d.found.join(", ")}. Take them out before it is approved.</p>}
    {!d.approver && <p className="note warnish">{boss ? "Only you, other partners and the person who added this can see it until it is approved." : "Only you and the partners can see this until a partner approves it."}</p>}
    <div className="cols"><div><Panel title={KIND[d.kind]!} action={<button onClick={() => a.run(async () => { await navigator.clipboard.writeText(d.text); toast("Copied"); })}><Copy size={15} />Copy text</button>}><p className="text letter">{d.text}</p></Panel></div>
      <aside><Panel title="Details"><dl className="facts">{([["Source", d.source], ["Added by", `${d.by}, ${day(d.at)}`], ["Approved by", d.approver && `${d.approver}, ${day(d.approvedAt)}`], ["Checked by", d.checker && `${d.checker}, ${day(d.checkedAt)}`]] as [string, string | null][]).filter(([, v]) => v).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl></Panel></aside></div>
    {edit && <EntryDialog old={d} onClose={async (x) => { setEdit(false); if (x) { await reload(); toast("Saved. A partner must approve it again."); } }} />}
  </>;
}
