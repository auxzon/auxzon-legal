"use client";
import { ArrowRight, Briefcase, CircleCheck } from "lucide-react";
import Link from "next/link";
import { day, plural, useApi } from "@/lib/api";
import { Badge, Empty, Head, Loading, Panel, Problem, useMe } from "@/lib/ui";

export default function Home() {
  const me = useMe(), { data, error } = useApi<any[]>("/matters");
  if (error) return <Problem>{error}</Problem>;
  const open = data?.filter((m) => m.status === "open") ?? [], sum = (k: string) => open.reduce((n, m) => n + m[k], 0), todo = open.filter((m) => m.failed || m.unread || m.unchecked);
  return <>
    <Head title="Home" sub={`Signed in to ${me.firm} as ${me.name}`} />
    {!data ? <Loading /> : <>
      <dl className="figures">{([["Open cases", open.length], ["Pages not read", sum("unread")], ["AI readings to check", sum("unchecked")], ["Files that could not be read", sum("failed")]] as const).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
      <div className="cols even">
        <Panel title="Needs attention" flush>{todo.length ? <ul className="list">{todo.slice(0, 8).map((m) => <li key={m.id}><Link href={`/cases/${m.id}`}><span><b>{m.title}</b><small>{m.case_number || "No case number"}</small></span>
          <span className="tags">{!!m.failed && <Badge tone="bad">{plural(m.failed, "file")} failed</Badge>}{!!m.unread && <Badge tone="warn">{plural(m.unread, "page")} not read</Badge>}{!!m.unchecked && <Badge tone="info">{m.unchecked} to check</Badge>}</span></Link></li>)}</ul>
          : <Empty icon={CircleCheck} title="Nothing is waiting">Unread scans and AI readings to check appear here.</Empty>}</Panel>
        <Panel title="Recently changed cases" flush action={data.length > 0 && <Link className="more" href="/cases">All cases <ArrowRight size={15} /></Link>}>{open.length ? <ul className="list">{open.slice(0, 8).map((m) => <li key={m.id}><Link href={`/cases/${m.id}`}><span><b>{m.title}</b><small>{m.court || m.case_number || "No court entered"}</small></span><small>{day(m.updated_at)}</small></Link></li>)}</ul>
          : <Empty icon={Briefcase} title="No open cases"><Link href="/cases">Go to cases</Link></Empty>}</Panel>
      </div>
    </>}
  </>;
}
