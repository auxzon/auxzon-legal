"use client";
import { Download, Trash2 } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { day, moment, plural, useApi } from "@/lib/api";
import { api, Head, Loading, Panel, Problem, useAction, useTools, WithCode } from "@/lib/ui";

export default function Data() {
  const { data: f, error, reload } = useApi("/firm"), a = useAction(), { toast } = useTools(), [open, setOpen] = useState<"copy" | "close" | null>(null);
  if (!f) return <><Head title="Data and retention" />{error ? <Problem>{error}</Problem> : <Loading />}</>;
  const act = (path: string, method: string, said: string, body?: object) => a.run(async () => { await api(path, method, body); await reload(); toast(said); });
  return <><Head title="Data and retention" sub="What the firm keeps, for how long, and who else can see it" />{a.note}
    <div className="narrow">
      <Panel title="Closed cases" flush><ul className="list set">
        <li><span><b>Keep closed cases for</b><small>After this, a closed case is listed here for a partner to decide. Nothing is deleted by itself. Ask your lawyer or Bar Council what applies to you.</small></span>
          <select aria-label="Keep closed cases for" value={f.keep_years ?? ""} disabled={a.busy} onChange={(e) => act("/firm", "PATCH", "Saved", { keepYears: e.target.value ? Number(e.target.value) : null })}><option value="">Not decided</option>{Array.from({ length: 30 }, (_, i) => <option key={i} value={i + 1}>{plural(i + 1, "year")}</option>)}</select></li>
        {f.past.map((c: any) => <li key={c.id}><span><b>{c.title}</b><small>{[c.case_number, `Closed ${day(c.closed_at)}`].filter(Boolean).join(", ")}. Past the period.</small></span><Link className="button" href={`/cases/${c.id}`}>Review</Link></li>)}
      </ul></Panel>
      {!!f.leaving.length && <Panel title="Going to be deleted" flush><ul className="list set">{f.leaving.map((c: any) => <li key={c.id}><span><b>{c.title}</b><small>On {day(c.delete_after)}. Asked by {c.by ?? "a partner"}.</small></span><button disabled={a.busy} onClick={() => act(`/matters/${c.id}/delete/cancel`, "POST", "The case will be kept")}>Keep</button></li>)}</ul></Panel>}
      <Panel title="Support access" flush={!!f.support.length}>{f.support.length ? <ul className="list set">{f.support.map((s: any) => <li key={s.id}><span><b>{s.title}</b><small>Until {moment(s.expires_at)}. Allowed by {s.by}.</small></span><button disabled={a.busy} onClick={() => act(`/matters/${s.id}/support`, "DELETE", "Support access ended")}>End</button></li>)}</ul> : <p className="soft">Our support team cannot open any of your cases. If you need help with one, a partner can allow it from that case’s page.</p>}</Panel>
      <Panel title="The whole firm" flush><ul className="list set">
        <li><span><b>Download everything</b><small>{plural(f.cases, "case")} with {plural(f.documents, "document")}, your formats, team and activity log in one ZIP file.{f.hidden > 0 && ` ${plural(f.hidden, "restricted case")} you are not on will be left out.`}</small></span><button onClick={() => setOpen("copy")}><Download size={16} />Download</button></li>
        <li><span><b>Delete the firm’s account</b><small>{f.delete_after ? `Everything will be deleted on ${day(f.delete_after)}. Asked by ${f.delete_by ?? "a partner"}.` : "Deletes every case, paper and person after 30 days."}</small></span>
          {f.delete_after ? <button className="primary" disabled={a.busy} onClick={() => a.run(async () => { await api("/firm/delete/cancel", "POST"); location.reload(); })}>Keep the account</button> : <button onClick={() => setOpen("close")}><Trash2 size={16} />Delete account</button>}</li>
      </ul></Panel>
    </div>
    {open === "copy" && <WithCode title="Download everything" label="Download" onClose={() => setOpen(null)} run={async () => { location.href = "/api/firm/export"; toast("The download is starting. A large firm can take a while."); }}>
      <p>The file holds every paper you can see, and it is <b>not encrypted</b>. Keep it somewhere safe.</p></WithCode>}
    {open === "close" && <WithCode title="Delete the firm’s account?" label="Delete in 30 days" onClose={() => setOpen(null)} run={async () => { await api("/firm/delete", "POST"); location.reload(); }}>
      <p>All {plural(f.cases + f.hidden, "case")}, every paper, draft and format, the activity log and everyone’s sign-in will be deleted for good after 30 days. We keep only our invoices to you, because tax law asks for it.</p>{f.hidden > 0 && <p>This includes {plural(f.hidden, "restricted case")} that you cannot see.</p>}<p className="soft">Everyone in the firm gets an email now. Any partner can stop this until then. Encrypted backups expire later.</p></WithCode>}
  </>;
}
