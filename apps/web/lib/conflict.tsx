"use client";
import Link from "next/link";
import { ReactNode, useState } from "react";
import { plural } from "./api";
import { Dialog, Field, Form, useMe } from "./ui";

interface Match { kind: "client" | "opponent" | "title"; same: boolean; name: string; matter_id: string | null; title: string | null; client_id: string | null }
export interface Found { matches: Match[]; hidden: boolean }
const KIND = { client: "Our client", opponent: "Opponent", title: "Named in the case" };

export function Matches({ found }: { found: Found }) {
  if (!found.matches.length && !found.hidden) return <p className="note" role="status">No match in the firm’s clients, opponents and case names. Try other spellings, and Malayalam if it was entered that way.</p>;
  return <div className="found" role="status">
    {!!found.matches.length && <><p><b>{plural(found.matches.length, "match", "matches")} in the firm</b></p><ul className="list">{found.matches.map((m, i) => <li key={i}><span><b>{m.name}</b><small>{KIND[m.kind]}{m.title ? <> in <Link href={`/cases/${m.matter_id}`} target="_blank">{m.title}</Link></> : ", on no case"}</small></span><small>{m.same ? "Same name" : "Similar"}</small></li>)}</ul></>}
    {found.hidden && <p className="note warnish">There is {found.matches.length ? "also " : ""}a match in a case you cannot open. Ask the partners before you go on.</p>}
  </div>;
}

/** Adds a name to the firm's records. If it matches another one, the matches are shown first, and a partner or senior decides. */
export function NameDialog({ title, label, save, onClose, children }: { title: string; label: string; children: ReactNode; save: (v: Record<string, string>) => Promise<{ id: string | null } & Partial<Found>>; onClose: (id?: string) => void }) {
  const me = useMe(), lead = me.role === "partner" || me.role === "senior", [found, setFound] = useState<Found | null>(null);
  return <Dialog title={title} onClose={() => onClose()}><Form label={found && lead ? "Add anyway" : label} onCancel={() => onClose()} submit={async ({ decision, ...v }) => {
    const r = await save({ ...v, ...(found && lead && decision && { decision }) }); if (r.id) onClose(r.id); else setFound({ matches: r.matches ?? [], hidden: !!r.hidden });
  }}>
    <div onChange={() => setFound(null)} className="fields inner">{children}</div>
    {found && <Matches found={found} />}
    {found && (lead ? <Field label="Why there is no conflict" name="decision" maxLength={500} hint="Kept in the activity log with your name." autoFocus /> : <p className="error" role="alert">Not added. A partner or senior advocate has to decide and add this name.</p>)}
  </Form></Dialog>;
}
export const ClientFields = ({ v }: { v?: any }) => <div className="two"><Field wide label="Full name" name="name" defaultValue={v?.name} maxLength={200} minLength={2} autoFocus /><Field label="Phone" name="phone" optional defaultValue={v?.phone} maxLength={100} /><Field label="Email" name="email" type="email" optional defaultValue={v?.email} maxLength={254} />
  <label className="field wide"><span>Address<em> (optional)</em></span><textarea name="address" rows={2} maxLength={1000} defaultValue={v?.address} /></label><label className="field wide"><span>Note<em> (optional)</em></span><textarea name="note" rows={2} maxLength={2000} defaultValue={v?.note} /></label></div>;
