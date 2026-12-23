"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { day, useApi } from "@/lib/api";
import { api, Field, Form, useMe } from "@/lib/ui";

export default function Cases() {
  const me = useMe(), router = useRouter(), { data, error } = useApi<any[]>("/matters"), [add, setAdd] = useState(false), [find, setFind] = useState("");
  const list = data?.filter((m) => (m.title + m.case_number + m.court).toLowerCase().includes(find.toLowerCase()));
  return <>
    <div className="head"><h1>Cases</h1>{["partner", "senior", "junior"].includes(me.role) && <button className="go" onClick={() => setAdd(!add)}>{add ? "Close" : "New case"}</button>}</div>
    {add && <div className="panel"><Form label="Create case" submit={async (v) => router.push("/cases/" + (await api("/matters", "POST", v)).id)}>
      <Field label="Name of the case" name="title" maxLength={300} placeholder="Biju Mathew v. Suma Devi" autoFocus />
      <div className="two"><Field label="Case number" name="caseNumber" required={false} maxLength={100} /><Field label="Court" name="court" required={false} maxLength={200} /><Field label="We act for" name="side" required={false} maxLength={100} /></div>
    </Form></div>}
    {error && <p className="error" role="alert">{error}</p>}
    {!!data?.length && <label className="field">Search<input type="search" value={find} onChange={(e) => setFind(e.target.value)} /></label>}
    {list?.map((m) => <div className="row" key={m.id}><div><Link className="title" href={"/cases/" + m.id}>{m.title}</Link>{m.restricted && <span className="tag">Restricted</span>}{m.status === "closed" && <span className="tag">Closed</span>}<small>{[m.case_number, m.court, m.side && "for the " + m.side.toLowerCase()].filter(Boolean).join(", ")}</small></div><small>{m.documents} document{m.documents === 1 ? "" : "s"}, changed {day(m.updated_at)}</small></div>)}
    {data && !list?.length && <p className="soft">{data.length ? "No case matches." : me.role === "intern" || me.role === "assistant" ? "No cases yet. You will see a case here once someone assigns you to it." : "No cases yet. Create the first one."}</p>}
  </>;
}
