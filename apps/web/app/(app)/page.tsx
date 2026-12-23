"use client";
import { Briefcase, CircleCheck } from "lucide-react";
import Link from "next/link";
import { ReactNode } from "react";
import { day, plural, useApi } from "@/lib/api";
import { Badge, Empty, Head, Loading, Panel, Problem, useMe } from "@/lib/ui";

export default function Dashboard() {
  const me = useMe(), { data, error } = useApi<any[]>("/matters");
  if (error) return <Problem>{error}</Problem>;
  const open = data?.filter((m) => m.status === "open") ?? [], sum = (k: string) => open.reduce((n, m) => n + m[k], 0), todo = open.filter((m) => m.failed || m.unread || m.unchecked);
  const Table = ({ rows, last, cell }: { rows: any[]; last: string; cell: (m: any) => ReactNode }) => <div className="grid"><table className="dash"><thead><tr><th>Case</th><th>Court</th><th>{last}</th><th>Last change</th></tr></thead><tbody>{rows.map((m) => <tr key={m.id}>
    <td className="main"><Link href={`/cases/${m.id}`}>{m.title}</Link><small>{m.case_number || "No case number"}</small></td><td data-l="Court">{m.court || <span className="soft">Not entered</span>}</td><td data-l={last}>{cell(m)}</td><td data-l="Last change" className="when">{day(m.updated_at)}</td></tr>)}</tbody></table></div>;
  return <>
    <Head title="Dashboard" sub={me.role === "partner" ? `Open cases at ${me.firm}` : "Your open cases"}><Link className="button" href="/cases">View all cases</Link></Head>
    {!data ? <Loading /> : <>
      <dl className="figures">{([["Open cases", open.length], ["Pages not read", sum("unread")], ["AI readings to check", sum("unchecked")], ["Files that could not be read", sum("failed")]] as const).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
      <Panel title="Needs action" flush>{todo.length ? <Table rows={todo.slice(0, 10)} last="To do" cell={(m) => <span className="tags">{!!m.failed && <Badge tone="bad">{plural(m.failed, "file")} failed</Badge>}{!!m.unread && <Badge tone="warn">Read {plural(m.unread, "page")}</Badge>}{!!m.unchecked && <Badge tone="info">Check {plural(m.unchecked, "AI reading")}</Badge>}</span>} />
        : <Empty icon={CircleCheck} title="Nothing needs action">Unread scans and AI readings to check are listed here.</Empty>}</Panel>
      <Panel title="Recently changed" flush>{open.length ? <Table rows={open.slice(0, 8)} last="Documents" cell={(m) => m.documents} /> : <Empty icon={Briefcase} title="No open cases"><Link href="/cases">Go to cases</Link></Empty>}</Panel>
    </>}
  </>;
}
