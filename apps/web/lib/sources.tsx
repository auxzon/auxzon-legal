"use client";
import Link from "next/link";
import type { Tone } from "./api";
import { Held } from "./library";
import { Badge } from "./ui";

export interface Source { id: string; doc: string; title: string; page: number; quote: string; check: "found" | "ai" | "missing"; doNotQuote: boolean }
const CHECK: Record<Source["check"], [Tone, string, string]> = { found: ["good", "Quote found", "These words are on the page."], ai: ["info", "Found in AI reading", "These words are in the AI's reading of a scan. Compare them with the page picture."], missing: ["bad", "Quote not found", "These words are not on the page. Do not rely on this source."] };
/** Quotes with the result of looking for them on their page. Each opens the page with the words marked. */
/** Judgments that a text names. The app can say only whether the firm's library has them. */
export const Judgments = ({ list }: { list: string[] }) => list.length ? <p className="src"><Badge tone="warn">Judgment not verified</Badge> <span className="soft">{list.join("; ")}. Open it and check that it exists and says this.</span> <Held cites={list} /></p> : null;

export function Sources({ id, list, none = true }: { id: string; list: Source[]; none?: boolean }) {
  if (!list.length) return none ? <p className="src"><Badge tone="warn">No source</Badge></p> : null;
  return <ul className="src">{list.map((s) => { const [tone, label, say] = CHECK[s.check]; return <li key={s.id}><Link href={`/cases/${id}/documents/${s.doc}?page=${s.page}&source=${s.id}`}>{s.title}, page {s.page}</Link><Badge tone={tone}><span title={say}>{label}</span></Badge>{s.doNotQuote && <Badge>Do not quote</Badge>}<q>{s.quote}</q></li>; })}</ul>;
}
