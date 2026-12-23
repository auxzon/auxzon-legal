import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import type { Body, Found, Kind, Source } from "./analysis";
import { Q, Who } from "./db";
import { dateOn, find, flat } from "./quotes";
import { Vault } from "./vault";

/** found: on the page. ai: on the page, but the page itself was read by AI and not checked. missing: not on the page. */
export type Check = "found" | "ai" | "missing";
export interface Item {
  id: string; kind: Kind; body: Body; first: Body | null; origin: "ai" | "person"; state: "new" | "accepted" | "rejected"; by: string | null; at: Date | null;
  dateSeen: boolean; sources: { id: string; doc: string; title: string; page: number; quote: string; check: Check; doNotQuote: boolean }[];
}

/** Stores and loads what is written about a case. Everything is encrypted, and each quote is checked again every time it is loaded. */
@Injectable()
export class Findings {
  constructor(private vault: Vault) {}
  private async key(q: Q, who: Who, m: string) {
    const p = { firm: who.firmId, matter: m }, [r] = await q("select matter_notes_key($1, $2) as k", [m, this.vault.newNotesKey(p)]);
    if (!r?.k) throw new NotFoundException("Not found.");
    return { seal: (id: string, b: Body) => this.vault.sealNote(p, r.k, id, JSON.stringify(b)), open: (id: string, b: Buffer) => JSON.parse(this.vault.openNote(p, r.k, id, b)) as Body };
  }

  async load(q: Q, who: Who, m: string): Promise<Item[]> {
    const rows = await q("select f.id, f.kind, f.body, f.first_body, f.origin, f.state, f.reviewed_at, u.name from findings f left join users u on u.id = coalesce(f.reviewed_by, case when f.origin = 'person' then f.made_by end) where f.matter_id = $1 order by f.created_at, f.id", [m]);
    if (!rows.length) return [];
    const k = await this.key(q, who, m), place = (d: string) => ({ firm: who.firmId, matter: m, doc: d });
    const src = await q("select s.id, s.finding_id, s.document_id, s.n, s.quote, d.title, d.file_key, d.do_not_quote from finding_sources s join findings f on f.id = s.finding_id join documents d on d.id = s.document_id where f.matter_id = $1 order by s.ord", [m]);
    const pages = new Map((await q(`select p.document_id, p.n, p.body, p.how, d.file_key from pages p join documents d on d.id = p.document_id
      where (p.document_id, p.n) in (select s.document_id, s.n from finding_sources s join findings f on f.id = s.finding_id where f.matter_id = $1)`, [m]))
      .map((p) => [`${p.document_id}#${p.n}`, { how: p.how as string, text: this.vault.openPage(place(p.document_id), p.file_key, p.n, p.body) }]));
    const by = new Map<string, Item["sources"]>(), shown = new Map<string, string>();
    for (const s of src) {
      const quote = this.vault.openQuote(place(s.document_id), s.file_key, s.id, s.quote), p = pages.get(`${s.document_id}#${s.n}`);
      const check: Check = !p || p.how === "scan" || p.how === "font" || !find(p.text, quote) ? "missing" : p.how === "ai" ? "ai" : "found";
      if (check !== "missing") shown.set(s.finding_id, (shown.get(s.finding_id) ?? "") + "\n" + p!.text);
      by.set(s.finding_id, [...(by.get(s.finding_id) ?? []), { id: s.id, doc: s.document_id, title: s.title, page: s.n, quote, check, doNotQuote: s.do_not_quote }]);
    }
    const items = rows.map((r): Item => { const body = k.open(r.id, r.body); return { id: r.id, kind: r.kind, body, first: r.first_body && k.open(r.id, r.first_body), origin: r.origin, state: r.state, by: r.name, at: r.reviewed_at, dateSeen: !body.date || dateOn(shown.get(r.id) ?? "", body.date), sources: by.get(r.id) ?? [] }; });
    return items.map((x, i) => ({ x, i })).sort((a, b) => (a.x.body.date || "9999").localeCompare(b.x.body.date || "9999") || a.i - b.i).map((e) => e.x); // undated last
  }

  async add(q: Q, who: Who, m: string, origin: "ai" | "person", list: Found[]) {
    const k = await this.key(q, who, m);
    for (const f of list) {
      const id = randomUUID();
      await q("insert into findings (id, firm_id, matter_id, kind, body, origin, state, made_by) values ($1,$2,$3,$4,$5,$6,$7,$8)", [id, who.firmId, m, f.kind, k.seal(id, f.body), origin, origin === "ai" ? "new" : "accepted", who.userId]);
      await this.cite(q, who, m, id, f.sources);
    }
  }
  /** Saves sources. The document must be in this case. */
  async cite(q: Q, who: Who, m: string, finding: string, sources: Source[], ord = 0) {
    for (const s of sources) {
      const [d] = await q("select file_key from documents where id = $1 and matter_id = $2", [s.doc, m]), id = randomUUID();
      if (!d) throw new NotFoundException("Not found.");
      await q("insert into finding_sources (id, finding_id, document_id, firm_id, ord, n, quote) values ($1,$2,$3,$4,$5,$6,$7)", [id, finding, s.doc, who.firmId, ord++, s.page, this.vault.sealQuote({ firm: who.firmId, matter: m, doc: s.doc }, d.file_key, id, s.quote)]);
    }
  }
  /** A person may only cite words that are on the page now. */
  async mustBeThere(q: Q, who: Who, m: string, sources: Source[]) {
    for (const s of sources) {
      const [p] = await q("select p.body, p.how, d.file_key, d.title from pages p join documents d on d.id = p.document_id where d.id = $1 and d.matter_id = $2 and p.n = $3", [s.doc, m, s.page]);
      if (!p) throw new BadRequestException("That page does not exist, or has not been read.");
      if (!find(this.vault.openPage({ firm: who.firmId, matter: m, doc: s.doc }, p.file_key, s.page, p.body), s.quote)) throw new BadRequestException(`Those words are not on page ${s.page} of ${p.title}. Copy at least 8 letters exactly as they appear in the page text.`);
    }
  }
  async change(q: Q, who: Who, m: string, id: string, edit: (old: Body) => Body | null, state?: string) {
    const [r] = await q("select body, first_body, kind from findings where id = $1 and matter_id = $2 for update", [id, m]);
    if (!r) throw new NotFoundException("This entry is no longer here. A new run may have replaced it.");
    const k = await this.key(q, who, m), old = k.open(id, r.body), next = edit(old), changed = next && JSON.stringify(next) !== JSON.stringify(old);
    await q("update findings set body = $2, first_body = $3, state = $4, reviewed_by = $5, reviewed_at = now() where id = $1", [id, changed ? k.seal(id, next) : r.body, changed ? r.first_body ?? r.body : r.first_body, state ?? "accepted", who.userId]);
    return r.kind as Kind;
  }
  /** What no person has reviewed gives way to the new run. What they have reviewed stays, and is not suggested twice. */
  async replace(q: Q, who: Who, m: string, fresh: Found[]) {
    await q("delete from findings where matter_id = $1 and origin = 'ai' and state = 'new' and first_body is null", [m]);
    const kept = await this.load(q, who, m), keep = fresh.filter((f) => !kept.some((k) => same(k, f)));
    await this.add(q, who, m, "ai", keep);
    return { added: keep.length, known: fresh.length - keep.length };
  }
}

function same(k: Item, f: Found) {
  if (k.kind !== f.kind) return false;
  if (f.kind === "summary") return k.state === "accepted";
  const was = k.first ?? k.body, eq = (a = "", b = "") => flat(a).out === flat(b).out;
  if (f.kind === "party") return eq(was.text, f.body.text) || eq(k.body.text, f.body.text);
  if (f.kind === "event" && was.date !== f.body.date && k.body.date !== f.body.date) return false;
  if (f.kind === "point" && was.type !== f.body.type) return false;
  if (eq(was.title ?? was.text, f.body.title ?? f.body.text)) return true;
  return k.sources.some((a) => f.sources.some((b) => { const x = flat(a.quote).out, y = flat(b.quote).out; return a.doc === b.doc && a.page === b.page && (x.includes(y) || y.includes(x)); }));
}
