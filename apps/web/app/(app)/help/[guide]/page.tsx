"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ReactNode } from "react";
import { GUIDES } from "@/lib/help";
import { Head, Panel, Problem } from "@/lib/ui";

/** [[name on the screen]], **strong** and [link](/path). */
const rich = (s: string): ReactNode[] => s.split(/(\[\[[^\]]+\]\]|\*\*[^*]+\*\*|\[[^\]]+\]\([^)]+\))/).map((x, i) => {
  const link = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(x);
  return x.startsWith("[[") ? <b key={i}>{x.slice(2, -2)}</b> : x.startsWith("**") ? <strong key={i}>{x.slice(2, -2)}</strong> : link ? <Link key={i} href={link[2]!}>{link[1]}</Link> : x;
});

export default function One() {
  const { guide } = useParams<{ guide: string }>(), at = GUIDES.findIndex((g) => g.slug === guide), g = GUIDES[at], next = GUIDES[at + 1];
  if (!g) return <><Head title="Help" crumbs={[["/help", "Help"]]} /><Problem>There is no such guide.</Problem></>;
  return <><Head title={g.title} crumbs={[["/help", "Help"]]} sub={g.about} />
    <div className="narrow guide">{g.parts.map((p) => <Panel key={p.h} title={p.h}>
      {p.text && <p>{rich(p.text)}</p>}
      {p.steps && <ol>{p.steps.map((s) => <li key={s}>{rich(s)}</li>)}</ol>}
      {p.points && <ul>{p.points.map((s) => <li key={s}>{rich(s)}</li>)}</ul>}</Panel>)}
      {next && <p className="soft next">Next: <Link href={`/help/${next.slug}`}>{next.title}</Link></p>}</div></>;
}
