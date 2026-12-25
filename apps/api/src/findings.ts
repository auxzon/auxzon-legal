import type { Verified } from "./citations";
import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import { KINDS } from "./analysis";
import type { Body, DraftLine, Found, Kind, Line, OrderLine, ReviewLine, Source } from "./analysis";
import { Q, Who } from "./db";
import { dateOn, datesIn, find, flat } from "./quotes";
import { Vault } from "./vault";

/** found: on the page. ai: on the page, but the page itself was read by AI and not checked. missing: not on the page. */
export type Check = "found" | "ai" | "missing";
export interface Item {
  id: string; kind: Kind; body: Body; first: Body | null; origin: "ai" | "person"; state: "new" | "accepted" | "rejected"; by: string | null; at: Date | null;
  dateSeen: boolean; /** It rested on a confidential paper that has been deleted. */ held: boolean; sources: { id: string; doc: string; title: string; page: number; quote: string; check: Check; doNotQuote: boolean }[];
}

/** One line of a saved draft. `src` names rows of draft_sources. */
export interface DraftRow { id: string; k: DraftLine["k"]; text: string; src: string[] }

/** What a draft was compared with. */
export interface CheckLook { as: string; answers: string; entries: number }

/** Stores and loads what is written about a case. Everything is encrypted, and each quote is checked again every time it is loaded. */
@Injectable()
export class Findings {
  constructor(private vault: Vault) {}
  async key(q: Q, who: Who, m: string) {
    const p = { firm: who.firmId, matter: m }, [r] = await q("select matter_notes_key($1, $2) as k", [m, this.vault.newNotesKey(p)]);
    if (!r?.k) throw new NotFoundException("Not found.");
    return { seal: (id: string, b: Body) => this.vault.sealNote(p, r.k, id, JSON.stringify(b)), open: (id: string, b: Buffer) => JSON.parse(this.vault.openNote(p, r.k, id, b)) as Body,
      sealText: (id: string, s: string) => this.vault.sealNote(p, r.k, id, s), openText: (id: string, b: Buffer) => this.vault.openNote(p, r.k, id, b) };
  }

  /** Looks for each quote on its page as the page is now. `shown` is the text of the pages where one was found. */
  private async check(q: Q, who: Who, m: string, src: any[]) {
    const place = (d: string) => ({ firm: who.firmId, matter: m, doc: d }), by = new Map<string, Item["sources"]>(), shown = new Map<string, string>();
    if (!src.length) return { by, shown };
    const pages = new Map((await q(`select p.document_id, p.n, p.body, p.how, d.file_key from pages p join documents d on d.id = p.document_id
      where d.matter_id = $1 and (p.document_id, p.n) in (select * from unnest($2::uuid[], $3::int[]))`, [m, src.map((s) => s.document_id), src.map((s) => s.n)]))
      .map((p) => [`${p.document_id}#${p.n}`, { how: p.how as string, text: this.vault.openPage(place(p.document_id), p.file_key, p.n, p.body) }]));
    for (const s of src) {
      const quote = this.vault.openQuote(place(s.document_id), s.file_key, s.id, s.quote), p = pages.get(`${s.document_id}#${s.n}`);
      const check: Check = !p || p.how === "scan" || p.how === "font" || !find(p.text, quote) ? "missing" : p.how === "ai" ? "ai" : "found";
      if (check !== "missing") shown.set(s.owner, (shown.get(s.owner) ?? "") + "\n" + p!.text);
      by.set(s.owner, [...(by.get(s.owner) ?? []), { id: s.id, doc: s.document_id, title: s.title, page: s.n, quote, check, doNotQuote: s.do_not_quote }]);
    }
    return { by, shown };
  }
  /** Checked sources of saved answers, by `question/line`. */
  async answerSources(q: Q, who: Who, m: string, questions: string[]) {
    return (await this.check(q, who, m, await q(`select s.id, s.question_id || '/' || s.line as owner, s.document_id, s.n, s.quote, d.title, d.file_key, d.do_not_quote from answer_sources s
      join questions x on x.id = s.question_id join documents d on d.id = s.document_id where x.matter_id = $1 and x.id = any($2) order by s.line, s.ord`, [m, questions]))).by;
  }
  /** Puts an answer in place of any earlier one. */
  async answer(q: Q, who: Who, m: string, question: string, lines: Line[], read: number, total: number) {
    const k = await this.key(q, who, m);
    await q("delete from answer_sources where question_id = $1", [question]);
    const done = await q("update questions set answer = $2, unsourced = $3, pages_read = $4, pages_total = $5, withdrawn = false, answered_at = now() where id = $1 and matter_id = $6 returning id",
      [question, k.sealText(`a/${question}`, JSON.stringify(lines.map(({ kind, text }) => ({ kind, text })))), lines.some((l) => l.kind === "fact" && !l.sources.length), read, total, m]);
    if (!done.length) return; // deleted while it was being answered
    for (const [line, l] of lines.entries()) for (const [ord, s] of l.sources.entries()) {
      const [d] = await q("select file_key from documents where id = $1 and matter_id = $2", [s.doc, m]), id = randomUUID();
      await q("insert into answer_sources (id, question_id, document_id, firm_id, line, ord, n, quote) values ($1,$2,$3,$4,$5,$6,$7,$8)", [id, question, s.doc, who.firmId, line, ord, s.page, this.vault.sealQuote({ firm: who.firmId, matter: m, doc: s.doc }, d!.file_key, id, s.quote)]);
    }
  }
  /** What was found in the case's orders. `seen` is true if a quote that is on its page gives this very date. */
  async orders(q: Q, who: Who, m: string) {
    const rows = await q("select r.id, r.document_id as doc, d.title, r.body, r.state, r.created_at as at, u.name as by from order_readings r join documents d on d.id = r.document_id left join users u on u.id = r.reviewed_by where r.matter_id = $1 order by r.created_at desc, r.id", [m]); if (!rows.length) return [];
    const k = await this.key(q, who, m), { by } = await this.check(q, who, m, await q("select s.id, s.reading_id || '/' || s.line as owner, s.document_id, s.n, s.quote, d.title, d.file_key, d.do_not_quote from order_sources s join order_readings r on r.id = s.reading_id join documents d on d.id = s.document_id where r.matter_id = $1 order by s.line, s.ord", [m]));
    return rows.map(({ body, ...r }) => { const b = JSON.parse(k.openText(`o/${r.id}`, body)) as { unread: number; lines: Omit<OrderLine, "sources">[] };
      return { ...r, unread: b.unread, lines: b.lines.map((l, i) => { const sources = by.get(`${r.id}/${i}`) ?? []; return { ...l, seen: !!l.date && sources.some((s) => s.check !== "missing" && datesIn(s.quote).has(l.date)), sources }; }) }; });
  }
  /** Puts a reading in place of the last one of the same paper. */
  async order(q: Q, who: Who, m: string, doc: string, lines: OrderLine[], unread: number) {
    const k = await this.key(q, who, m), r = randomUUID(), [d] = await q("select file_key from documents where id = $1 and matter_id = $2", [doc, m]); if (!d) throw new NotFoundException("Not found.");
    await q("delete from order_readings where document_id = $1", [doc]);
    await q("insert into order_readings (id, firm_id, matter_id, document_id, body, asked_by) values ($1,$2,$3,$4,$5,$6)", [r, who.firmId, m, doc, k.sealText(`o/${r}`, JSON.stringify({ unread, lines: lines.map(({ sources: _, ...l }) => l) })), who.userId]);
    for (const [line, l] of lines.entries()) for (const [ord, s] of l.sources.entries()) { const id = randomUUID();
      await q("insert into order_sources (id, reading_id, document_id, firm_id, line, ord, n, quote) values ($1,$2,$3,$4,$5,$6,$7,$8)", [id, r, doc, who.firmId, line, ord, s.page, this.vault.sealQuote({ firm: who.firmId, matter: m, doc }, d.file_key, id, s.quote)]); }
  }
  /** The summary and the clause review of one paper, or of every paper. `changed`: a page was read again or corrected since. */
  async reviews(q: Q, who: Who, m: string, doc?: string) {
    const rows = await q(`select r.id, r.kind, r.document_id as doc, d.title, r.body, r.state, r.created_at as at, u.name as by, r.checked_at, exists (select 1 from pages p where p.document_id = r.document_id and p.updated_at > r.created_at) as changed
      from paper_reviews r join documents d on d.id = r.document_id left join users u on u.id = r.checked_by where r.matter_id = $1 and ($2::uuid is null or r.document_id = $2) order by d.created_at, r.kind, r.id`, [m, doc ?? null]); if (!rows.length) return [];
    const k = await this.key(q, who, m), { by } = await this.check(q, who, m, await q("select s.id, s.review_id || '/' || s.line as owner, s.document_id, s.n, s.quote, d.title, d.file_key, d.do_not_quote from review_sources s join documents d on d.id = s.document_id where s.review_id = any($1) order by s.line, s.ord", [rows.map((r) => r.id)]));
    return rows.map(({ body, ...r }) => { const b = JSON.parse(k.openText(`r/${r.id}`, body)) as { unread: number; look?: CheckLook; lines: Omit<ReviewLine, "sources">[] }; return { ...r, unread: b.unread, look: b.look ?? null, lines: b.lines.map((l, i) => ({ ...l, sources: by.get(`${r.id}/${i}`) ?? [] })) }; });
  }
  /** Puts a review in place of the last one of the same paper. The type that a person chose stays. */
  async review(q: Q, who: Who, m: string, doc: string, kind: "summary" | "clauses" | "check", lines: ReviewLine[], unread: number, look?: CheckLook, used: string[] = []) {
    const k = await this.key(q, who, m), r = randomUUID(), [d] = await q("select file_key from documents where id = $1 and matter_id = $2", [doc, m]); if (!d) throw new NotFoundException("Not found.");
    await q("delete from paper_reviews where document_id = $1 and kind = $2", [doc, kind]);
    await q("insert into paper_reviews (id, firm_id, matter_id, document_id, kind, body, asked_by, used) values ($1,$2,$3,$4,$5,$6,$7,$8)", [r, who.firmId, m, doc, kind, k.sealText(`r/${r}`, JSON.stringify({ unread, look, lines: lines.map(({ sources: _, ...l }) => l) })), who.userId, used]);
    const keys = new Map((await q("select id, file_key from documents where matter_id = $1 and id = any($2)", [m, [doc, ...used]])).map((x) => [x.id as string, x.file_key as string]));
    for (const [line, l] of lines.entries()) for (const [ord, s] of l.sources.entries()) { const id = randomUUID(), key = keys.get(s.doc); if (!key) throw new NotFoundException("Not found.");
      await q("insert into review_sources (id, review_id, document_id, firm_id, line, ord, n, quote) values ($1,$2,$3,$4,$5,$6,$7,$8)", [id, r, s.doc, who.firmId, line, ord, s.page, this.vault.sealQuote({ firm: who.firmId, matter: m, doc: s.doc }, key, id, s.quote)]); }
    const t = lines.find((l) => l.k === "type"); if (t) await q("update documents set type = $2, type_ai = true where id = $1 and (type = '' or type_ai)", [doc, t.text]);
  }
  /** Checked sources of a draft, by their own id. */
  async draftSources(q: Q, who: Who, m: string, draft: string) {
    const { by } = await this.check(q, who, m, await q("select s.id, s.id as owner, s.document_id, s.n, s.quote, d.title, d.file_key, d.do_not_quote from draft_sources s join drafts x on x.id = s.draft_id join documents d on d.id = s.document_id where x.matter_id = $1 and x.id = $2", [m, draft]));
    return new Map([...by].map(([k, v]) => [k, v[0]!]));
  }
  /** What advocates say they checked against the judgment itself, oldest first. */
  async checks(q: Q, who: Who, m: string, draft: string): Promise<(Verified & { id: string })[]> {
    const rows = await q("select c.id, c.body, c.checked_at as at, u.name as by from draft_citations c join users u on u.id = c.checked_by where c.draft_id = $1 order by c.checked_at, c.id", [draft]); if (!rows.length) return [];
    const k = await this.key(q, who, m); return rows.map((r) => ({ ...(JSON.parse(k.openText(`j/${r.id}`, r.body)) as Pick<Verified, "cite" | "on" | "source">), id: r.id, by: r.by, at: r.at }));
  }
  /** A source a person adds to a draft. Its words must be on the page. */
  async sourceByHand(q: Q, who: Who, m: string, draft: string, s: Source) {
    const [d] = await q("select title, file_key, do_not_quote from documents where id = $1 and matter_id = $2", [s.doc, m]), id = randomUUID();
    if (!d) throw new NotFoundException("Not found.");
    if (d.do_not_quote) throw new BadRequestException(`${d.title} is marked “Do not quote”.`);
    await this.mustBeThere(q, who, m, [s]);
    await q("insert into draft_sources (id, draft_id, document_id, firm_id, n, quote, by_person) values ($1,$2,$3,$4,$5,$6,true)", [id, draft, s.doc, who.firmId, s.page, this.vault.sealQuote({ firm: who.firmId, matter: m, doc: s.doc }, d.file_key, id, s.quote)]);
    return (await this.draftSources(q, who, m, draft)).get(id)!;
  }
  /** Saves what the AI drafted as version 1. The database refuses it if there is one already. */
  async firstDraft(q: Q, who: Who, m: string, draft: string, lines: DraftLine[]) {
    const k = await this.key(q, who, m), v = randomUUID(), seen = new Map<string, string>(), body: DraftRow[] = [];
    if (!(await q("select 1 from drafts where id = $1 and matter_id = $2", [draft, m])).length) return; // deleted meanwhile
    for (const [i, l] of lines.entries()) {
      const src: string[] = [];
      for (const s of l.sources) {
        const key = `${s.doc}#${s.page}#${s.quote}`; let sid = seen.get(key);
        if (!sid) {
          sid = randomUUID(); seen.set(key, sid); const [d] = await q("select file_key from documents where id = $1 and matter_id = $2", [s.doc, m]);
          if (!d) throw new NotFoundException("Not found.");
          await q("insert into draft_sources (id, draft_id, document_id, firm_id, n, quote) values ($1,$2,$3,$4,$5,$6)", [sid, draft, s.doc, who.firmId, s.page, this.vault.sealQuote({ firm: who.firmId, matter: m, doc: s.doc }, d.file_key, sid, s.quote)]);
        }
        src.push(sid);
      }
      body.push({ id: `a${i + 1}`, k: l.k, text: l.text, src });
    }
    await q("insert into draft_versions (id, draft_id, firm_id, n, origin, body, made_by, as_role) values ($1,$2,$3,1,'ai',$4,$5,ctx_role())", [v, draft, who.firmId, k.sealText(`d/${v}`, JSON.stringify(body)), who.userId]);
  }
  /** The case's papers with their text. `ok` says whether AI may be given the paper. */
  async papers(q: Q, who: Who, m: string, only: string[] | null = null) {
    const docs = await q("select id, title, file_key, do_not_quote, own_draft, ai_may_read(id) as ok from documents where matter_id = $1 and ($2::uuid[] is null or id = any($2)) order by created_at, id", [m, only]);
    const rows = await q("select p.document_id, p.n, p.body, p.how from pages p join documents d on d.id = p.document_id where d.matter_id = $1 and ($2::uuid[] is null or d.id = any($2)) order by p.n", [m, only]), by = new Map<string, typeof rows>();
    for (const p of rows) { const l = by.get(p.document_id); if (l) l.push(p); else by.set(p.document_id, [p]); }
    return docs.map((d) => {
      const all = by.get(d.id) ?? [], read = all.filter((p) => p.how !== "scan" && p.how !== "font");
      return { id: d.id as string, title: d.title as string, restricted: d.do_not_quote as boolean, own: d.own_draft as boolean, ok: d.ok as boolean, unread: all.length - read.length, unchecked: read.filter((p) => p.how === "ai").length,
        pages: read.map((p) => ({ n: p.n as number, text: this.vault.openPage({ firm: who.firmId, matter: m, doc: d.id }, d.file_key, p.n, p.body) })).filter((p) => p.text.trim()) };
    });
  }

  /** The chronology, unless other kinds are asked for. Strategy is loaded only by name, so that it cannot slip into a draft or a list of dates. */
  async load(q: Q, who: Who, m: string, kinds: readonly Kind[] = KINDS): Promise<Item[]> {
    const rows = await q("select f.id, f.kind, f.held, f.body, f.first_body, f.origin, f.state, f.reviewed_at, u.name from findings f left join users u on u.id = coalesce(f.reviewed_by, case when f.origin = 'person' then f.made_by end) where f.matter_id = $1 and f.kind = any($2) order by f.created_at, f.id", [m, kinds]);
    if (!rows.length) return [];
    const k = await this.key(q, who, m), { by, shown } = await this.check(q, who, m, await q(`select s.id, s.finding_id as owner, s.document_id, s.n, s.quote, d.title, d.file_key, d.do_not_quote from finding_sources s
      join findings f on f.id = s.finding_id join documents d on d.id = s.document_id where f.matter_id = $1 and f.kind = any($2) order by s.ord`, [m, kinds]));
    const items = rows.map((r): Item => { const body = k.open(r.id, r.body); return { id: r.id, kind: r.kind, body, first: r.first_body && k.open(r.id, r.first_body), origin: r.origin, state: r.state, held: r.held, by: r.name, at: r.reviewed_at, dateSeen: !body.date || dateOn(shown.get(r.id) ?? "", body.date), sources: by.get(r.id) ?? [] }; });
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
  /** How many sources an entry of these kinds has. */
  async cites(q: Q, m: string, id: string, kinds: readonly Kind[] = KINDS) {
    const [f] = await q("select (select count(*)::int from finding_sources s where s.finding_id = f.id) as n from findings f where id = $1 and matter_id = $2 and kind = any($3)", [id, m, kinds]);
    if (!f) throw new NotFoundException(GONE); return f.n as number;
  }
  async change(q: Q, who: Who, m: string, id: string, edit: (old: Body, kind: Kind) => Body | null, state?: string) {
    const [r] = await q("select body, first_body, kind from findings where id = $1 and matter_id = $2 for update", [id, m]);
    if (!r) throw new NotFoundException(GONE);
    const k = await this.key(q, who, m), old = k.open(id, r.body), next = edit(old, r.kind), changed = next && JSON.stringify(next) !== JSON.stringify(old);
    await q("update findings set body = $2, first_body = $3, state = $4, reviewed_by = $5, reviewed_at = now() where id = $1", [id, changed ? k.seal(id, next) : r.body, changed ? r.first_body ?? r.body : r.first_body, state ?? "accepted", who.userId]);
    return r.kind as Kind;
  }
  /** What no person has reviewed gives way to the new run. What they have reviewed stays, and is not suggested twice. */
  async replace(q: Q, who: Who, m: string, fresh: Found[], kinds: readonly Kind[] = KINDS) {
    await q("delete from findings where matter_id = $1 and kind = any($2) and origin = 'ai' and state = 'new' and first_body is null", [m, kinds]);
    const kept = await this.load(q, who, m, kinds), keep = fresh.filter((f) => !kept.some((k) => same(k, f)));
    await this.add(q, who, m, "ai", keep);
    return { added: keep.length, known: fresh.length - keep.length };
  }
}

const GONE = "This entry is no longer here. A new run may have replaced it.";
function same(k: Item, f: Found) {
  if (k.kind !== f.kind) return false;
  if (f.kind === "summary") return k.state === "accepted";
  const was = k.first ?? k.body, eq = (a = "", b = "") => flat(a).out === flat(b).out;
  if (f.kind === "party") return eq(was.text, f.body.text) || eq(k.body.text, f.body.text);
  if (f.kind === "event" && was.date !== f.body.date && k.body.date !== f.body.date) return false;
  if (f.kind === "strategy") return was.type === f.body.type && (eq(was.title, f.body.title) || eq(k.body.title, f.body.title)); // two points may well rest on the same words
  if (f.kind === "point" && was.type !== f.body.type) return false;
  if (eq(was.title ?? was.text, f.body.title ?? f.body.text)) return true;
  return k.sources.some((a) => f.sources.some((b) => { const x = flat(a.quote).out, y = flat(b.quote).out; return a.doc === b.doc && a.page === b.page && (x.includes(y) || y.includes(x)); }));
}
