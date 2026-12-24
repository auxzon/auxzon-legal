"use client";
import { useApi } from "@/lib/api";
import { Head, Loading, Panel, Problem } from "@/lib/ui";

const KINDS = [["transcribe", "Pages read"], ["chronology", "Chronologies"], ["answer", "Questions"], ["draft", "Drafts"], ["order", "Orders read"], ["update", "Messages"]] as const;
const name = (m: string) => new Date(m + "T00:00:00Z").toLocaleDateString("en-IN", { month: "long", year: "numeric", timeZone: "UTC" });

export default function Usage() {
  const { data: u, error } = useApi("/usage");
  if (!u) return <><Head title="AI usage" />{error ? <Problem>{error}</Problem> : <Loading />}</>;
  const over = u.percent >= 100;
  return <><Head title="AI usage" sub="What your firm has asked AI to do. Only partners see this page" />{!u.ai && <p className="note plain">AI is not set up on this server.</p>}
    <Panel title="This month’s allowance"><div className="gauge"><p><b>{u.percent}% used</b><span className="soft">{name(u.months[0].month)}</span></p>
      <div className={over ? "meter full" : u.percent >= 80 ? "meter near" : "meter"} role="meter" aria-label="Allowance used" aria-valuemin={0} aria-valuemax={100} aria-valuenow={u.percent}><i style={{ width: `${u.percent}%` }} /></div>
      <p className="soft">{over ? "AI work has stopped until next month. Contact Auxzon if you need more before then." : "When it is used up, AI work stops until next month. Partners get an email at 80% and when it is gone."} Papers, search, hearings, tasks and existing drafts are not affected.</p>
      <p className="soft">Long papers use more of the allowance than short ones, so the numbers below do not add up to a fixed share.</p></div></Panel>
    <Panel title="By month" flush><div className="grid"><table className="tight"><thead><tr><th>Month</th>{KINDS.map(([k, l]) => <th key={k} className="num">{l}</th>)}</tr></thead>
      <tbody>{u.months.map((m: any) => <tr key={m.month}><td className="main">{name(m.month)}</td>{KINDS.map(([k, l]) => <td key={k} className="num" data-l={l}>{m[k]}</td>)}</tr>)}</tbody></table></div></Panel>
  </>;
}
