import { Entry, KNOWN } from "./knowledge";
import { Controller, Get, Injectable, NotFoundException, Param, Res } from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import type { Response } from "express";
import { Readable } from "node:stream";
import { ZipFile } from "yazl";
import { CREDIT, creditFile, INVOICE, invoiceFile } from "./billing";
import { Authorities } from "./authorities";
import { audit, Db, Q } from "./db";
import { TALK } from "./contacts";
import { Fees, HOW } from "./fees";
import { DraftRow, Findings } from "./findings";
import { Fresh, id, Me, Roles, Session, Takes } from "./http";
import { LOOK } from "./look";
import { DraftKind, LABEL } from "./outlines";
import type { Kept } from "./research";
import { TONGUE, Tongue, Translations } from "./translate";
import { Vault } from "./vault";
import { court, strategyNote, word } from "./word";

type File = { name: string; data: Buffer; packed?: boolean };
const clean = (s: string, n = 80) => s.replace(/[\\/:*?"<>|\u0000-\u001f\u007f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, " ").replace(/\s+/g, " ").trim().slice(0, n).replace(/[. ]+$/, "") || "Unnamed";
const no = (i: number, of: number) => String(i + 1).padStart(Math.max(2, String(of).length), "0");
const json = (v: unknown) => Buffer.from(JSON.stringify(v, null, 2));
/** A cell that a spreadsheet will not run as a formula. */
const cell = (v: unknown) => { const s = v === null || v === undefined ? "" : v instanceof Date ? v.toISOString() : typeof v === "object" ? JSON.stringify(v) : String(v); return `"${(/^[=+\-@\t\r]/.test(s) ? "'" + s : s).replace(/"/g, '""')}"`; };

/** Gives a firm its own work back: the papers as they were added, and everything written about them. */
@Injectable()
export class Exporter {
  constructor(private db: Db, private vault: Vault, private findings: Findings, private shelf: Authorities, private fees: Fees, private translations: Translations) {}

  /** One case. Rights are checked by the database at each step, so it stops if they are taken away meanwhile. */
  async *matter(me: Session, m: string, wrong: string[]): AsyncGenerator<File> {
    const { c, people, docs, items, parties, hearings, deadlines, orders, reviews, strategy } = await this.db.as(me, async (q) => ({
      c: (await q("select id, title, kind, case_number, court, side, about, status, restricted, ai_allowed, created_at, closed_at from matters where id = $1", [m]))[0],
      people: await q("select u.name, u.email, u.role from matter_members x join users u on u.id = x.user_id where x.matter_id = $1 order by u.name", [m]),
      docs: await q("select d.id, d.title, d.type, d.filename, d.mime, d.size, d.sha256, d.file_key, d.do_not_quote, d.no_ai, d.own_draft, d.created_at, u.name as uploaded_by from documents d join users u on u.id = d.uploaded_by where d.matter_id = $1 order by d.created_at, d.id", [m]),
      items: await this.findings.load(q, me, m), orders: await this.findings.orders(q, me, m), reviews: await this.findings.reviews(q, me, m), strategy: await this.findings.load(q, me, m, ["strategy"]),
      parties: await q("select case when p.client_id is null then 'opponent' else 'client' end as side, coalesce(c.name, p.name) as name, c.phone, c.email, c.address, c.note from parties p left join clients c on c.id = p.client_id where p.matter_id = $1 order by p.client_id is null, p.created_at, p.id", [m]),
      deadlines: await q("select t.what, t.due::text as due, t.basis, t.start_on::text as counted_from, t.span, t.unit, c.name as confirmed_by, t.done_on::text as filed_on from deadlines t left join users c on c.id = t.confirmed_by where t.matter_id = $1 order by t.due, t.id", [m]),
      hearings: await q("select on_date::text as date, to_char(at, 'HH24:MI') as time, purpose, place, result from hearings where matter_id = $1 order by on_date, at, id", [m]),
    }));
    if (!c) throw new NotFoundException("Not found.");
    const names = new Map<string, string>();
    for (const [i, d] of docs.entries()) {
      const dot = /\.[a-z0-9]{1,5}$/i.exec(d.filename)?.[0] ?? "", base = `${no(i, docs.length)} ${clean(d.title)}`, place = { firm: me.firmId, matter: m, doc: d.id as string };
      names.set(d.id, `Papers/${base}${dot}`);
      try { yield { name: `Papers/${base}${dot}`, data: await this.vault.get(place, d.file_key), packed: true }; }
      catch (e: any) { console.error("Export: a stored file could not be opened:", d.id, e?.message); wrong.push(`${d.title} (${d.filename}): the stored file could not be opened. Contact support.`); }
      const pages = await this.db.as(me, (q) => q("select n, how, body from pages where document_id = $1 order by n", [d.id])), how: Record<string, string> = { scan: "not read", font: "not read, old font", ai: "read by AI, not checked", person: "checked by a person" };
      if (pages.length) yield { name: `Text of the papers/${base}.txt`, data: Buffer.from("\ufeff" + pages.map((p) => `--- Page ${p.n}${how[p.how] ? ` (${how[p.how]})` : ""} ---\r\n${this.vault.openPage(place, d.file_key, p.n, p.body)}`).join("\r\n\r\n")) };
    }
    for (const [i, d] of docs.entries()) for (const l of ["en", "ml"] as Tongue[]) { const f = await this.db.as(me, (q) => this.translations.file(q, me, m, d.id, l)); if (f) yield { name: `Translations/${no(i, docs.length)} ${clean(d.title)}, ${TONGUE[l]}.docx`, data: f.word() }; }
    if (hearings.length) yield { name: "Hearings.csv", data: Buffer.from("\ufeff" + [["Date", "Time", "Purpose", "Court hall", "Result"], ...hearings.map((h) => [h.date, h.time, h.purpose, h.place, h.result])].map((r) => r.map(cell).join(",")).join("\r\n")) };
    const kept = items.filter((i) => i.state === "accepted"); if (kept.length) yield { name: "Case note, accepted entries.docx", data: Buffer.from(word(c, kept, true)) };
    const plan = strategy.filter((i) => i.state === "accepted"); if (plan.length) yield { name: "Case strategy, accepted points.docx", data: Buffer.from(strategyNote(c, plan)) };
    const { questions, drafts, tasks, updates, talks, fees } = await this.db.as(me, (q) => this.written(q, me, m));
    if (questions.length) yield { name: "Questions and answers.txt", data: Buffer.from("\ufeff" + questions.map((x) => `Q: ${x.question}\r\n(${x.by}, ${x.at.toISOString().slice(0, 10)})\r\n\r\n${x.answer?.map((l: any) => `- ${l.text}${l.sources.map((s: any) => ` [${s.title}, page ${s.page}]`).join("")}`).join("\r\n") ?? "No answer."}`).join("\r\n\r\n\r\n")) };
    for (const [i, d] of drafts.entries()) for (const v of d.versions) yield { name: `Drafts/${no(i, drafts.length)} ${d.kind}/Version ${v.n}${v.approvedBy ? ", approved" : ", not approved"}.docx`, data: Buffer.from(court(v.lines, v.approvedBy ? `Version ${v.n}, approved by ${v.approvedBy}` : "", false, d.look)) };
    const line = (l: string) => l.replace(/\r?\n/g, "\r\n");
    if (talks.length) yield { name: "Calls and meetings.txt", data: Buffer.from("\ufeff" + talks.map((x) => line(`${x.date}, ${TALK[x.kind as "call"]}${x.client || x.who ? ` with ${[x.client, x.who].filter(Boolean).join(" and ")}` : ""}\n${x.subject}\n(Written by ${x.by}${x.lawyersOnly ? ", for lawyers only" : ""})\n\n${x.text || "No notes."}${x.summary ? `\n\nSummary by AI, ${x.checkedBy ? `checked by ${x.checkedBy}` : "not checked"}:\n${x.summary.map((l: any) => `- ${l.text}`).join("\n")}` : ""}`)).join("\r\n\r\n\r\n")) };
    const rs = (n: number | null | undefined) => (n == null ? "" : (n / 100).toFixed(2)), csv = (rows: unknown[][]) => Buffer.from("\ufeff" + rows.map((r) => r.map(cell).join(",")).join("\r\n"));
    if (fees.work.length) yield { name: "Fees/Time and expenses.csv", data: csv([["Date", "Person", "Kind", "For", "Minutes", "Amount (Rs.)", "Fee note"], ...fees.work.map((w) => [w.date, w.by, w.kind === "time" ? "Time" : "Expense", w.text, w.minutes, rs(w.amount), w.note ? fees.notes?.find((n) => n.id === w.note)?.number ?? "Draft" : ""])]) };
    if (fees.payments?.length) yield { name: "Fees/Payments.csv", data: csv([["Date", "Amount (Rs.)", "How", "Reference", "Fee note"], ...fees.payments.map((p) => [p.date, rs(p.amount), HOW[p.how as "upi"], p.ref, p.number ?? "Held in advance"])]) };
    for (const [i, n] of (fees.notes ?? []).entries()) { const f = await this.db.as(me, (q) => this.fees.file(q, me, m, n.id)).catch((e) => { if (e instanceof NotFoundException) return null; throw e; }); if (f) yield { name: `Fees/${n.number ? "" : `${no(i, fees.notes!.length)} `}${f.name}`, data: await f.make() }; }
    // The same again in a form that another program can read, with what has no place in the files above.
    yield { name: "Case data.json", data: json({ case: c, people, parties, hearings, deadlines, orders, reviews, tasks, updates, contacts: talks, fees, papers: docs.map(({ file_key, ...d }) => ({ ...d, file: names.get(d.id) })), chronology: items, strategy, questions, drafts: drafts.map(({ look, ...d }) => d) }) };
  }
  private async written(q: Q, me: Session, m: string) {
    const k = await this.findings.key(q, me, m), rows = await q("select x.id, x.body, x.answer, x.created_at, u.name from questions x join users u on u.id = x.asked_by where x.matter_id = $1 order by x.created_at, x.id", [m]);
    const src = await this.findings.answerSources(q, me, m, rows.map((r) => r.id));
    const questions = rows.map((r) => ({ question: k.openText(`q/${r.id}`, r.body), by: r.name as string, at: r.created_at as Date, answer: r.answer ? (JSON.parse(k.openText(`a/${r.id}`, r.answer)) as any[]).map((l, i) => ({ ...l, sources: src.get(`${r.id}/${i}`) ?? [] })) : null }));
    const drafts = [];
    for (const d of await q("select d.id, d.kind, d.format_name, d.note, d.look, d.created_at, u.name as by from drafts d join users u on u.id = d.made_by where d.matter_id = $1 order by d.created_at, d.id", [m])) {
      const from = await this.findings.draftSources(q, me, m, d.id);
      drafts.push({ kind: LABEL[d.kind as DraftKind], format: d.format_name as string, instructions: k.openText(`n/${d.id}`, d.note), by: d.by as string, at: d.created_at as Date, look: d.look ? LOOK.parse(JSON.parse(k.openText(`l/${d.id}`, d.look))) : null,
        versions: (await q("select v.id, v.n, v.origin, v.body, v.created_at, v.approved_at, u.name as by, p.name as approved_by from draft_versions v join users u on u.id = v.made_by left join users p on p.id = v.approved_by where v.draft_id = $1 order by v.n", [d.id]))
          .map((v) => ({ n: v.n as number, origin: v.origin, by: v.by, at: v.created_at, approvedBy: v.approved_by as string | null, approvedAt: v.approved_at, lines: (JSON.parse(k.openText(`d/${v.id}`, v.body)) as DraftRow[]).map(({ src: s, ...l }) => ({ ...l, sources: s.flatMap((x) => from.get(x) ?? []) })) })),
        judgmentsVerified: (await this.findings.checks(q, me, m, d.id)).map(({ id: _, on: __, ...c }) => c),
        comments: (await q("select c.id, c.line, c.body, c.created_at as at, c.resolved_at, u.name as by from draft_comments c join users u on u.id = c.made_by where c.draft_id = $1 order by c.created_at, c.id", [d.id])).map(({ id: x, body, ...c }) => ({ ...c, text: k.openText(`c/${x}`, body) })) });
    }
    const tasks = [];
    for (const { id: t, body, ...x } of await q("select t.id, t.title, t.body, t.due::text as due, t.status, t.created_at, a.name as assignee, g.name as given_by from tasks t join users a on a.id = t.assignee join users g on g.id = t.given_by where t.matter_id = $1 order by t.created_at, t.id", [m]))
      tasks.push({ ...x, text: k.openText(`t/${t}`, body), history: (await q("select n.id, n.kind, n.body, n.created_at as at, u.name as by, d.title as document from task_notes n join users u on u.id = n.made_by left join documents d on d.id = n.document_id where n.task_id = $1 order by n.created_at, n.id", [t])).map(({ id: n, body: b, ...y }) => ({ ...y, text: b ? k.openText(`tn/${n}`, b) : "" })) });
    const updates = (await q("select x.id, x.lang, x.origin, x.status, x.how, x.note, x.body, x.sent_to, x.created_at, x.approved_at, x.sent_at, c.name as client, b.name as made_by, a.name as approved_by from client_updates x join users b on b.id = x.made_by left join users a on a.id = x.approved_by left join clients c on c.id = x.client_id where x.matter_id = $1 order by x.created_at, x.id", [m]))
      .map(({ id: u, note, body, sent_to, ...x }) => ({ ...x, note: k.openText(`un/${u}`, note), sentTo: sent_to ? JSON.parse(k.openText(`us/${u}`, sent_to)) : null, ...(body && JSON.parse(k.openText(`u/${u}`, body))) }));
    const talks = (await q("select x.id, x.kind, x.on_date::text as date, x.lawyers_only, x.body, x.summary, x.created_at, x.checked_at, c.name as client, b.name as by, v.name as checked_by from contacts x join users b on b.id = x.made_by left join users v on v.id = x.checked_by left join clients c on c.id = x.client_id where x.matter_id = $1 order by x.on_date, x.created_at, x.id", [m]))
      .map((x) => ({ date: x.date as string, kind: x.kind as string, client: x.client as string | null, by: x.by as string, lawyersOnly: x.lawyers_only as boolean, writtenAt: x.created_at, checkedBy: x.checked_by as string | null, checkedAt: x.checked_at, ...(JSON.parse(k.openText(`ct/${x.id}`, x.body)) as { subject: string; who: string; text: string }), summary: x.summary ? JSON.parse(k.openText(`cs/${x.id}`, x.summary)) : null }));
    return { questions, drafts, tasks, updates, talks, fees: await this.fees.ofCase(q, me, m) };
  }

  /** The whole firm, as far as this partner may see it. */
  async *firm(me: Session, wrong: string[]): AsyncGenerator<File> {
    const { f, print, people, invoices, credits, cases, hidden, formats, clients, knowledge, terms, library, digests, asked, unasked } = await this.db.as(me, async (q) => ({
      f: (await q("select name, keep_years, created_at from firms"))[0], print: await this.fees.from(q, me), people: await q("select name, email, role, active, created_at from users order by name"),
      invoices: await q(`${INVOICE} order by on_date, number`), credits: await q(`${CREDIT} order by c.on_date, c.number`), cases: await q("select id, title from matters order by created_at, id"), hidden: (await q("select hidden_matters() as n"))[0].n as number,
      clients: await q("select name, phone, email, address, note, created_at from clients order by lower(name), id"),
      terms: await this.translations.terms(q, me),
      knowledge: await q("select k.id, k.kind, k.body, k.created_at, k.approved_at, k.checked_at, u.name as by from knowledge k join users u on u.id = k.made_by order by k.created_at, k.id"),
      library: await this.shelf.list(q, me), digests: await q("select d.id, d.body, d.created_at, c.name as checked_by from digests d left join users c on c.id = d.checked_by"), asked: await q("select id, body, answer, created_at, answered_at from research order by created_at, id"), unasked: (await q("select hidden_research() as n"))[0].n as number,
      formats: await q("select id, kind, name, body, approved_at, created_at from formats order by name, id"),
    }));
    if (hidden) wrong.push(`${hidden} restricted ${hidden === 1 ? "case is" : "cases are"} not in this copy, because you are not on ${hidden === 1 ? "it" : "them"}. Someone on the case can download it from its page.`);
    for (const [i, c] of cases.entries()) {
      const dir = `Cases/${no(i, cases.length)} ${clean(c.title, 60)}`, some: string[] = [];
      try { for await (const x of this.matter(me, c.id, some)) yield { ...x, name: `${dir}/${x.name}` }; }
      catch (e) { if (!(e instanceof NotFoundException)) throw e; some.push("deleted, or no longer open to you, while this copy was being made."); }
      wrong.push(...some.map((s) => `${dir}: ${s}`));
    }
    for (const [i, x] of formats.entries()) yield { name: `Formats/${no(i, formats.length)} ${clean(x.name)}.txt`, data: Buffer.from("\ufeff" + this.vault.openFormat(me.firmId, x.id, x.body)) };
    for (const i of invoices) { const { name, file } = await invoiceFile(i); yield { name: `Invoices/${name}`, data: file }; }
    for (const n of credits) { const { name, file } = await creditFile(n); yield { name: `Invoices/${name}`, data: file }; }
    const known = knowledge.map(({ id: x, body, ...k }) => ({ ...k, kind: KNOWN[k.kind as "note"] as string, ...(JSON.parse(this.vault.openKnown(me.firmId, x, body)) as Entry) }));
    for (const [i, x] of known.entries()) yield { name: `Knowledge base/${no(i, known.length)} ${clean(x.title)}.txt`, data: Buffer.from(`\ufeff${x.title}\n${x.kind}. ${(x as any).approved_at ? "Approved by a partner" : "Not approved"}${x.kind === KNOWN.judgment ? (x as any).checked_at ? ". Checked against its source" : ". Not checked against its source" : ""}.\n${x.source && `Source: ${x.source}\n`}\n${x.text}`) };
    for (const [i, x] of library.entries()) {
      const dot = /\.[A-Za-z0-9]{1,5}$/.exec(x.filename)?.[0] ?? "", name = `Library/${no(i, library.length)} ${clean(x.title)}${dot}`;
      try { yield { name, data: await this.vault.get(this.shelf.place(me.firmId, x.id), x.key), packed: true }; } catch { wrong.push(`${name}: the file could not be opened.`); }
    }
    if (unasked) wrong.push(`${unasked} ${unasked === 1 ? "question" : "questions"} of law that other people asked ${unasked === 1 ? "is" : "are"} not in this copy, because only the person who asked sees them.`);
    const research = asked.map(({ id: x, body, answer, ...r }) => ({ ...r, question: this.vault.openResearch(me.firmId, x, body), answer: answer && (JSON.parse(this.vault.openResearch(me.firmId, x, answer, true)) as Kept[]) }));
    yield { name: "Firm.json", data: json({ firm: f, onFeeNotes: print, people, clients, library: library.map(({ key: _, id: x, mine: ___, ...r }) => { const s = digests.find((d) => d.id === x); return { ...r, ...(s && { summary: { madeAt: s.created_at, checkedBy: s.checked_by, lines: JSON.parse(this.vault.openDigest(me.firmId, x, s.body)) } }) }; }), research, knowledge: known.map(({ text: _, ...x }) => x), translationWords: terms.map(({ en, ml, by }) => ({ english: en, malayalam: ml, addedBy: by })), formats: formats.map(({ id: _, body, ...x }) => x) }) };
    const rows: string[] = [["Time (UTC)", "Person", "Action", "Case", "Details", "Address"].map(cell).join(",")];
    for (let before: string | null = null; ;) {
      const part: any[] = await this.db.as(me, (q) => q("select a.id, a.at, u.name, a.action, m.title, a.detail, a.ip from audit_log a left join users u on u.id = a.user_id left join matters m on m.id = a.matter_id where ($1::bigint is null or a.id < $1) order by a.id desc limit 5000", [before]));
      if (!part.length) break;
      rows.push(...part.map((a) => [a.at, a.name ?? a.detail.support, a.action, a.title, a.detail, a.ip].map(cell).join(","))); before = part.at(-1).id;
    }
    yield { name: "Activity log.csv", data: Buffer.from("\ufeff" + rows.join("\r\n")) };
  }

  /** Sends the files as one ZIP while they are being made, holding one of them in memory at a time. */
  async send(res: Response, name: string, files: AsyncGenerator<File>, wrong: string[]) {
    const zip = new ZipFile(), list: string[] = [], gone = new Promise<never>((_, stop) => res.once("close", () => stop(new Error("The download was stopped.")))); gone.catch(() => {});
    const add = (f: File) => Promise.race([gone, new Promise<void>((ok, no) => {
      const s = Readable.from(f.data.length ? [f.data] : [], { objectMode: false }); s.once("end", ok); s.once("error", no); zip.addReadStream(s, f.name, { size: f.data.length, compress: !f.packed, mtime: new Date() }); list.push(f.name);
    })]);
    let first = await files.next(); // a refusal still gets a proper answer
    res.set({ "Content-Type": "application/zip", "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(clean(name) + ".zip").replace(/['()*]/g, (c) => "%" + c.charCodeAt(0).toString(16))}`, "Cache-Control": "no-store" });
    zip.on("error", () => res.destroy()); zip.outputStream.pipe(res);
    try {
      for (; !first.done; first = await files.next()) await add(first.value);
      await add({ name: "Read me first.txt", data: Buffer.from("\ufeff" + [`${name}`, `Made on ${new Date().toISOString().slice(0, 16).replace("T", " ")} UTC. ${list.length} files.`, "", "These files are not encrypted. Keep them somewhere safe, and delete copies you no longer need.", "", ...(wrong.length ? ["NOT COMPLETE:", ...wrong.map((w) => "- " + w), ""] : ["Nothing is missing.", ""]), ...list].join("\r\n")) });
      zip.end();
    } catch (e: any) { await files.return(undefined).catch(() => {}); if (!res.destroyed) { console.error("Export failed:", e?.stack ?? e); res.destroy(); } } // a broken ZIP, never one that looks complete
  }
}

@Controller()
export class ExportController {
  constructor(private db: Db, private exporter: Exporter) {}
  @Throttle({ default: { limit: 5, ttl: 60_000 } }) @Roles("partner", "senior") @Takes() @Get("matters/:id/export")
  async matter(@Me() me: Session, @Param("id") m: string, @Res() res: Response) {
    const title = await this.db.as(me, async (q) => {
      const [c] = await q("select title from matters where id = $1", [id(m)]); if (!c) throw new NotFoundException("Not found.");
      await audit(q, me, "case.exported", { matterId: m }); return c.title as string;
    });
    const wrong: string[] = []; await this.exporter.send(res, title, this.exporter.matter(me, m, wrong), wrong);
  }
  @Throttle({ default: { limit: 3, ttl: 60_000 } }) @Roles("partner") @Fresh() @Get("firm/export")
  async firm(@Me() me: Session, @Res() res: Response) {
    const name = await this.db.as(me, async (q) => { await audit(q, me, "firm.exported"); return (await q("select name from firms"))[0].name as string; });
    const wrong: string[] = []; await this.exporter.send(res, `${name}, all data`, this.exporter.firm(me, wrong), wrong);
  }
}
