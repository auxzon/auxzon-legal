"use client";
import { ListChecks, Plus } from "lucide-react";
import { useState } from "react";
import { useApi } from "@/lib/api";
import { Task, TaskDialog, TaskTable } from "@/lib/tasks";
import { Empty, Head, Loading, Problem, useMe, useNew, useTools } from "@/lib/ui";

const VIEWS: [string, string, (t: Task) => boolean, string][] = [
  ["mine", "For you", (t) => t.mine && (t.status === "open" || t.status === "returned"), "Nothing for you to do"], ["review", "To review", (t) => t.review && t.status === "submitted", "Nothing to review"],
  ["given", "Given by you", (t) => t.given && t.status !== "approved", "You have given no open tasks"], ["wait", "Handed in", (t) => t.mine && t.status === "submitted", "Nothing is waiting for review"], ["done", "Approved", (t) => t.status === "approved", "Nothing was approved in the last 30 days"]];
export default function Tasks() {
  const me = useMe(), { toast } = useTools(), { data, error, reload } = useApi<Task[]>("/tasks"), { data: cases } = useApi<any[]>("/matters"), lawyer = ["partner", "senior", "junior"].includes(me.role), [picked, setPicked] = useState<string>(), [add, setAdd] = useState(false);
  const views = VIEWS.filter(([k]) => lawyer || !["review", "given"].includes(k)), n = (v: (typeof VIEWS)[0]) => data?.filter(v[2]).length ?? 0, view = views.find((v) => v[0] === picked) ?? views.find((v) => v[0] !== "done" && n(v)) ?? views[0]!, list = data?.filter(view[2]) ?? [], open = cases?.filter((m) => m.status === "open") ?? [];
  useNew(() => lawyer && setAdd(true));
  return <>
    <Head title="Tasks" sub="Work on your open cases">{lawyer && <button className="primary" disabled={!open.length} onClick={() => setAdd(true)}><Plus size={17} />New task</button>}</Head>
    {error && <Problem>{error}</Problem>}
    {!data ? !error && <Loading /> : <><div className="bar"><div className="seg" role="group" aria-label="Which tasks">{views.map((v) => <button key={v[0]} aria-pressed={v === view} onClick={() => setPicked(v[0])}>{v[1]} <span>{n(v)}</span></button>)}</div></div>
      {list.length ? <TaskTable list={list} /> : <section className="panel"><Empty icon={ListChecks} title={view[3]} /></section>}</>}
    {add && <TaskDialog cases={open} onClose={(id) => { setAdd(false); if (id) { setPicked("given"); reload(); toast("Task given"); } }} />}
  </>;
}
