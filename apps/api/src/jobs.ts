import { Inject, Injectable, Optional, type BeforeApplicationShutdown, type OnApplicationBootstrap } from "@nestjs/common";
import { Ai, AI, AiDeclined, AiDown, type Attempt, cost } from "./ai";
import { DIGEST, DigestLine, digestPrompt, parseDigest, askPrompt, Book, bytes, checkPrompt, draftPrompt, Fact, Found, joinPrompt, lawPrompt, lawTermsPrompt, Matter, named, notesPrompt, orderPrompt, Paper, parse, parseCheck, parseAnswer, parseDraft, parseLaw, parseNotes, parseOrder, parseReview, parseTerms, parseUpdate, partPrompt, parts, pick, parseStrategy, reviewPrompt, ReviewLine, strategyPrompt, termsPrompt, updatePrompt, wholePrompt } from "./analysis";
import { Alerts } from "./alerts";
import { Authorities, line } from "./authorities";
import { audit, Db, Q, Who } from "./db";
import { Findings, Item } from "./findings";
import { ALONE, ANSWERS, ASIDE, DraftKind, LABEL, OUTLINE } from "./outlines";
import { Plain, Reader } from "./reader";
import { hearingFacts, Lang, letter } from "./letters";
import { CONFIG, Config } from "./config";
import { Mail } from "./mail";
import type { Kept } from "./research";
import { Tally } from "./search";
import { parseTranslation, Tongue, Translations } from "./translate";
import { SPENT } from "./usage";
import { Vault } from "./vault";

interface Job { id: string; firm_id: string; matter_id: string; document_id: string; authority_id: string | null; research_id: string | null; kind: "extract" | "transcribe" | "chronology" | "answer" | "draft" | "order" | "update" | "summary" | "clauses" | "check" | "strategy" | "research" | "notes" | "translate" | "digest"; only_pages: number[] | null; requested_by: string; created_at: Date }
interface Mark { done?: number; total?: number; message?: string; model?: string; tokensIn?: number; tokensOut?: number; attempts?: Attempt[] }
/** AI was turned off, or the person lost access, while the job was running. */
class Stopped extends Plain {}
/** Up to this much text, the whole case goes with a question. Above it, the pages that match best. */
const WHOLE = 400_000, LIBRARY = 160_000;
const AT_ONCE = 3, PAGES_AT_ONCE = 4;

/** Reads documents in the background. Each job runs with the rights of the person who asked for it, checked again as it goes. */
@Injectable()
export class Jobs implements OnApplicationBootstrap, BeforeApplicationShutdown {
  private stop = new AbortController();
  private running = new Set<Promise<void>>();
  private timer?: NodeJS.Timeout;
  constructor(private db: Db, private vault: Vault, private reader: Reader, private findings: Findings, private shelf: Authorities, private translations: Translations, private alerts: Alerts, private mail: Mail, @Inject(CONFIG) private c: Config, @Optional() @Inject(AI) private ai: Ai | null) {}

  onApplicationBootstrap() { this.timer = setInterval(() => this.kick(), 5000); this.timer.unref(); this.kick(); }
  async beforeApplicationShutdown() { clearInterval(this.timer); this.stop.abort(); await Promise.allSettled(this.running); }

  /** Call after adding a job, so it starts now and not at the next check. */
  kick() {
    if (this.stop.signal.aborted || this.running.size >= AT_ONCE) return;
    const p = this.next().then((more) => { this.running.delete(p); if (more) this.kick(); }, (e) => { this.running.delete(p); console.error("Background work failed:", e?.message ?? e); });
    this.running.add(p);
    this.kick();
  }
  private async next() {
    const [j] = await this.db.claim<Job>();
    if (j) await this.run(j);
    return !!j;
  }
  private async run(j: Job) {
    const who: Who = { userId: j.requested_by, firmId: j.firm_id, role: "assistant", ip: "" }; // the database looks up the real role itself
    const mark = (status: string, m: Mark = {}) => this.db.as(who, async (q) => {
      if (m.tokensIn || m.tokensOut) await q("select ai_used($1,$2,$3,$4,$5,$6)", [j.id, j.kind, m.model ?? "", m.tokensIn ?? 0, m.tokensOut ?? 0, cost(this.c, { model: m.model ?? "", tokensIn: m.tokensIn ?? 0, tokensOut: m.tokensOut ?? 0, attempts: m.attempts }, this.alerts)]);
      await q("select mark_job($1,$2,$3,$4,$5,$6,$7,$8)", [j.id, status, m.done ?? null, m.total ?? null, m.message ?? null, m.model ?? null, m.tokensIn ?? 0, m.tokensOut ?? 0]);
    });
    const beat = setInterval(() => mark("running").catch(() => {}), 30_000);
    try {
      if (j.kind !== "extract") await this.within(who);
      const message = await (j.kind === "extract" ? this.extract(j, who, mark) : j.kind === "transcribe" ? this.transcribe(j, who, mark) : j.kind === "chronology" ? this.chronology(j, who, mark) : j.kind === "strategy" ? this.strategy(j, who, mark) : j.kind === "research" ? this.research(j, who, mark) : j.kind === "answer" ? this.answer(j, who, mark) : j.kind === "order" ? this.order(j, who, mark) : j.kind === "update" ? this.update(j, who, mark) : j.kind === "notes" ? this.notes(j, who, mark) : j.kind === "summary" || j.kind === "clauses" ? this.paper(j, j.kind, who, mark) : j.kind === "check" ? this.check(j, who, mark) : j.kind === "translate" ? this.translate(j, who, mark) : j.kind === "digest" ? this.digest(j, who, mark) : this.draft(j, who, mark));
      await mark("done", { message });
    } catch (e: any) {
      if (this.stop.signal.aborted) { await mark("queued"); return; } // the server is restarting: carry on afterwards
      if (e?.code === "42501") e = new Stopped("Stopped: AI is no longer allowed here."); // refused by the database between two checks
      if (!(e instanceof Plain)) { console.error("Job failed:", e?.stack ?? e); this.alerts.raise("background work", `A ${j.kind} job failed unexpectedly (${e?.code ?? e?.name ?? "unknown"}). The details are in the API's own log.`); }
      await mark("failed", { ...(e instanceof AiDeclined && e.used), message: e instanceof Plain ? e.message : "Something went wrong. Please try again." });
    } finally { clearInterval(beat); }
    if (j.kind !== "extract") await this.warn(who).catch((e) => console.error("The allowance warning failed:", e.message));
  }
  /** Asked again before every request, so a long job cannot run far past the firm's allowance. */
  private async within(who: Who) { if (!(await this.db.as(who, (q) => q("select ai_open() as ok")))[0].ok) throw new Stopped(SPENT); }
  private async write(ai: Ai, who: Who, ask: { system: string; text: string }) { await this.within(who); this.stop.signal.throwIfAborted(); return ai.write(ask, this.stop.signal); }
  /** Tells the partners once at 80% and once when the allowance is gone. */
  private async warn(who: Who) {
    for (const n of await this.db.as(who, (q) => q("select * from ai_notice()"))) this.mail.later(n.email, n.level === 100 ? "Your firm's AI allowance for this month is used up" : "Your firm has used 80% of this month's AI allowance",
      `${n.level === 100 ? SPENT : "When it is used up, AI work stops until next month, or until Auxzon raises the allowance. Everything else keeps working."}\n\nSee what was used:\n${this.mail.page("/usage")}`);
  }

  /** The file a job reads: a paper of a case, or a file of the library. */
  private async load(j: Job, who: Who) {
    if (j.authority_id) {
      const [x] = await this.db.as(who, (q) => this.shelf.list(q, who, j.authority_id!)); if (!x) throw new Plain("The person who asked for this no longer has access.");
      const place = this.shelf.place(j.firm_id, x.id); return { place, id: x.id, title: x.checker ? x.title : "a library file", mime: x.mime, key: x.key, data: await this.vault.get(place, x.key), pages: "authority_pages", of: "authority_id", may: "may_edit_authority" };
    }
    const [d] = await this.db.as(who, (q) => q("select title, mime, file_key from documents where id = $1 and matter_id = $2", [j.document_id, j.matter_id]));
    if (!d) throw new Plain("The person who asked for this no longer has access.");
    const place = { firm: j.firm_id, matter: j.matter_id, doc: j.document_id };
    return { place, id: j.document_id, title: d.title as string, mime: d.mime as string, key: d.file_key as string, data: await this.vault.get(place, d.file_key), pages: "pages", of: "document_id", may: "ai_may_read" };
  }

  /** The file's own text. Nothing leaves our servers. */
  private async extract(j: Job, who: Who, mark: (s: string, m?: Mark) => Promise<unknown>) {
    const f = await this.load(j, who), pages = await this.reader.text(f.mime, f.data);
    // PostgreSQL has no trouble with these pages one by one, but one statement keeps a half-read document from ever showing.
    await this.db.as(who, (q) => q(`insert into ${f.pages} (${f.of}, firm_id, n, body, how) select $1, $2, * from unnest($3::int[], $4::bytea[], $5::page_source[]) on conflict do nothing`,
      [f.id, j.firm_id, pages.map((_, i) => i + 1), pages.map((p, i) => this.vault.sealPage(f.place, f.key, i + 1, p.text)), pages.map((p) => p.how)]));
    await mark("running", { done: pages.length, total: pages.length });
    return "";
  }

  /** Sends pictures of the unread pages to the AI service, if this case and this paper allow it. */
  private async transcribe(j: Job, who: Who, mark: (s: string, m?: Mark) => Promise<unknown>) {
    const ai = this.ai; if (!ai) throw new Plain("AI is not set up on this server.");
    const f = await this.load(j, who);
    const allowed = async () => { const [r] = await this.db.as(who, (q) => q(`select ${f.may}($1) as ok`, [f.id])); if (!r.ok) throw new Stopped("Stopped: AI is no longer allowed for this paper."); };
    await allowed();
    // On a retry, pages already read by this job are not sent and paid for again.
    const list = await this.db.as(who, async (q) => {
      const rows = await q<{ n: number }>(`select n from ${f.pages} where ${f.of} = $1 and (($2::int[] is null and how in ('scan', 'font')) or (n = any($2) and updated_at < $3)) order by n`, [f.id, j.only_pages, j.created_at]);
      if (rows.length) await audit(q, who, "ai.pages_sent", { matterId: j.matter_id ?? undefined, entityId: f.id, detail: { title: f.title, pages: rows.map((r) => r.n), model: ai.model } });
      return rows.map((r) => r.n);
    });
    const missed: number[] = [], left = [...list]; let done = 0, down: unknown;
    await mark("running", { done, total: list.length });
    const worker = async () => {
      for (let n; !down && (n = left.shift());) try {
        const picture = await this.reader.picture(f.mime, f.data, n); await allowed(); await this.within(who); this.stop.signal.throwIfAborted();
        const r = await ai.transcribe(picture, this.stop.signal);
        if (r.text === null) missed.push(n);
        else {
          const text = r.text === "[blank page]" ? "" : r.text, body = this.vault.sealPage(f.place, f.key, n, text);
          // A person's correction made in the meantime is kept.
          await this.db.as(who, (q) => q(`update ${f.pages} set body = $3, how = 'ai', updated_at = now() where ${f.of} = $1 and n = $2 and (how in ('scan', 'font') or (n = any($4) and updated_at < $5))`, [f.id, n, body, j.only_pages, j.created_at]));
        }
        await mark("running", { done: ++done, model: r.model, tokensIn: r.tokensIn, tokensOut: r.tokensOut, attempts: r.attempts });
      } catch (e) {
        if (this.stop.signal.aborted || e instanceof AiDown || e instanceof Stopped || !(e instanceof Plain)) { down ??= e; return; }
        missed.push(n); await mark("running", { done: ++done }); // this page's picture could not be made
      }
    };
    await Promise.all(Array.from({ length: PAGES_AT_ONCE }, worker));
    if (down) throw down;
    missed.sort((a, b) => a - b);
    return missed.length ? `Could not read page${missed.length > 1 ? "s" : ""} ${missed.join(", ")}.` : "";
  }

  /** What AI may be given of this case, under short names, and a check to repeat before each sending. */
  private async bundle(q: Q, who: Who, m: string) {
    const [matter] = await q("select title, case_number, court, side, about, ai_on_matter(id) as ok from matters where id = $1", [m]);
    if (!matter) throw new Plain("The person who asked for this no longer has access.");
    if (!matter.ok) throw new Stopped("Stopped: AI is not allowed for this case.");
    const docs = (await this.findings.papers(q, who, m)).filter((d) => !d.own), open = docs.filter((d) => d.ok), ids = new Map<string, string>(), papers: Paper[] = [];
    for (const d of open) if (d.pages.length) { const id = `D${papers.length + 1}`; ids.set(id, d.id); papers.push({ id, title: d.title, restricted: d.restricted, pages: d.pages }); }
    if (!papers.length) throw new Plain("There is no text to work from yet. Add papers, or read the scanned pages first.");
    const allowed = (q: Q) => q("select ai_on_matter($1) and (select count(*) from documents d where d.id = any($2) and ai_may_read(d.id)) = $3 as ok", [m, [...ids.values()], ids.size]).then(([r]) => { if (!r.ok) throw new Stopped("Stopped: AI was turned off, or a paper was taken out, while this was running."); });
    return { matter: matter as Matter, papers, ids, allowed, skipped: open.reduce((n, d) => n + d.unread, 0), kept: docs.length - open.length };
  }
  private log(q: Q, who: Who, j: Job, papers: Paper[], model: string) {
    return audit(q, who, j.kind === "answer" ? "ai.question_sent" : j.kind === "order" ? "ai.order_sent" : j.kind === "summary" || j.kind === "clauses" ? "ai.paper_sent" : "ai.case_sent", { matterId: j.matter_id, detail: { papers: papers.map((p) => p.title), count: papers.reduce((n, p) => n + p.pages.length, 0), model } });
  }

  /** Finds the next date and the directions in one order. Only that paper is sent. */
  private async order(j: Job, who: Who, mark: (s: string, m?: Mark) => Promise<unknown>) {
    const ai = this.ai; if (!ai) throw new Plain("AI is not set up on this server.");
    const allowed = async (q: Q) => { const [r] = await q("select ai_may_read($1) as ok", [j.document_id]); if (!r.ok) throw new Stopped("Stopped: AI is no longer allowed for this paper."); };
    const { paper, unread } = await this.db.as(who, async (q) => {
      await allowed(q); const d = (await this.findings.papers(q, who, j.matter_id, [j.document_id]))[0]; if (!d) throw new Plain("The person who asked for this no longer has access.");
      if (!d.pages.length) throw new Plain("There is no text to read in this paper yet. Read its pages first.");
      const paper: Paper = { id: "D1", title: d.title, restricted: d.restricted, pages: d.pages }; if (bytes([paper]) > WHOLE) throw new Plain("This paper is too long to be read as one order. Add the order as a paper of its own.");
      await this.log(q, who, j, [paper], ai.model); return { paper, unread: d.unread };
    });
    this.stop.signal.throwIfAborted();
    const r = await this.write(ai, who, orderPrompt(paper)), lines = parseOrder(r.text, paper);
    await mark("running", { model: r.model, tokensIn: r.tokensIn, tokensOut: r.tokensOut, attempts: r.attempts });
    if (!lines.length || r.cut) throw new Plain("The AI gave no usable answer. Please try again.");
    await this.db.as(who, async (q) => { await allowed(q); await this.findings.order(q, who, j.matter_id, j.document_id, lines.map((l) => ({ ...l, sources: l.sources.map((s) => ({ ...s, doc: j.document_id })) })), unread); });
    return "";
  }

  /** Summarises one paper, or looks at the clauses of an agreement. Only that paper is sent. A long one goes in parts. */
  private async paper(j: Job, kind: "summary" | "clauses", who: Who, mark: (s: string, m?: Mark) => Promise<unknown>) {
    const ai = this.ai; if (!ai) throw new Plain("AI is not set up on this server.");
    const allowed = async (q: Q) => { const [r] = await q("select ai_may_read($1) as ok", [j.document_id]); if (!r.ok) throw new Stopped("Stopped: AI is no longer allowed for this paper."); };
    const { matter, paper, unread } = await this.db.as(who, async (q) => {
      await allowed(q); const [matter] = await q("select title, case_number, court, side, about from matters where id = $1", [j.matter_id]), [d] = await this.findings.papers(q, who, j.matter_id, [j.document_id]); if (!d || !matter) throw new Plain("The person who asked for this no longer has access.");
      if (!d.pages.length) throw new Plain("There is no text to read in this paper yet. Read its pages first.");
      const paper: Paper = { id: "D1", title: d.title, restricted: d.restricted, pages: d.pages }; await this.log(q, who, j, [paper], ai.model); return { matter: matter as Matter, paper, unread: d.unread };
    });
    const list = parts([paper]), lines: ReviewLine[] = [];
    for (const [i, [p]] of list.entries()) {
      await mark("running", { done: i, total: list.length }); if (i) await this.db.as(who, allowed);
      const r = await this.write(ai, who, reviewPrompt(kind, matter, p!, i + 1, list.length)), got = parseReview(kind, r.text, p!, list.length === 1);
      await mark("running", { model: r.model, tokensIn: r.tokensIn, tokensOut: r.tokensOut, attempts: r.attempts });
      if (!got.length || r.cut) throw new Plain("The AI gave no usable answer. Please try again.");
      lines.push(...got.filter((l) => l.k !== "type" || !i));
    }
    const kept = lines.some((l) => l.k === "clause" || l.k === "absent") ? lines.filter((l) => l.k !== "none") : lines.filter((l, i) => l.k !== "none" || lines.findIndex((x) => x.k === "none") === i); // one part of a long agreement may set no terms
    await this.db.as(who, async (q) => { await allowed(q); await this.findings.review(q, who, j.matter_id, j.document_id, kind, kept.map((l) => ({ ...l, sources: l.sources.map((s) => ({ ...s, doc: j.document_id })) })), unread); });
    await mark("running", { done: list.length, total: list.length });
    return "";
  }

  /** Checks a draft that was written elsewhere. It goes with the accepted entries and the paper it answers. The judgments it names are found here, not by AI. */
  private async check(j: Job, who: Who, mark: (s: string, m?: Mark) => Promise<unknown>) {
    const ai = this.ai; if (!ai) throw new Plain("AI is not set up on this server.");
    const c = await this.db.as(who, async (q) => {
      const [matter] = await q("select title, case_number, court, side, about, ai_may_read($2) as ok from matters where id = $1", [j.matter_id, j.document_id]); if (!matter) throw new Plain("The person who asked for this no longer has access.");
      if (!matter.ok) throw new Stopped("Stopped: AI is no longer allowed for this paper.");
      const [x] = await q("select check_as, check_answers from jobs where id = $1", [j.id]), kind = x.check_as as DraftKind, docs = await this.findings.papers(q, who, j.matter_id), d = docs.find((y) => y.id === j.document_id)!, answers: Paper[] = [];
      if (!d.pages.length) throw new Plain("There is no text to read in this paper yet. Read its pages first.");
      if (kind in ANSWERS) { const p = docs.find((y) => y.id === x.check_answers && y.ok); if (!p) throw new Plain("The paper being answered was deleted or kept from AI. Start the check again."); if (!p.pages.length || p.unread) throw new Plain(`${p.title} has pages that are not read yet. Read them first.`); answers.push({ id: "D2", title: p.title, restricted: p.restricted, pages: p.pages }); }
      // A draft proves nothing, so an entry that rests on one cannot be used to check it.
      const given = new Map(docs.filter((y) => y.ok && !y.own && y.id !== d.id).map((y) => [y.id, y])), take = (await this.findings.load(q, who, j.matter_id)).filter((i) => i.state === "accepted" && ["event", "party", "dispute"].includes(i.kind)), may = take.filter((i) => !i.held && i.sources.every((s) => given.has(s.doc)));
      const facts = may.map((i, n): Fact => ({ id: `F${n + 1}`, kind: i.kind, body: i.body, sources: i.sources.filter((s) => s.check !== "missing"), secret: i.sources.some((s) => s.doNotQuote) }));
      const used = [...new Set([...may.flatMap((i) => i.sources.map((s) => s.doc)), ...(answers.length ? [x.check_answers as string] : [])])], all = [d.id, ...used];
      const draft: Paper = { id: "D1", title: d.title, restricted: false, pages: d.pages }, ask = checkPrompt(matter as Matter, LABEL[kind], OUTLINE[kind], draft, facts, answers);
      if (Buffer.byteLength(ask.text) > 2 * WHOLE) throw new Plain("There is too much text to check in one go. Split the draft, or reject events that do not matter.");
      const allowed = (q: Q) => q("select (select count(*) from documents d where d.matter_id = $1 and d.id = any($2) and ai_may_read(d.id)) = $3 as ok", [j.matter_id, all, all.length]).then(([r]) => { if (!r.ok) throw new Stopped("Stopped: AI was turned off, or a paper was taken out, while this was running."); });
      await audit(q, who, "ai.check_sent", { matterId: j.matter_id, detail: { entries: facts.length, papers: [draft, ...answers].map((p) => p.title), count: [draft, ...answers].reduce((n, p) => n + p.pages.length, 0), model: ai.model } });
      return { ask, draft, facts, answers, used, allowed, matter, unread: d.unread, left: take.length - may.length, answered: x.check_answers as string, look: { as: kind, answers: answers[0]?.title ?? "", entries: facts.length } };
    });
    this.stop.signal.throwIfAborted();
    const r = await this.write(ai, who, c.ask), lines = parseCheck(r.text, c.draft, c.facts, c.answers); await mark("running", { model: r.model, tokensIn: r.tokensIn, tokensOut: r.tokensOut, attempts: r.attempts });
    if (!lines.length || r.cut) throw new Plain("The AI gave no usable answer. Please try again.");
    const place = new Map([["D1", j.document_id], ["D2", c.answered]]), other = lines.find((l) => l.k === "none"), kept = other ? [other] : [...lines, ...named(c.draft, c.matter.title)];
    await this.db.as(who, async (q) => { await c.allowed(q); await this.findings.review(q, who, j.matter_id, j.document_id, "check", kept.map((l) => ({ ...l, sources: l.sources.map((s) => ({ doc: place.get(s.doc) ?? s.doc, page: s.page, quote: s.quote })) })), c.unread, c.look, c.used); });
    return c.left ? `${c.left} accepted ${c.left === 1 ? "entry was" : "entries were"} left out, because a paper behind ${c.left === 1 ? "it is" : "them is"} kept from AI, was deleted, or is itself a draft.` : "";
  }

  /** Translates one paper page by page. Each page goes alone, with the edges of its neighbours for the sense. A finished page is kept even if a later one fails. */
  private async translate(j: Job, who: Who, mark: (s: string, m?: Mark) => Promise<unknown>) {
    const ai = this.ai; if (!ai) throw new Plain("AI is not set up on this server.");
    const allowed = async (q: Q) => { const [r] = await q("select ai_may_read($1) as ok", [j.document_id]); if (!r.ok) throw new Stopped("Stopped: AI is no longer allowed for this paper."); };
    const { work, key } = await this.db.as(who, async (q) => {
      await allowed(q); const [x] = await q("select t.lang, d.file_key from jobs j join translations t on t.id = j.translation_id join documents d on d.id = t.document_id where j.id = $1", [j.id]); if (!x) throw new Plain("This translation was deleted.");
      // On a retry, pages this job has already done are not sent and paid for again.
      const done = new Set((await q("select n from translation_pages where translation_id = (select translation_id from jobs where id = $1) and greatest(updated_at, checked_at) >= $2", [j.id, j.created_at])).map((p) => p.n as number)), w = await this.translations.work(q, who, j.matter_id, j.document_id, x.lang as Tongue, j.only_pages); if (!w) throw new Plain("This translation was deleted.");
      const pages = w.pages.filter((p) => !done.has(p.n)), sent = pages.filter((p) => !p.same).map((p) => p.n);
      if (sent.length) await audit(q, who, "ai.translation_sent", { matterId: j.matter_id, entityId: j.document_id, detail: { title: w.title, pages: sent, model: ai.model } });
      return { work: { ...w, pages }, key: x.file_key as string };
    });
    const left = [...work.pages], missed: number[] = []; let done = 0, down: unknown; await mark("running", { done, total: left.length });
    const worker = async () => {
      for (let p; !down && (p = left.shift());) try {
        let text: string | null = p.from, r;
        if (!p.same) { await this.db.as(who, allowed); r = await this.write(ai, who, p.ask()); text = r.cut ? null : parseTranslation(r.text); }
        await mark("running", { done: ++done, ...(r && { model: r.model, tokensIn: r.tokensIn, tokensOut: r.tokensOut, attempts: r.attempts }) });
        if (text === null) missed.push(p.n);
        else await this.db.as(who, async (q) => { await allowed(q); await this.translations.save(q, who, j.matter_id, j.document_id, key, work.id, p.n, { text: text!, of: p.of, ...(p.same && { same: true }) }, j.created_at); });
      } catch (e: any) {
        if (e instanceof AiDeclined) { missed.push(p.n); await mark("running", { done: ++done, ...e.used }); continue; }
        down ??= e?.code === "23503" ? new Plain("This translation was deleted.") : e; return;
      }
    };
    await Promise.all(Array.from({ length: PAGES_AT_ONCE }, worker)); if (down) throw down;
    missed.sort((a, b) => a - b);
    return [missed.length && `Page${missed.length > 1 ? "s" : ""} ${missed.join(", ")} could not be translated. Try ${missed.length > 1 ? "them" : "it"} again.`, work.unread && `${work.unread} page${work.unread > 1 ? "s were" : " was"} left out, because ${work.unread > 1 ? "they have" : "it has"} not been read yet.`].filter(Boolean).join(" ");
  }

  /** Puts the notes of one talk in order. Only those notes and the case's details are sent. */
  private async notes(j: Job, who: Who, mark: (s: string, m?: Mark) => Promise<unknown>) {
    const ai = this.ai; if (!ai) throw new Plain("AI is not set up on this server.");
    const load = async (q: Q) => {
      const [matter] = await q("select title, case_number, court, side, about, ai_on_matter(id) as ok from matters where id = $1", [j.matter_id]); if (!matter) throw new Plain("The person who asked for this no longer has access.");
      if (!matter.ok) throw new Stopped("Stopped: AI is not allowed for this case.");
      const [x] = await q("select x.id, x.kind, x.on_date::text as date, x.body, x.rev from contacts x join jobs j on j.contact_id = x.id where j.id = $1 and x.matter_id = $2", [j.id, j.matter_id]); if (!x) throw new Plain("These notes were deleted, or are no longer open to the person who asked.");
      return { x, matter: matter as Matter, k: await this.findings.key(q, who, j.matter_id) };
    };
    const { ask, rev } = await this.db.as(who, async (q) => {
      const { x, matter, k } = await load(q), b = JSON.parse(k.openText(`ct/${x.id}`, x.body)) as { subject: string; text: string };
      await audit(q, who, "ai.notes_sent", { matterId: j.matter_id, entityId: x.id, detail: { model: ai.model } });
      return { ask: notesPrompt({ matter, date: x.date, kind: x.kind, subject: b.subject, notes: b.text }), rev: x.rev as number };
    });
    this.stop.signal.throwIfAborted();
    const r = await this.write(ai, who, ask), lines = parseNotes(r.text);
    await mark("running", { model: r.model, tokensIn: r.tokensIn, tokensOut: r.tokensOut, attempts: r.attempts });
    if (!lines.length || r.cut) throw new Plain("The AI gave no usable summary. Please try again.");
    await this.db.as(who, async (q) => { const { x, k } = await load(q); if (!(await q("update contacts set summary = $2 where id = $1 and rev = $3 returning id", [x.id, k.sealText(`cs/${x.id}`, JSON.stringify(lines)), rev])).length) throw new Plain("The notes were changed meanwhile. Ask again."); });
    return "";
  }

  /** Drafts a message to the client from what people have entered about the hearing. No paper is sent, and nothing goes to the client from here. */
  private async update(j: Job, who: Who, mark: (s: string, m?: Mark) => Promise<unknown>) {
    const ai = this.ai; if (!ai) throw new Plain("AI is not set up on this server.");
    const load = async (q: Q) => {
      const [matter] = await q("select title, case_number, court, side, about, ai_on_matter(id) as ok from matters where id = $1", [j.matter_id]); if (!matter) throw new Plain("The person who asked for this no longer has access.");
      if (!matter.ok) throw new Stopped("Stopped: AI is not allowed for this case.");
      const [x] = await q("select x.id, x.lang, x.note, x.hearing_id, x.body is not null as written, c.name, f.name as firm from client_updates x join jobs j on j.update_id = x.id join firms f on f.id = x.firm_id left join clients c on c.id = x.client_id where j.id = $1 and x.matter_id = $2", [j.id, j.matter_id]);
      if (!x) throw new Plain("This update was deleted."); if (x.written) throw new Plain("This update has already been written."); if (!x.name) throw new Plain("This client was deleted.");
      return { x, matter: matter as Matter, k: await this.findings.key(q, who, j.matter_id) };
    };
    const ask = await this.db.as(who, async (q) => {
      const { x, matter, k } = await load(q), f = await hearingFacts(q, j.matter_id, x.hearing_id), note = k.openText(`un/${x.id}`, x.note); if (!f.hearing?.result && !note) throw new Plain("The hearing this was about has no result any more. Start again.");
      await audit(q, who, "ai.update_sent", { matterId: j.matter_id, entityId: x.id, detail: { model: ai.model } });
      return updatePrompt({ matter, ...f, note, lang: x.lang });
    });
    this.stop.signal.throwIfAborted();
    const r = await this.write(ai, who, ask), text = parseUpdate(r.text);
    await mark("running", { model: r.model, tokensIn: r.tokensIn, tokensOut: r.tokensOut, attempts: r.attempts });
    if (!text || r.cut) throw new Plain("The AI gave no usable message. Please try again.");
    await this.db.as(who, async (q) => { const { x, k } = await load(q); if (!(await q("update client_updates set body = $2 where id = $1 and body is null returning id", [x.id, k.sealText(`u/${x.id}`, JSON.stringify(letter(x.lang as Lang, x.name, text, x.firm)))])).length) throw new Plain("This update was changed meanwhile."); });
    return "";
  }

  /** Answers one question from this case's papers and no others. */
  private async answer(j: Job, who: Who, mark: (s: string, m?: Mark) => Promise<unknown>) {
    const ai = this.ai; if (!ai) throw new Plain("AI is not set up on this server.");
    const { question, body, c } = await this.db.as(who, async (q) => {
      const c = await this.bundle(q, who, j.matter_id), [x] = await q("select x.id, x.body from questions x join jobs j on j.question_id = x.id where j.id = $1 and x.matter_id = $2", [j.id, j.matter_id]);
      if (!x) throw new Plain("This question was deleted.");
      return { c, question: x.id as string, body: (await this.findings.key(q, who, j.matter_id)).openText(`q/${x.id}`, x.body) };
    });
    const send = async (papers: Paper[], ask: { system: string; text: string }) => {
      await this.db.as(who, async (q) => { await c.allowed(q); if (papers.length) await this.log(q, who, j, papers, ai.model); });
      this.stop.signal.throwIfAborted();
      const r = await this.write(ai, who, ask);
      await mark("running", { model: r.model, tokensIn: r.tokensIn, tokensOut: r.tokensOut, attempts: r.attempts });
      return r;
    };
    const count = (ps: Paper[]) => ps.reduce((n, p) => n + p.pages.length, 0), some = bytes(c.papers) > WHOLE; let papers = c.papers;
    if (some) {
      papers = pick(c.papers, [body, ...parseTerms((await send([], termsPrompt(body))).text)], WHOLE);
      if (!papers.length) { await this.db.as(who, async (q) => { await c.allowed(q); await this.findings.answer(q, who, j.matter_id, question, [{ kind: "none", text: "No page matched the words of this question. Try other words, or name the paper you mean.", sources: [] }], 0, count(c.papers)); }); return ""; }
    }
    const r = await send(papers, askPrompt(c.matter, papers, body, some)), lines = parseAnswer(r.text, papers);
    if (!lines.length) throw new Plain("The AI gave no usable answer. Please try again.");
    await this.db.as(who, async (q) => { await c.allowed(q); await this.findings.answer(q, who, j.matter_id, question, lines.map((l) => ({ ...l, sources: l.sources.map((s) => ({ ...s, doc: c.ids.get(s.doc)! })) })), count(papers), count(c.papers)); });
    return r.cut ? "The answer was cut short, so something may be missing." : "";
  }

  /** Answers a question of law from the pages of the library that match it best. No case has any part in it. */
  private async research(j: Job, who: Who, mark: (s: string, m?: Mark) => Promise<unknown>) {
    const ai = this.ai; if (!ai) throw new Plain("AI is not set up on this server.");
    const x = j.research_id!, look = async () => {
      const r = await this.db.as(who, async (q) => ({ row: (await q("select body, is_lawyer() as ok from research where id = $1", [x]))[0], items: await this.shelf.list(q, who) }));
      if (!r.row) throw new Plain("This question was deleted."); if (!r.row.ok) throw new Stopped("Stopped: you can no longer ask questions."); return r;
    };
    const { row, items } = await look(), question = this.vault.openResearch(j.firm_id, x, row.body), ready = items.filter((i) => i.pages > i.unread), total = ready.reduce((n, i) => n + i.pages - i.unread, 0);
    if (!total) throw new Plain("The library has no text to answer from yet. Add judgments and Acts first.");
    const send = async (books: Book[], ask: { system: string; text: string }) => {
      // The files must still be there, and still be open to the person who asked.
      const open = new Set((await look()).items.map((i) => i.id)); if (books.some((b) => !open.has(ids.get(b.id)!))) throw new Stopped("Stopped: a file was taken out of the library while this was running. Please ask again.");
      if (books.length) await this.db.as(who, (q) => audit(q, who, "ai.library_sent", { entityId: x, detail: { files: books.length, count: books.reduce((n, b) => n + b.pages.length, 0), model: ai.model } }));
      const r = await this.write(ai, who, ask); await mark("running", { model: r.model, tokensIn: r.tokensIn, tokensOut: r.tokensOut, attempts: r.attempts }); return r;
    };
    const ids = new Map(ready.map((i, n) => [`D${n + 1}`, i.id])), short = new Map([...ids].map(([d, i]) => [i, d])), size = (t: string) => Buffer.byteLength(t) + 100;
    const save = (lines: Kept[], read: number) => this.db.as(who, (q) => q("update research set answer = $2, pages_read = $3, pages_total = $4, answered_at = now() where id = $1", [x, this.vault.sealResearch(j.firm_id, x, JSON.stringify(lines), true), read, total]));
    let all: { doc: string; n: number; text: string }[] | null = [], bytes = 0; const use = new Map<string, Set<number>>();
    for await (const p of this.shelf.read(who, ready)) { bytes += size(p.text); if (bytes > LIBRARY) { all = null; break; } all!.push({ doc: p.item.id, n: p.n, text: p.text }); }
    if (!all) {
      const t = new Tally<{ doc: string; n: number; size: number }>([question, ...parseTerms((await send([], lawTermsPrompt(question))).text)]);
      for await (const p of this.shelf.read(who, ready)) t.add({ doc: p.item.id, n: p.n, size: size(p.text) }, `${p.item.title} ${p.item.citation} ${p.item.subject}\n${p.text}`);
      let left = LIBRARY; for (const { page } of t.ranked()) { if (page.size > left) continue; left -= page.size; use.set(page.doc, (use.get(page.doc) ?? new Set()).add(page.n)); }
      if (!use.size) { await save([{ kind: "none", text: "No page of the library matched the words of this question. Try other words, or add the judgment or Act you have in mind.", sources: [] }], 0); return ""; }
      all = []; for await (const p of this.shelf.read(who, ready.filter((i) => use.has(i.id)), use)) all.push({ doc: p.item.id, n: p.n, text: p.text });
    }
    const some = use.size > 0, books = ready.flatMap((i): Book[] => { const pages = all!.filter((p) => p.doc === i.id); return pages.length ? [{ id: short.get(i.id)!, title: i.title, about: line(i), restricted: false, pages }] : []; });
    const r = await send(books, lawPrompt(books, question, some)), lines = parseLaw(r.text, books); if (!lines.length) throw new Plain("The AI gave no usable answer. Please try again.");
    await look();
    await save(lines.map((l) => ({ ...l, sources: l.sources.map((s) => ({ ...s, doc: ids.get(s.doc)!, title: books.find((b) => b.id === s.doc)!.title })) })), all.length);
    return r.cut ? "The answer was cut short, so something may be missing." : "";
  }

  /** Summarises one judgment of the library, from its own pages. A long one goes in parts. */
  private async digest(j: Job, who: Who, mark: (s: string, m?: Mark) => Promise<unknown>) {
    const ai = this.ai; if (!ai) throw new Plain("AI is not set up on this server.");
    const x = j.authority_id!, look = async () => { const r = await this.db.as(who, async (q) => ({ item: (await this.shelf.list(q, who, x))[0], ok: (await q("select is_lawyer() as ok"))[0].ok })); if (!r.item || !r.ok) throw new Stopped("Stopped: this file is no longer open to the person who asked."); return r.item; };
    const item = await look(), all: { n: number; text: string }[] = []; for await (const p of this.shelf.read(who, [item])) all.push({ n: p.n, text: p.text });
    if (!all.length) throw new Plain("No page of this judgment has been read yet.");
    await this.db.as(who, (q) => audit(q, who, "ai.library_sent", { entityId: x, detail: { files: 1, count: all.length, model: ai.model } }));
    const list = parts([{ id: "D1", title: item.title, restricted: false, pages: all }]), lines: DigestLine[] = [];
    for (const [i, [p]] of list.entries()) {
      await mark("running", { done: i, total: list.length }); if (i) await look();
      const r = await this.write(ai, who, digestPrompt({ ...p!, about: line(item) }, i + 1, list.length)); await mark("running", { model: r.model, tokensIn: r.tokensIn, tokensOut: r.tokensOut, attempts: r.attempts });
      const got = parseDigest(r.text, p!); if (r.cut || (!got.length && list.length === 1)) throw new Plain("The AI gave no usable summary. Please try again.");
      lines.push(...got.filter((l) => l.k !== "about" || !lines.some((y) => y.k === "about")));
    }
    if (!lines.length) throw new Plain("The AI gave no usable summary. Please try again.");
    const kept = JSON.stringify(DIGEST.flatMap((k) => lines.filter((l) => l.k === k)).map(({ k, text, sources }) => ({ k, text, sources: sources.map((s) => ({ page: s.page, quote: s.quote })) })));
    await look(); await this.db.as(who, async (q) => { await q("delete from digests where id = $1", [x]); await q("insert into digests (id, firm_id, body, unread, made_by) values ($1,$2,$3,$4,$5)", [x, j.firm_id, this.vault.sealDigest(j.firm_id, x, kept), item.unread, who.userId]); });
    return "";
  }

  /** Drafts from what people have accepted, the paper being answered, and nothing else. Papers marked "do not quote" have no part in it. */
  private async draft(j: Job, who: Who, mark: (s: string, m?: Mark) => Promise<unknown>) {
    const ai = this.ai; if (!ai) throw new Plain("AI is not set up on this server.");
    const c = await this.db.as(who, async (q) => {
      const [matter] = await q("select title, case_number, court, side, about, ai_on_matter(id) as ok from matters where id = $1", [j.matter_id]);
      if (!matter) throw new Plain("The person who asked for this no longer has access.");
      if (!matter.ok) throw new Stopped("Stopped: AI is not allowed for this case.");
      const [d] = await q(`select d.*, f.body as format, f.approved_by from drafts d join jobs j on j.draft_id = d.id left join formats f on f.id = d.format_id where j.id = $1 and d.matter_id = $2`, [j.id, j.matter_id]);
      if (!d) throw new Plain("This draft was deleted.");
      if (!d.standard && !d.approved_by) throw new Plain("The format was changed or removed and is no longer approved. Start a new draft.");
      if ((await q("select 1 from draft_versions where draft_id = $1", [d.id])).length) throw new Plain("This draft has already been written.");
      const docs = await this.findings.papers(q, who, j.matter_id), open = new Map(docs.filter((x) => x.ok && !x.restricted).map((x) => [x.id, x])), used = new Set<string>();
      const take = (await this.findings.load(q, who, j.matter_id)).filter((i) => i.state === "accepted" && ["event", "party", "dispute"].includes(i.kind)), may = take.filter((i) => !i.held && i.sources.every((s) => open.has(s.doc)));
      const facts = may.map((i, n): Fact => ({ id: `F${n + 1}`, kind: i.kind, body: i.body, sources: i.sources.filter((s) => s.check !== "missing") }));
      const k = await this.findings.key(q, who, j.matter_id), kind = d.kind as DraftKind, note = k.openText(`n/${d.id}`, d.note);
      if (!facts.some((f) => f.kind === "event") && !(ALONE.includes(kind) && note)) throw new Plain("No accepted event can be used. Accept events on the Chronology page first.");
      for (const f of facts) for (const s of f.sources) used.add(s.doc);
      const answers: Paper[] = [];
      if (d.kind in ANSWERS) {
        const p = open.get(d.answers_id); if (!p) throw new Plain("The paper being answered was deleted, kept from AI or marked “Do not quote”. Start a new draft.");
        if (!p.pages.length || p.unread) throw new Plain(`${p.title} has pages that are not read yet. Read them first.`);
        used.add(p.id); answers.push({ id: "D1", title: p.title, restricted: false, pages: p.pages });
      }
      const allowed = (q: Q) => q("select ai_on_matter($1) and (select count(*) from documents d where d.id = any($2) and ai_may_read(d.id) and not d.do_not_quote) = $3 as ok", [j.matter_id, [...used], used.size]).then(([r]) => { if (!r.ok) throw new Stopped("Stopped: AI was turned off, or a paper was taken out, while this was running."); });
      const ask = draftPrompt(matter as Matter, LABEL[kind], d.standard ? OUTLINE[kind] : this.vault.openFormat(j.firm_id, d.format_id, d.format), facts, answers, note, ASIDE[kind]);
      if (Buffer.byteLength(ask.text) > 2 * WHOLE) throw new Plain("There is too much text for one draft. Answer a shorter paper, or reject events that do not matter.");
      await audit(q, who, "ai.draft_sent", { matterId: j.matter_id, detail: { entries: facts.length, papers: answers.map((p) => p.title), count: answers.reduce((n, p) => n + p.pages.length, 0), model: ai.model } });
      return { id: d.id as string, facts, answers, answersId: d.answers_id as string, allowed, ask, left: take.length - may.length };
    });
    this.stop.signal.throwIfAborted();
    const r = await this.write(ai, who, c.ask), lines = parseDraft(r.text, c.facts, c.answers);
    await mark("running", { model: r.model, tokensIn: r.tokensIn, tokensOut: r.tokensOut, attempts: r.attempts });
    if (!lines.some((l) => l.k === "para")) throw new Plain("The AI gave no usable draft. Please try again.");
    if (r.cut) lines.push({ k: "gap", text: "The AI stopped here before the end. Complete the rest.", sources: [] });
    await this.db.as(who, async (q) => { await c.allowed(q); await this.findings.firstDraft(q, who, j.matter_id, c.id, lines.map((l) => ({ ...l, sources: l.sources.map((s) => (s.doc === "D1" ? { ...s, doc: c.answersId } : s)) }))); });
    return c.left ? `${c.left} accepted ${c.left === 1 ? "entry was" : "entries were"} left out, because a paper behind ${c.left === 1 ? "it" : "them"} is, or was before it was deleted, kept from AI or marked “Do not quote”.` : "";
  }

  /** Sends the text of the case's papers to the AI service and saves what it finds, for a person to review. */
  private async chronology(j: Job, who: Who, mark: (s: string, m?: Mark) => Promise<unknown>) {
    const ai = this.ai; if (!ai) throw new Plain("AI is not set up on this server.");
    const { matter, papers, ids, skipped, kept, allowed } = await this.db.as(who, async (q) => {
      const c = await this.bundle(q, who, j.matter_id); await this.log(q, who, j, c.papers, ai.model); return c;
    });
    const list = parts(papers), steps = list.length > 1 ? list.length + 1 : 1, found: Found[] = []; let cut = false;
    for (let i = 0; i < steps; i++) {
      await mark("running", { done: i, total: steps });
      await this.db.as(who, allowed); this.stop.signal.throwIfAborted();
      const r = await this.write(ai, who, steps === 1 ? wholePrompt(matter, papers) : i < list.length ? partPrompt(matter, list[i]!, i + 1, list.length) : joinPrompt(matter, found));
      await mark("running", { model: r.model, tokensIn: r.tokensIn, tokensOut: r.tokensOut, attempts: r.attempts });
      cut ||= r.cut; found.push(...parse(r.text, papers));
    }
    if (!found.length) throw new Plain("The AI gave no usable answer. Nothing was changed. Please try again.");
    const { known } = await this.db.as(who, async (q) => { await allowed(q); return this.findings.replace(q, who, j.matter_id, found.map((f) => ({ ...f, sources: f.sources.map((s) => ({ ...s, doc: ids.get(s.doc)! })) }))); });
    await mark("running", { done: steps, total: steps });
    const s = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
    return [cut && "The answer was cut short, so events may be missing.", skipped && `${s(skipped, "unread page")} left out.`, kept && `${s(kept, "paper")} kept from AI left out.`, known && `${s(known, "item")} matched something you had already reviewed.`].filter(Boolean).join(" ");
  }

  /** Strengths, weaknesses, gaps, arguments, questions and points of law. What people accepted in the chronology goes with the papers, so that their corrections count. */
  private async strategy(j: Job, who: Who, mark: (s: string, m?: Mark) => Promise<unknown>) {
    const ai = this.ai; if (!ai) throw new Plain("AI is not set up on this server.");
    const { matter, papers, ids, skipped, kept, allowed, facts, known } = await this.db.as(who, async (q) => {
      const c = await this.bundle(q, who, j.matter_id); if (!c.matter.side.trim()) throw new Plain("Write which side you act for first, in the case details on the Overview page.");
      // An entry that rests on a paper kept from AI stays here too.
      const given = new Set(c.ids.values()), may = (i: Item) => !i.held && i.sources.every((s) => given.has(s.doc)), items = (await this.findings.load(q, who, j.matter_id, ["event", "party", "dispute", "strategy"])).filter((i) => i.state !== "new" && may(i));
      await this.log(q, who, j, c.papers, ai.model); return { ...c, facts: items.filter((i) => i.kind !== "strategy" && i.state === "accepted") as Found[], known: items.filter((i) => i.kind === "strategy") as Found[] };
    });
    const list = parts(papers), steps = list.length > 1 ? list.length + 1 : 1; let found: Found[] = [], cut = false;
    for (let i = 0; i < steps; i++) {
      await mark("running", { done: i, total: steps });
      await this.db.as(who, allowed); this.stop.signal.throwIfAborted();
      const last = steps > 1 && i === list.length, r = await this.write(ai, who, last ? strategyPrompt(matter, [], facts, known, undefined, found) : strategyPrompt(matter, list[i]!, facts, known, steps > 1 ? [i + 1, list.length] : undefined));
      await mark("running", { model: r.model, tokensIn: r.tokensIn, tokensOut: r.tokensOut, attempts: r.attempts });
      const got = parseStrategy(r.text, papers); cut ||= r.cut; found = last ? got : [...found, ...got];
    }
    if (!found.length) throw new Plain(known.length ? "The AI found nothing to add to what you have already reviewed. Nothing was changed." : "The AI gave no usable answer. Nothing was changed. Please try again.");
    const { known: again } = await this.db.as(who, async (q) => { await allowed(q); return this.findings.replace(q, who, j.matter_id, found.map((f) => ({ ...f, sources: f.sources.map((s) => ({ ...s, doc: ids.get(s.doc)! })) })), ["strategy"]); });
    await mark("running", { done: steps, total: steps });
    const s = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
    return [cut && "The answer was cut short, so points may be missing.", skipped && `${s(skipped, "unread page")} left out.`, kept && `${s(kept, "paper")} kept from AI left out.`, again && `${s(again, "point")} matched something you had already reviewed.`].filter(Boolean).join(" ");
  }
}
