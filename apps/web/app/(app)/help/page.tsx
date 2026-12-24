"use client";
import { BookOpen, ChevronRight } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { GROUPS, GUIDES, wordsOf } from "@/lib/help";
import { Empty, Head, Panel } from "@/lib/ui";

export default function Help() {
  const [q, setQ] = useState(""), want = q.toLowerCase().split(/\s+/).filter(Boolean), found = GUIDES.filter((g) => { const w = wordsOf(g); return want.every((x) => w.includes(x)); });
  return <><Head title="Help" sub="Short guides to each part of the app" />
    <div className="narrow">
      <div className="find"><input type="search" className="search" aria-label="Find a guide" placeholder="Find a guide" value={q} onChange={(e) => setQ(e.target.value)} /></div>
      {GROUPS.map((name) => { const list = found.filter((g) => g.group === name); return !!list.length && <Panel key={name} title={name} flush><ul className="list">{list.map((g) => <li key={g.slug}><Link href={`/help/${g.slug}`}><span><b>{g.title}</b><small>{g.about}</small></span><ChevronRight size={16} aria-hidden="true" /></Link></li>)}</ul></Panel>; })}
      {!found.length && <Panel><Empty icon={BookOpen} title="No guide has these words">Try fewer or other words.</Empty></Panel>}
    </div></>;
}
