import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, HttpCode, NotFoundException, Param, Patch, Post } from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { audit, Db, Q } from "./db";
import { id, Me, parse, Roles, Session } from "./http";
import { flat } from "./quotes";
import { Hit, search } from "./search";
import { Vault } from "./vault";

export const KNOWN = { clause: "Standard paragraph", checklist: "Checklist", note: "Research note", judgment: "Judgment", draft: "Sample draft" } as const;
export interface Entry { title: string; source: string; text: string }
const MOST = 2000, REV = z.number().int().positive();
const FIELDS = { title: z.string().trim().min(1, "Give it a title.").max(160), source: z.string().trim().max(500).default(""), text: z.string().trim().min(1, "Write or paste the text.").max(60_000, "This is too long. Split it into parts."), clear: z.literal(true, "Confirm that no client's details are in it.") };
const sourced = (kind: string, source: string) => { if (kind === "judgment" && source.length < 5) throw new BadRequestException("Say where this judgment is reported, so that others can check it."); };

/** Names and numbers from cases this person can open that stand in a text. It finds only what is spelled the same way. */
export async function namesIn(q: Q, text: string) {
  const clean = (s: string) => flat(s).out.replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").trim(), t = ` ${clean(text)} `;
  return (await q("select name as v from clients union select name from parties where name <> '' union select case_number from matters where case_number <> ''")).map((r) => r.v as string).filter((v) => clean(v).length > 3 && t.includes(` ${clean(v)} `)).sort().slice(0, 20);
}

/** The firm's own reference material. It belongs to no case, and none of it is given to AI. */
@Controller("knowledge")
export class KnowledgeController {
  constructor(private db: Db, private vault: Vault) {}
  private open(me: Session, x: any) { return JSON.parse(this.vault.openKnown(me.firmId, x.id, x.body)) as Entry; }
  private all(q: Q) { return q("select k.*, u.name as by, a.name as approver, c.name as checker from knowledge k join users u on u.id = k.made_by left join users a on a.id = k.approved_by left join users c on c.id = k.checked_by"); }
  private async one(q: Q, x: string, rev?: number) {
    const [k] = await q("select * from knowledge where id = $1", [id(x)]); if (!k) throw new NotFoundException("Not found.");
    if (rev && k.rev !== rev) throw new ConflictException("Someone changed this after you opened it. Reload and read it again."); return k;
  }
  private show = (me: Session, x: any) => ({ id: x.id, kind: x.kind, by: x.by, mine: x.made_by === me.userId, at: x.created_at, approver: x.approver, approvedAt: x.approved_at, checker: x.checker, checkedAt: x.checked_at });

  @Get()
  list(@Me() me: Session) {
    return this.db.as(me, async (q) => ({ kinds: KNOWN, entries: (await this.all(q)).map((x) => { const { title, source } = this.open(me, x); return { ...this.show(me, x), title, source }; })
      .sort((a, b) => Number(!!a.approver) - Number(!!b.approver) || a.title.localeCompare(b.title)) }));
  }
  @Throttle({ default: { limit: 30, ttl: 60_000 } }) @Post("search") @HttpCode(200)
  async find(@Me() me: Session, @Body() body: unknown) {
    const { words } = parse(z.object({ words: z.string().trim().min(2, "Type at least two letters.").max(200) }), body), rows = await this.db.as(me, (q) => this.all(q));
    const hits: Hit[] = [], phrase = flat(words).out.trim(), exact = (h: Hit) => Number(flat(h.hit).out.trim() === phrase);
    // A few at a time, so that a long search in one firm does not hold up everyone else.
    for (let i = 0; i < rows.length; i += 20) {
      hits.push(...search(rows.slice(i, i + 20).map((x) => { const e = this.open(me, x); return { doc: x.id, n: 1, text: `${e.title}\n${e.source}\n${e.text}` }; }), words, 20).hits);
      await new Promise((go) => setImmediate(go));
    }
    return { total: hits.length, hits: hits.sort((a, b) => exact(b) - exact(a)).slice(0, 100) };
  }
  @Throttle({ default: { limit: 30, ttl: 60_000 } }) @Roles("partner", "senior", "junior") @Post()
  async add(@Me() me: Session, @Body() body: unknown) {
    const { kind, clear: _, ...e } = parse(z.object({ kind: z.enum(Object.keys(KNOWN) as [keyof typeof KNOWN]), ...FIELDS }), body), x = randomUUID(); sourced(kind, e.source);
    await this.db.as(me, async (q) => {
      const [{ n }] = await q("select count(*)::int as n from knowledge") as [any]; if (n >= MOST) throw new BadRequestException(`The knowledge base holds up to ${MOST} entries. Delete some that are no longer used.`);
      await q("insert into knowledge (id, firm_id, kind, body, made_by) values ($1,$2,$3,$4,$5)", [x, me.firmId, kind, this.vault.sealKnown(me.firmId, x, JSON.stringify(e)), me.userId]);
      // The log cannot be corrected, so it holds no title until a partner has read the entry.
      await audit(q, me, "knowledge.added", { entityId: x, detail: { name: KNOWN[kind] } });
    });
    return { id: x };
  }
  @Get(":k")
  get(@Me() me: Session, @Param("k") x: string) {
    return this.db.as(me, async (q) => {
      await this.one(q, x); const k = (await this.all(q)).find((r) => r.id === x)!, e = this.open(me, k);
      return { ...this.show(me, k), ...e, rev: k.rev, found: k.approved_by ? [] : await namesIn(q, `${e.title} ${e.source} ${e.text}`) };
    });
  }
  @Throttle({ default: { limit: 60, ttl: 60_000 } }) @Roles("partner", "senior", "junior") @Patch(":k")
  change(@Me() me: Session, @Param("k") x: string, @Body() body: unknown) {
    const { rev, clear: _, ...e } = parse(z.object({ rev: REV, ...FIELDS }), body);
    return this.db.as(me, async (q) => {
      const k = await this.one(q, x, rev); sourced(k.kind, e.source);
      if (k.made_by !== me.userId && me.role !== "partner") throw new ForbiddenException("Only a partner or the person who added this can change it.");
      if (!(await q("update knowledge set body = $2 where id = $1 and rev = $3 returning id", [x, this.vault.sealKnown(me.firmId, x, JSON.stringify(e)), rev])).length) throw new ConflictException("Someone changed this after you opened it. Reload and read it again.");
      await audit(q, me, "knowledge.changed", { entityId: x, detail: { name: KNOWN[k.kind as "note"] } }); return {};
    });
  }
  private pass(me: Session, x: string, body: unknown, what: "approve" | "check") {
    const { rev } = parse(z.object({ rev: REV }), body);
    return this.db.as(me, async (q) => {
      const k = await this.one(q, x, rev); if (what === "check" && k.kind !== "judgment") throw new BadRequestException("Only a judgment is checked against its source.");
      const [r] = await q("select pass_knowledge($1, $2, $3) as said", [x, rev, what]); if (r!.said !== "ok") throw new ConflictException("Someone changed this after you opened it. Reload and read it again.");
      await audit(q, me, what === "approve" ? "knowledge.approved" : "knowledge.checked", { entityId: x, detail: { name: what === "approve" || k.approved_by ? this.open(me, k).title : KNOWN[k.kind as "note"] } }); return {};
    });
  }
  @Roles("partner") @Post(":k/approve") @HttpCode(200)
  approve(@Me() me: Session, @Param("k") x: string, @Body() body: unknown) { return this.pass(me, x, body, "approve"); }
  /** An advocate says that they have compared a judgment with its source. The app itself cannot check one. */
  @Roles("partner", "senior", "junior") @Post(":k/check") @HttpCode(200)
  check(@Me() me: Session, @Param("k") x: string, @Body() body: unknown) { return this.pass(me, x, body, "check"); }

  @Roles("partner", "senior", "junior") @Delete(":k")
  remove(@Me() me: Session, @Param("k") x: string) {
    return this.db.as(me, async (q) => {
      const k = await this.one(q, x); if (!(await q("delete from knowledge where id = $1 returning id", [x])).length) throw new ForbiddenException("Only a partner can delete an approved entry, or one that someone else added.");
      await audit(q, me, "knowledge.deleted", { entityId: x, detail: { name: k.approved_by ? this.open(me, k).title : KNOWN[k.kind as "note"] } }); return {};
    });
  }
}
