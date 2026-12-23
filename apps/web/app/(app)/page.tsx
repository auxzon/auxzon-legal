"use client";
import { ArrowRight, Briefcase, CircleCheck, Sparkles } from "lucide-react";
import Link from "next/link";
import { day, plural, useApi } from "@/lib/api";
import { Badge, Empty, Head, Loading, Panel, Problem, useMe } from "@/lib/ui";

export default function Home() {
  const me = useMe(), { data, error } = useApi<any[]>("/matters");
  if (error) return <Problem>{error}</Problem>;
  const open = data?.filter((m) => m.status === "open") ?? [], sum = (k: string) => open.reduce((n, m) => n + m[k], 0), todo = open.filter((m) => m.failed || m.unread || m.unchecked), check = open.find((m) => m.unchecked), scans = open.find((m) => m.unread);
  const next = check ? { say: `${plural(sum("unchecked"), "AI reading")} ${sum("unchecked") === 1 ? "is" : "are"} waiting for your check`, more: "Compare each one with its page, then save it as checked.", to: check, act: "Start checking" }
    : scans ? { say: `${plural(sum("unread"), "scanned page")} not read yet`, more: "AI can read them once the case allows it. You check the result.", to: scans, act: "Open the case" }
    : { say: "All papers are read and checked", more: "Add documents to a case and their pages are read here.", to: null, act: "Go to cases" };
  return <>
    <Head title="Home" sub={`Signed in to ${me.firm} as ${me.name}`} />
    {!data ? <Loading /> : <>
      {data.length > 0 && <section className="ai-band"><span className="orb"><Sparkles size={20} aria-hidden="true" /></span><div><h2>{next.say}</h2><p>{next.more}</p></div><Link className="button primary" href={next.to ? `/cases/${next.to.id}` : "/cases"}>{next.act}<ArrowRight size={16} /></Link></section>}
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
