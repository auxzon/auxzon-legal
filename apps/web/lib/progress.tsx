import { plural } from "./api";

type State = "good" | "warn" | "";
/** How far a case has come: papers read, chronology reviewed, a draft approved. Each part is counted from the case itself. */
export function stages(m: any): { name: string; state: State; say: string }[] {
  return [
    { name: "Papers", state: !m.documents ? "" : m.failed || m.unread || m.unchecked ? "warn" : "good", say: !m.documents ? "No papers yet" : m.failed ? `${plural(m.failed, "file")} could not be read` : m.unread ? `${plural(m.unread, "page")} not read` : m.unchecked ? `${plural(m.unchecked, "AI reading")} to check` : "Papers read" },
    { name: "Chronology", state: m.fresh ? "warn" : m.events ? "good" : "", say: m.fresh ? `${plural(m.fresh, "entry", "entries")} to review` : m.events ? "Chronology reviewed" : "No chronology yet" },
    { name: "Drafts", state: !m.drafts ? "" : m.approved < m.drafts ? "warn" : "good", say: !m.drafts ? "No draft yet" : m.approved < m.drafts ? `${plural(m.drafts - m.approved, "draft")} to approve` : "Drafts approved" }];
}
/** Three parts of a bar, with the first thing that is left to do in words. */
export function Stage({ m }: { m: any }) {
  const s = stages(m), next = s.find((x) => x.state === "warn") ?? s.find((x) => !x.state) ?? s[2]!;
  return <span className="staged"><span className="stage" aria-hidden="true">{s.map((x) => <i key={x.name} className={x.state} title={`${x.name}: ${x.say}`} />)}</span><small>{next.say}</small></span>;
}
