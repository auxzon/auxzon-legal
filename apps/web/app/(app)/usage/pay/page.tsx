"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { PLAN, useApi } from "@/lib/api";
import { Bill, rupees } from "@/lib/billing";
import { api, Empty, Head, Loading, Panel, Problem, useAction } from "@/lib/ui";
import { ReceiptText } from "lucide-react";

/** Plays the payment company's page while payments are tested. The API has it only when PAYMENTS is "test". */
export default function Pay() {
  const { data: b, error } = useApi<Bill>("/billing"), [id, setId] = useState<string>(), a = useAction(), router = useRouter();
  useEffect(() => setId(location.hash.slice(1)), []);
  if (!b || id === undefined) return <><Head title="Test payment" />{error ? <Problem>{error}</Problem> : <Loading rows={3} />}</>;
  const n = b.now, tell = (kind: string) => a.run(async () => { await api("/billing/test", "POST", { id, kind }); router.replace("/usage"); });
  return <><Head title="Test payment" crumbs={[["/usage", "Plan and usage"]]} />
    {!b.test || !n || n.id !== id || n.status !== "pending" ? <Panel><Empty icon={ReceiptText} title="There is nothing to pay here"><p>Choose a plan on Plan and usage.</p></Empty></Panel> : <Panel title={`${PLAN[n.plan]}, ${rupees(n.total)} a month with GST`}>
      <p>This page stands in for the payment company. No real money moves, and no card is needed.</p>{a.note}
      <div className="foot"><button disabled={a.busy} onClick={() => router.replace("/usage")}>Leave without paying</button><button className="primary" disabled={a.busy} onClick={() => tell("charged")}>{a.busy ? "Please wait…" : "Pretend to pay"}</button></div></Panel>}
  </>;
}
