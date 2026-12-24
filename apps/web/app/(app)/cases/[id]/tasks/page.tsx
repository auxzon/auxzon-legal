"use client";
import { ListChecks, Plus } from "lucide-react";
import { useParams } from "next/navigation";
import { useState } from "react";
import { useApi } from "@/lib/api";
import { CaseHead, noCase, useCase } from "@/lib/case";
import { Task, TaskDialog, TaskTable } from "@/lib/tasks";
import { Empty, Loading, Problem, useMe, useTools } from "@/lib/ui";

export default function CaseTasks() {
  const { id } = useParams<{ id: string }>(), me = useMe(), { toast } = useTools(), { data: m, reload: header } = useCase(id), { data, error, reload: again } = useApi<Task[]>(`/matters/${id}/tasks`), [add, setAdd] = useState(false);
  const reload = () => Promise.all([again(), header()]); // the heading of the case shows the next date and counts the tasks
  if (error) return <Problem>{noCase(error)}</Problem>;
  if (!m || !data) return <><CaseHead id={id} tab="Tasks" /><Loading /></>;
  const may = !me.supportUntil && m.status === "open" && ["partner", "senior", "junior"].includes(me.role);
  return <>
    <CaseHead id={id} tab="Tasks">{may && <button className="primary" onClick={() => setAdd(true)}><Plus size={17} />New task</button>}</CaseHead>
    {data.length ? <TaskTable list={data} inCase /> : <section className="panel"><Empty icon={ListChecks} title="No tasks yet">{may && "Give work on this case to someone who is on it."}</Empty></section>}
    {add && <TaskDialog matter={id} people={m.people} onClose={async (t) => { setAdd(false); if (t) { await reload(); toast("Task given"); } }} />}
  </>;
}
