import { BadRequestException, Controller, HttpCode, NotFoundException, Param, Post } from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { randomUUID } from "node:crypto";
import { BASIS, Found, LINES, POINTS, Source } from "./analysis";
import { sha256 } from "./crypto";
import { audit, Db } from "./db";
import { Findings } from "./findings";
import { id, Me, Roles, Session } from "./http";
import { Eraser } from "./keep";
import { paperPdf } from "./pdf";
import { DISPUTES, PARTIES, QUESTION, REVIEWS, SAMPLE, SAMPLE_TYPES, STRATEGY_POINTS, SUMMARY, TALK_NOTE, TRANSLATED, WORKED } from "./sample-case";
import { print, Translations } from "./translate";
import { Vault } from "./vault";

/** Adds an invented case with everything already prepared, so that a firm can look around without real papers and without AI. */
@Controller()
export class SampleController {
  constructor(private db: Db, private vault: Vault, private findings: Findings, private eraser: Eraser, private translations: Translations) {}

  @Throttle({ default: { limit: 5, ttl: 60_000 } }) @Roles("partner", "senior") @Post("sample-case")
  async add(@Me() me: Session) {
    if ((await this.db.as(me, (q) => q("select 1 from matters where sample"))).length) throw new BadRequestException("Your firm already has the sample case.");
    const m = randomUUID(), docs = SAMPLE.docs.map((d) => ({ ...d, uuid: randomUUID() })), place = (doc: string) => ({ firm: me.firmId, matter: m, doc });
    const at = new Map(docs.map((d) => [d.id, d.uuid])), src = (s: { d: string; p: number; q: string }[] = []): Source[] => s.map((x) => ({ doc: at.get(x.d)!, page: x.p, quote: x.q })), basis = (b: string) => ({ defendant: "ours", plaintiff: "theirs" } as Record<string, string>)[b] ?? b;
    const stored: { file: Buffer; key: string }[] = [];
    try {
      for (const d of docs) { const file = await paperPdf(d.title, d.pages); stored.push({ file, key: await this.vault.put(place(d.uuid), file) }); }
      await this.db.as(me, async (q) => {
        const s = SAMPLE.matter, [{ today }] = await q("select today_india()::text as today") as [{ today: string }];
        await q("insert into matters (id, firm_id, created_by, title, case_number, court, side, about, kind, sample) values ($1,$2,$3,$4,$5,$6,$7,$8,'Civil suit',true)", [m, me.firmId, me.userId, `Sample case: ${s.title}`, s.number, s.court, s.side, `${s.about}\n\nEvery person, paper and number here is invented.`]);
        await q("update matters set ai_allowed = true where id = $1", [m]); // the papers are invented, so nobody's agreement is needed
        for (const [i, d] of docs.entries()) {
          const { file, key } = stored[i]!, name = `${d.title.replace(/[\\/]/g, "-")}.pdf`;
          await q("insert into documents (id, firm_id, matter_id, title, filename, mime, size, sha256, file_key, do_not_quote, uploaded_by, type, created_at) values ($1,$2,$3,$4,$5,'application/pdf',$6,$7,$8,$9,$10,$12, now() - make_interval(secs => $11))", [d.uuid, me.firmId, m, d.title, name, file.length, sha256(file), key, !!d.priv, me.userId, (docs.length - i) / 1000, SAMPLE_TYPES[d.id]]);
          for (const [n, t] of d.pages.entries()) await q("insert into pages (document_id, firm_id, n, body, how) values ($1,$2,$3,$4,'file')", [d.uuid, me.firmId, n + 1, this.vault.sealPage(place(d.uuid), key, n + 1, t)]);
        }

        // The first few points of the strategy are accepted too.
        const point = ({ k: type, title, text, reply, who, side, src: x }: (typeof STRATEGY_POINTS)[number]): Found => ({ kind: "strategy", body: { type, title, text, ...(["Weakness", "Gap", "Argument"].includes(type) && { reply: reply ?? "" }), ...(type === "Question" && { role: who, basis: side }) }, sources: src(x) });
        await this.findings.add(q, me, m, "ai", STRATEGY_POINTS.slice(0, 5).map(point));
        // Most of the chronology is accepted, as if a team had been through it. A few entries are left for the person to try.
        const event = (e: (typeof SAMPLE.events)[number]): Found => ({ kind: "event", body: { date: e.date, text: e.text, basis: basis(e.basis) as (typeof BASIS)[number] }, sources: src(e.src) }), priv = new Set(docs.filter((d) => d.priv).map((d) => d.id)), open = (e: (typeof SAMPLE.events)[number]) => e.src.some((x) => priv.has(x.d)) || e.date === "2025-06-06";
        await this.findings.add(q, me, m, "ai", [{ kind: "summary", body: { text: SUMMARY.text }, sources: src(SUMMARY.src) }, ...PARTIES.map((p): Found => ({ kind: "party", body: { text: p.name, role: p.role }, sources: src(p.src) })), ...DISPUTES.map(({ src: x, ...d }): Found => ({ kind: "dispute", body: d, sources: src(x) })),
          ...SAMPLE.points.slice(0, -2).map((p): Found => ({ kind: "point", body: { type: p.kind as (typeof POINTS)[number], title: p.title, text: p.text }, sources: src(p.src) })), ...SAMPLE.events.filter((e) => !open(e)).map(event)]);
        await q("update findings set state = 'accepted', reviewed_by = $2, reviewed_at = now() where matter_id = $1", [m, me.userId]);
        await this.findings.add(q, me, m, "ai", [...SAMPLE.points.slice(-2).map((p): Found => ({ kind: "point", body: { type: p.kind as (typeof POINTS)[number], title: p.title, text: p.text }, sources: src(p.src) })), ...SAMPLE.events.filter(open).map(event), ...STRATEGY_POINTS.slice(5).map(point)]);

        const k = await this.findings.key(q, me, m), x = randomUUID(), d = randomUUID(), t = randomUUID(), c = randomUUID(), read = docs.reduce((n, y) => n + y.pages.length, 0);
        await q("insert into questions (id, firm_id, matter_id, body, asked_by) values ($1,$2,$3,$4,$5)", [x, me.firmId, m, k.sealText(`q/${x}`, QUESTION.text), me.userId]);
        await this.findings.answer(q, me, m, x, QUESTION.answer.map((l) => ({ kind: "fact" as const, text: l.text, sources: src(l.src) })), read, read);
        for (const kind of ["summary", "clauses"] as const) await this.findings.review(q, me, m, at.get(REVIEWS.doc)!, kind, REVIEWS[kind].map(({ src: y, ...l }) => ({ ...l, sources: src(y) })), 0);
        await q("update paper_reviews set state = 'checked', checked_by = $2, checked_at = now() where matter_id = $1 and kind = 'summary'", [m, me.userId]);
        await q("insert into drafts (id, firm_id, matter_id, kind, standard, format_name, answers_id, note, made_by) values ($1,$2,$3,'written_statement',true,'Standard outline',$4,$5,$6)", [d, me.firmId, m, at.get("D1"), k.sealText(`n/${d}`, ""), me.userId]);
        const as: Record<string, (typeof LINES)[number]> = { title: "title", head: "head", para: "para", gap: "gap" };
        await this.findings.firstDraft(q, me, m, d, SAMPLE.draft.map((l) => l.t === "law" ? { k: "gap" as const, text: `Check before filing: ${l.text}. ${l.why}`, sources: [] }
          : { k: l.t === "para" && !/^\d+\. /.test(l.text) ? "plain" as const : as[l.t]!, text: l.text.replace(/^\d+\. /, ""), sources: src(l.src) }));

        await q("insert into clients (id, firm_id, created_by, name, note) values ($1,$2,$3,$4,$5)", [c, me.firmId, me.userId, "Suma Devi K.R. (sample)", "Invented. Belongs to the sample case."]);
        await q("insert into parties (firm_id, matter_id, client_id) values ($1,$2,$3)", [me.firmId, m, c]); await q("insert into parties (firm_id, matter_id, name) values ($1,$2,'Biju Mathew')", [me.firmId, m]);
        // The summons names 4 January 2027. Once that has passed, the case has moved on to a date two weeks from now.
        const first = "2027-01-04", next = new Date(Date.parse(today) + 14 * 864e5); if (!next.getUTCDay()) next.setUTCDate(next.getUTCDate() + 1);
        await q("insert into hearings (firm_id, matter_id, on_date, at, purpose, place, result, created_by) values ($1,$2,$3,'11:00','First appearance','',$4,$5)", [me.firmId, m, first, today > first ? "Appearance entered for the defendant. Time granted to file the written statement." : "", me.userId]);
        if (today > first) await q("insert into hearings (firm_id, matter_id, on_date, at, purpose, place, created_by) values ($1,$2,$3,'11:00','Written statement','',$4)", [me.firmId, m, next.toISOString().slice(0, 10), me.userId]);
        await q("insert into tasks (id, firm_id, matter_id, title, body, assignee, given_by, due) values ($1,$2,$3,'Get the hospital admission register',$4,$5,$5,$6::date + 7)", [t, me.firmId, m, k.sealText(`t/${t}`, "Ask Marygiri Hospital for a certified copy covering 30.05.2025 to 06.06.2025. It answers the June receipt."), me.userId, today]);
        const tr = randomUUID(), td = docs.find((y) => y.id === TRANSLATED.doc)!, tk = stored[docs.indexOf(td)]!.key;
        await q("insert into translations (id, firm_id, matter_id, document_id, lang, asked_by) values ($1,$2,$3,$4,'en',$5)", [tr, me.firmId, m, td.uuid, me.userId]);
        await this.translations.save(q, me, m, td.uuid, tk, tr, 1, { text: TRANSLATED.text, of: print(td.pages[0]!) }, new Date());
        const talk = randomUUID(), fee = randomUUID();
        await q("insert into contacts (id, firm_id, matter_id, client_id, kind, on_date, body, made_by) values ($1,$2,$3,$4,'meeting',$5,$6,$7)", [talk, me.firmId, m, c, TALK_NOTE.date, k.sealText(`ct/${talk}`, JSON.stringify({ subject: TALK_NOTE.subject, who: "", text: TALK_NOTE.text })), me.userId]);
        await q("update contacts set summary = $2 where id = $1", [talk, k.sealText(`cs/${talk}`, JSON.stringify(TALK_NOTE.lines.map(([l, text, quote]) => ({ k: l, text, quote }))))]);
        const lines = [{ text: "Consultation, and reading the plaint and its papers", amount: 7_500_00 }, { text: "Copies of the plaint and documents", amount: 84_000 }];
        await q("insert into fee_notes (id, firm_id, matter_id, client_id, total, body, made_by) values ($1,$2,$3,$4,$5,$6,$7)", [fee, me.firmId, m, c, lines.reduce((n, l) => n + l.amount, 0), k.sealText(`fn/${fee}`, JSON.stringify({ lines, note: "" })), me.userId]);
        for (const w of WORKED) { const e = randomUUID(), time = "minutes" in w; await q("insert into work (id, firm_id, matter_id, kind, on_date, minutes, amount, body, user_id) values ($1,$2,$3,$4,$5,$6,$7,$8,$9)", [e, me.firmId, m, time ? "time" : "expense", w.date, time ? w.minutes : null, time ? null : w.amount, k.sealText(`w/${e}`, w.text), me.userId]); await q("update work set fee_note_id = $2 where id = $1", [e, fee]); }
        await audit(q, me, "case.sample_added", { matterId: m });
      });
    } catch (e: any) {
      await Promise.allSettled(docs.slice(0, stored.length).map((d) => this.vault.remove(place(d.uuid))));
      if (e.code === "23505") throw new BadRequestException("Your firm already has the sample case. Ask a partner to add you to it."); throw e;
    }
    return { id: m };
  }

  /** Nothing in it is real, so it goes at once. */
  @Roles("partner", "senior") @Post("matters/:id/remove-sample") @HttpCode(200)
  async remove(@Me() me: Session, @Param("id") m: string) {
    await this.db.as(me, async (q) => {
      const [c] = await q("select sample from matters where id = $1", [id(m)]); if (!c) throw new NotFoundException("Not found.");
      if (!c.sample) throw new BadRequestException("This is not the sample case."); await q("select remove_sample($1)", [m]);
    });
    await this.db.anyone((q) => q("select erase_matter($1)", [m])); void this.eraser.run(); // takes the files out of storage
    return {};
  }
}
