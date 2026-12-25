import { Injectable } from "@nestjs/common";
import { inLibrary, quoted } from "./citations";
import { Db, Q, Who } from "./db";
import { find } from "./quotes";
import { Place, Vault } from "./vault";

export interface About { title: string; court: string; date: string; citation: string; subject: string; source: string; from: string; to: string; later: string; filename: string }
export interface Item extends About { id: string; kind: "judgment" | "act"; by: string; mine: boolean; at: Date; rev: number; checker: string | null; checkedAt: Date | null; mime: string; size: number; pages: number; unread: number; key: string }
const day = (d: string) => new Date(d + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
/** One line about a judgment or an Act, as the AI and a person read it. */
export const line = (x: About & { kind: string }) => (x.kind === "act"
  ? [x.citation, x.from && `In force from ${day(x.from)}`, x.to && `Not in force after ${day(x.to)}`, x.later && `Note by the firm: ${x.later}`]
  : [x.court, x.date && day(x.date), x.citation, x.later && `Note by the firm: ${x.later}`]).filter(Boolean).join(". ");

/** The firm's library of judgments and Acts. The database decides who sees what is in it. */
@Injectable()
export class Authorities {
  constructor(private db: Db, private vault: Vault) {}
  place = (firm: string, x: string): Place => ({ firm, matter: "library", doc: x });
  // The details are sealed like a page of the file, under the number 0.
  seal(firm: string, x: string, key: string, a: About) { return this.vault.sealPage(this.place(firm, x), key, 0, JSON.stringify(a)); }

  async list(q: Q, who: Who, one?: string): Promise<Item[]> {
    const rows = await q(`select a.id, a.kind, a.about, a.file_key, a.mime, a.size, a.rev, a.made_by, a.created_at, a.checked_at, u.name as by, c.name as checker, coalesce(p.n, 0) as pages, coalesce(p.unread, 0) as unread
      from authorities a join users u on u.id = a.made_by left join users c on c.id = a.checked_by
      left join (select authority_id, count(*)::int as n, count(*) filter (where how in ('scan', 'font'))::int as unread from authority_pages group by authority_id) p on p.authority_id = a.id
      where $1::uuid is null or a.id = $1`, [one ?? null]);
    return rows.map((r) => ({ ...(JSON.parse(this.vault.openPage(this.place(who.firmId, r.id), r.file_key, 0, r.about)) as About), id: r.id, kind: r.kind, by: r.by, mine: r.made_by === who.userId, at: r.created_at, rev: r.rev, checker: r.checker, checkedAt: r.checked_at,
      mime: r.mime, size: Number(r.size), pages: r.pages, unread: r.unread, key: r.file_key }));
  }
  /** The text of these files, a few files at a time, so that a large library does not fill the memory or hold up everyone else. */
  async *read(who: Who, items: Item[], only?: Map<string, Set<number>>): AsyncGenerator<{ item: Item; n: number; how: string; text: string }> {
    for (let i = 0; i < items.length; i += 5) {
      const some = new Map(items.slice(i, i + 5).map((x) => [x.id, x]));
      const rows = await this.db.as(who, (q) => q("select authority_id, n, how, body from authority_pages where authority_id = any($1) and how not in ('scan', 'font') order by authority_id, n", [[...some.keys()]]));
      for (const r of rows) if (!only || only.get(r.authority_id)?.has(r.n)) { const item = some.get(r.authority_id)!; yield { item, n: r.n, how: r.how, text: this.vault.openPage(this.place(who.firmId, item.id), item.key, r.n, r.body) }; }
      await new Promise((go) => setImmediate(go));
    }
  }
  /** Which of these judgments the library holds, and whether the words a paragraph quotes are in it. */
  async match(who: Who, list: { cite: string; text?: string }[]) {
    const items = (await this.db.as(who, (q) => this.list(q, who))).filter((x) => x.kind === "judgment"), found = list.map((c) => ({ c, hit: inLibrary(c.cite, items), quotes: quoted(c.text ?? "").map((words) => ({ words, page: null as number | null })) }));
    const need = [...new Map(found.filter((f) => f.hit?.state === "same" && f.quotes.length).map((f) => [f.hit!.item.id, f.hit!.item])).values()];
    for await (const p of this.read(who, need)) for (const f of found) if (f.hit?.item.id === p.item.id) for (const x of f.quotes) if (x.page === null && find(p.text, x.words)) x.page = p.n;
    return found.map(({ c, hit, quotes }) => ({ cite: c.cite, state: hit?.state ?? null, ...(hit && { id: hit.item.id, title: hit.item.title, line: line(hit.item), later: hit.item.later, checked: !!hit.item.checker, unread: hit.item.unread, quotes: hit.state === "same" ? quotes : [] }) }));
  }
}
