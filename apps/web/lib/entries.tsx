"use client";
import { Plus } from "lucide-react";
import { useState } from "react";
import type { Source } from "./sources";
import { Badge, Field, Select } from "./ui";

/** What AI suggested or a person wrote about a case, on the Chronology and Strategy pages. */
export interface Entry<K extends string = string> { id: string; kind: K; body: Record<string, string>; first: Record<string, string> | null; origin: "ai" | "person"; state: "new" | "accepted" | "rejected"; by: string | null; at: string | null; dateSeen: boolean; held: boolean; judgments: string[]; sources: Source[] }
export const State = ({ e }: { e: Entry }) => <span className="state"><Badge tone={e.state === "new" ? "warn" : e.state === "accepted" ? "good" : "plain"}>{e.state === "new" ? "To review" : e.state === "accepted" ? "Accepted" : "Rejected"}</Badge>{e.by && <small>{e.first ? "Edited by " : e.origin === "person" ? "By " : ""}{e.by}</small>}</span>;
export const HeldBack = ({ e }: { e: Entry }) => e.held ? <p className="src"><Badge tone="bad">Held back</Badge> <span className="soft">It rested on a confidential paper that was deleted. It stays out of drafts and the list of dates.</span></p> : null;

export const Area = ({ name, label, rows, value, optional, max = 4000 }: { name: string; label: string; rows: number; value?: string; optional?: boolean; max?: number }) =>
  <label className="field"><span>{label}{optional && <em> (optional)</em>}</span><textarea name={name} rows={rows} required={!optional} maxLength={max} defaultValue={value} /></label>;

/** The part of a form that adds a source. `take` turns the form's values into the entry and its source. */
export function useCite(docs: { id: string; title: string; pages: number }[]) {
  const [cite, setCite] = useState(false), papers = docs.filter((d) => d.pages);
  const take = ({ doc, page, quote, ...body }: Record<string, string>) => ({ ...body, ...(cite && { sources: [{ doc, page: Number(page), quote }] }) });
  return { take, box: cite ? <fieldset><legend>Source</legend><div className="two"><Select label="Document" name="doc">{papers.map((d) => <option key={d.id} value={d.id}>{d.title}</option>)}</Select><Field label="Page" name="page" type="number" min={1} defaultValue={1} /></div>
      <Field label="Exact words on the page" name="quote" maxLength={1000} hint="Copy them from the page text. They are checked when you save." /></fieldset>
    : papers.length > 0 && <div><button type="button" onClick={() => setCite(true)}><Plus size={16} />Add a source</button></div> };
}
