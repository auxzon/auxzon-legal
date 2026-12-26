"use client";
import { Languages, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { useApi } from "@/lib/api";
import { api, Dialog, Empty, Field, Form, Head, Loading, Problem, useMe, useTools } from "@/lib/ui";

interface Term { id: string; en: string; ml: string; by: string; mine: boolean }
export default function Terms() {
  const me = useMe(), { toast, confirm } = useTools(), { data, error, reload } = useApi<{ terms: Term[] }>("/terms"), [add, setAdd] = useState(false), [find, setFind] = useState(""), lawyer = !me.supportUntil && ["partner", "senior", "junior"].includes(me.role), boss = me.role === "partner" || me.role === "senior";
  const button = lawyer && <button className="primary" onClick={() => setAdd(true)}><Plus size={17} />Add a word</button>, f = find.trim().toLowerCase(), list = (data?.terms ?? []).filter((t) => !f || t.en.toLowerCase().includes(f) || t.ml.includes(f));
  return <>
    <Head title="Words for translation" crumbs={[["/knowledge", "Knowledge base"]]} sub="How your office wants legal words translated between Malayalam and English">{button}</Head>
    {error && !data && <Problem>{error}</Problem>}
    {!data ? !error && <Loading /> : !data.terms.length ? <section className="panel"><Empty icon={Languages} title="No words yet"><p>Add the words your office always uses, such as {"“defendant” for “പ്രതി”"}. When a page has one of them, AI is told to use yours, and the app points out where it did not.</p>{button}</Empty></section> : <>
      <p className="note plain">A word goes to AI together with a page that contains it. Keep names and client details out of this list.</p>
      {data.terms.length > 10 && <div className="bar"><input type="search" aria-label="Find a word" placeholder="Find a word" value={find} onChange={(e) => setFind(e.target.value)} /></div>}
      {list.length ? <div className="grid"><table className="listed"><thead><tr><th>English</th><th>Malayalam</th><th>Added by</th><th><span className="hide">Actions</span></th></tr></thead><tbody>{list.map((t) => <tr key={t.id}><td className="main">{t.en}</td><td data-l="Malayalam">{t.ml}</td><td data-l="Added by">{t.by}</td><td className="acting">{lawyer && (boss || t.mine) && <button className="icon" aria-label={`Delete ${t.en}`} onClick={() => confirm({ title: `Delete “${t.en}”?`, body: "Translations already made stay as they are.", action: "Delete", run: async () => { await api(`/terms/${t.id}`, "DELETE"); await reload(); toast("Word deleted"); } })}><Trash2 size={16} /></button>}</td></tr>)}</tbody></table></div> : <p className="soft">No word contains “{find}”.</p>}</>}
    {add && <Dialog title="Add a word" onClose={() => setAdd(false)}><Form label="Add" onCancel={() => setAdd(false)} submit={async (v) => { await api("/terms", "POST", v); await reload(); setAdd(false); toast("Word added"); }}>
      <div className="two"><Field label="In English" name="en" required maxLength={100} autoFocus placeholder="defendant" /><Field label="In Malayalam" name="ml" required maxLength={100} lang="ml" placeholder="പ്രതി" /></div>
      <p className="soft">Everyone in the firm sees this list, and its words can go to AI. Do not add names of clients or cases.</p></Form></Dialog>}
  </>;
}
