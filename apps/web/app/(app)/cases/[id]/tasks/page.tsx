"use client";
import { ListChecks, Plus } from "lucide-react";
import { useParams } from "next/navigation";
import { useState } from "react";
import { useApi } from "@/lib/api";
import { Task, TaskDialog, TaskTable } from "@/lib/tasks";
import { CaseTabs, Empty, Head, Loading, Problem, useMe, useTools } from "@/lib/ui";

export default function CaseTasks() {
  const { id } = useParams<{ id: string }>(), me = useMe(), { toast } = useTools(), { data: m } = useApi(`/matters/${id}`), { data, error, reload } = useApi<Task[]>(`/matters/${id}/tasks`), [add, setAdd] = useState(false);
  if (error) return <Problem>{error === "Not found." ? "This case does not exist, or you are not assigned to it." : error}</Problem>;
  if (!m || !data) return <Loading />;
  const may = !me.supportUntil && m.status === "open" && ["partner", "senior", "junior"].includes(me.role);
  return <>
    <Head title={m.title} crumbs={[["/cases", "Cases"]]} sub={me.role === "partner" || me.role === "senior" ? "All tasks on this case" : "Tasks you were given or gave on this case"}>{may && <button className="primary" onClick={() => setAdd(true)}><Plus size={17} />New task</button>}</Head>
    <CaseTabs id={id} />
    {data.length ? <TaskTable list={data} inCase /> : <section className="panel"><Empty icon={ListChecks} title="No tasks yet">{may && "Give work on this case to someone who is on it."}</Empty></section>}
    {add && <TaskDialog matter={id} people={m.people} onClose={async (t) => { setAdd(false); if (t) { await reload(); toast("Task given"); } }} />}
  </>;
}
