"use client";
import { LifeBuoy } from "lucide-react";
import { moment, useApi } from "@/lib/api";
import { api, Empty, Head, Loading, Panel, Problem, useAction } from "@/lib/ui";

export default function Support() {
  const { data, error } = useApi<any[]>("/support"), a = useAction();
  return <><Head title="Support access" sub="Cases that firms are letting us look at now" />{error && <Problem>{error}</Problem>}{a.note}
    {!data ? !error && <Loading /> : !data.length ? <Panel><Empty icon={LifeBuoy} title="No open permissions"><p>A partner of the firm has to allow access from the page of the case.</p></Empty></Panel>
      : <Panel flush><ul className="list set">{data.map((g) => <li key={g.id}><span><b>{g.firm}</b><small>One case, until {moment(g.expires_at)}. Opening it is recorded in the firm’s activity log.</small></span>
        <button className="primary" disabled={a.busy} onClick={() => a.run(async () => { const r = await api(`/support/open/${g.id}`, "POST"); location.href = `/cases/${r.matter}`; })}>Open</button></li>)}</ul></Panel>}</>;
}
