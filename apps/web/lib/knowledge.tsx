"use client";
import { useState } from "react";
import { api, Dialog, Field, Form, Select, Switch } from "./ui";

export const KIND: Record<string, string> = { clause: "Standard paragraph", checklist: "Checklist", note: "Research note", judgment: "Judgment", draft: "Sample draft" };
/** Adds an entry, or changes one. Either way a partner reads it next. */
export function EntryDialog({ old, start, onClose }: { old?: any; start?: { kind: string; title: string; source: string; text: string }; onClose: (id?: string) => void }) {
  const [kind, setKind] = useState<string>((old ?? start)?.kind ?? "clause"), [clear, setClear] = useState(false), law = kind === "judgment";
  return <Dialog title={old ? "Edit entry" : "Add to the knowledge base"} onClose={() => onClose()}><Form label={old ? "Save" : "Add"} onCancel={() => onClose()} submit={async (v) => { const b = { ...v, clear }; if (old) { await api(`/knowledge/${old.id}`, "PATCH", { ...b, rev: old.rev }); onClose(old.id); } else onClose((await api("/knowledge", "POST", b)).id); }}>
    <div className="two">{old ? <Field label="Kind" value={KIND[kind]} disabled /> : <Select label="Kind" name="kind" value={kind} onChange={(e) => setKind(e.target.value)}>{Object.entries(KIND).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select>}<Field label="Title" name="title" required maxLength={160} defaultValue={(old ?? start)?.title} /></div>
    <Field label={law ? "Where it is reported" : "Source (optional)"} name="source" required={law} maxLength={500} defaultValue={(old ?? start)?.source} hint={law ? "The citation, and where you read it, so that others can check it." : undefined} />
    <label className="field"><span>Text</span><textarea name="text" rows={12} required maxLength={60000} defaultValue={(old ?? start)?.text} /></label>
    <Switch label="It has no client’s name or details" hint="Everyone in the firm can read this once a partner approves it, including people who are not on the case it came from." checked={clear} onChange={setClear} /></Form></Dialog>;
}
