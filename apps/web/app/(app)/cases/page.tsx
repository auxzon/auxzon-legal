"use client";
import { ArrowDown, ArrowUp, BookOpen, Briefcase, ChevronDown, Lock, Plus, Scale, Search } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { day, useApi } from "@/lib/api";
import { short } from "@/lib/hearings";
import { CASE_TYPES, CaseType } from "@/lib/case";
import { Stage } from "@/lib/progress";
import { api, Avatar, Badge, Dialog, Empty, Field, Form, Head, Loading, Menu, Problem, useAction, useMe, useNew } from "@/lib/ui";

const COLS = [["title", "Case"], ["court", "Court"], ["next", "Next hearing"], [null, "People"], ["documents", "Documents"], [null, "Progress"], ["updated_at", "Last change"]] as const;
export default function Page() { return <Suspense><FromSearch /></Suspense>; }
function FromSearch() { const q = useSearchParams().get("q") ?? ""; return <Cases key={q} start={q} />; }
function Cases({ start }: { start: string }) {
  const me = useMe(), router = useRouter(), { data, error } = useApi<any[]>("/matters"), [add, setAdd] = useState(false), [find, setFind] = useState(start), [type, setType] = useState(""), [show, setShow] = useState(start ? "all" : "open"), [sort, setSort] = useState<{ by: string; up: boolean }>({ by: "updated_at", up: false });
  const lawyer = ["partner", "senior", "junior"].includes(me.role), count = (s: string) => data?.filter((m) => s === "all" || m.status === s).length ?? 0;
  const list = data?.filter((m) => (show === "all" || m.status === show) && (!type || m.kind === type) && [m.title, m.kind, m.case_number, m.court, m.side].join(" ").toLowerCase().includes(find.trim().toLowerCase()))
    .sort((a, b) => { const x = a[sort.by] ?? "9", y = b[sort.by] ?? "9", c = typeof x === "number" ? x - y : String(x).localeCompare(String(y)); return sort.up ? c : -c; });
  const a = useAction(), lead = !me.supportUntil && (me.role === "partner" || me.role === "senior"), sample = () => a.run(async () => router.push("/cases/" + (await api("/sample-case", "POST")).id));
  useNew(() => lawyer && setAdd(true));
  const button = lawyer && <button className="primary" onClick={() => setAdd(true)}><Plus size={17} />New case</button>;
  return <>
    <Head title="Cases" sub={me.role === "partner" ? "Every case in the firm, except restricted ones you are not on" : "The cases you are assigned to"}>{button}{lead && !!data?.length && !data.some((m) => m.sample) && <Menu label="More ways to add a case" items={[{ label: "Add the sample case", icon: BookOpen, run: sample }]} />}</Head>
    {a.busy && <p className="note info" role="status">Adding the sample case. It takes a few seconds.</p>}{a.note}
    {add && <Dialog title="New case" onClose={() => setAdd(false)}><Form label="Create case" onCancel={() => setAdd(false)} submit={async (v) => router.push("/cases/" + (await api("/matters", "POST", v)).id)}>
      <div className="two"><Field wide label="Name of the case" name="title" maxLength={300} placeholder="Biju Mathew v. Suma Devi" autoFocus />
        <Field label="Case number" name="caseNumber" optional maxLength={100} placeholder="O.S. No. 412 of 2026" /><Field label="We act for" name="side" optional maxLength={100} placeholder="Defendant" /><Field label="Court" name="court" optional maxLength={200} /><CaseType /></div>
    </Form></Dialog>}
    {error && <Problem>{error}</Problem>}
    {!data ? !error && <Loading /> : !data.length ? <section className="panel"><Empty icon={Briefcase} title="No cases yet">{lawyer ? <><p>Create a case, then add its papers. {lead && "Or look around first in a sample case, where everything is invented and already prepared."}</p><div className="acts">{button}{lead && <button disabled={a.busy} onClick={sample}><BookOpen size={17} />Add the sample case</button>}</div></> : "You will see a case here once someone assigns you to it."}</Empty></section> : <>
      <div className="bar"><div className="seg" role="group" aria-label="Which cases">{[["open", "Open"], ["closed", "Closed"], ["all", "All"]].map(([k, l]) => <button key={k} aria-pressed={show === k} onClick={() => setShow(k!)}>{l} <span>{count(k!)}</span></button>)}</div>
        {data.some((m) => m.kind) && <span className="select pick"><select aria-label="Type of case" value={type} onChange={(e) => setType(e.target.value)}><option value="">All types</option>{CASE_TYPES.filter((t) => data.some((m) => m.kind === t)).map((t) => <option key={t}>{t}</option>)}</select><ChevronDown size={16} aria-hidden="true" /></span>}
        <label className="search"><Search size={16} aria-hidden="true" /><input type="search" aria-label="Filter this list" placeholder="Filter by name, number or court" value={find} onChange={(e) => setFind(e.target.value)} /></label></div>
      <div className="grid"><table className="brief"><thead><tr>{COLS.map(([k, l]) => <th key={l} className={k === "documents" ? "num" : l === "People" ? "extra" : ""} aria-sort={k && sort.by === k ? (sort.up ? "ascending" : "descending") : undefined}>{k ? <button onClick={() => setSort({ by: k, up: sort.by === k ? !sort.up : k !== "updated_at" && k !== "documents" })}>{l}{sort.by === k && (sort.up ? <ArrowUp size={13} /> : <ArrowDown size={13} />)}</button> : l}</th>)}</tr></thead>
        <tbody>{list!.map((m) => <tr key={m.id}>
          <td className="main"><span className="file tile" aria-hidden="true"><Scale size={17} /></span><Link href={"/cases/" + m.id}>{m.title}</Link>{m.restricted && <Lock size={13} role="img" aria-label="Restricted" />}{m.sample && <Badge tone="info">Sample</Badge>}{m.status === "closed" && <Badge>Closed</Badge>}<small>{m.kind && `${m.kind}, `}{m.case_number || "No case number"}{m.side && `, for the ${m.side.toLowerCase()}`}</small></td>
          <td data-l="Court">{m.court || <span className="soft">Not entered</span>}</td><td data-l="Next" className="when">{m.next ? short(m.next) : <span className="soft">No date</span>}</td>
          <td data-l="People" className="extra"><span className="stack" title={m.people.join(", ")}>{m.people.slice(0, 3).map((p: string, i: number) => <Avatar key={i} name={p} />)}{m.people.length > 3 && <small>+{m.people.length - 3}</small>}<span className="hide">{m.people.join(", ")}</span></span></td>
          <td data-l="Documents" className="num">{m.documents}</td>
          <td data-l="Progress"><Stage m={m} /></td>
          <td data-l="Last change" className="when">{day(m.updated_at)}</td></tr>)}</tbody></table>
        {!list!.length && <Empty icon={Search} title="No case matches">{find || type ? "Try fewer words or another type." : `There are no ${show} cases.`}</Empty>}</div>
    </>}
  </>;
}
