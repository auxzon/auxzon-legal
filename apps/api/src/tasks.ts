import { BadRequestException, Body, Controller, Delete, Get, HttpCode, NotFoundException, Param, Patch, Post } from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { audit, Db, Q } from "./db";
import { Findings } from "./findings";
import { id, Me, parse, Roles, Session } from "./http";
import { Mail } from "./mail";
import { DraftKind, LABEL } from "./outlines";

const text = (n: number) => z.string().trim().max(n), TASK = z.object({ title: text(200).min(1), body: text(4000), assignee: z.string().uuid(), due: z.union([z.literal(""), z.iso.date().refine((d) => d > "2000" && d < "2100", "Check the year.")]) });
const one = z.string().uuid().nullish();
// `review` is true for whoever may approve or return it: see step_task in the database.
const ROW = `select t.id, t.matter_id, t.title, t.due::text as due, t.status, t.updated_at, t.assignee = ctx_user() as mine, t.given_by = ctx_user() as given, a.name as "for", g.name as by, m.title as matter, t.due < today_india() and t.status in ('open', 'returned') as late,
  (t.given_by = ctx_user() or (ctx_role() in ('partner', 'senior') and t.assignee <> ctx_user())) as review, not (a.active and exists (select 1 from matter_members x where x.matter_id = t.matter_id and x.user_id = t.assignee)) as away
  from tasks t join matters m on m.id = t.matter_id join users a on a.id = t.assignee join users g on g.id = t.given_by`;

@Controller()
export class TasksController {
  constructor(private db: Db, private findings: Findings, private mail: Mail) {}
  private async one(q: Q, m: string, t: string) { const [r] = await q(`${ROW} where t.id = $1 and t.matter_id = $2`, [id(t), id(m)]); if (!r) throw new NotFoundException("Not found."); return r; }
  private async open(q: Q, m: string) {
    const [c] = await q("select status from matters where id = $1", [id(m)]); if (!c) throw new NotFoundException("Not found.");
    if (c.status !== "open") throw new BadRequestException("This case is closed. Reopen it first.");
  }
  private async onCase(q: Q, m: string, u: string) { if (!(await q("select 1 from matter_members mm join users u on u.id = mm.user_id and u.active where mm.matter_id = $1 and mm.user_id = $2", [m, u])).length) throw new BadRequestException("Choose someone who is on this case."); }
  private who(q: Q, u: string, me: Session) { return q("select email from users where id = $1 and id <> $2 and active and task_mail", [u, me.userId]); }
  /** Emails are easily read by others, so neither the case nor the task is named. */
  private tell(to: any[], me: Session, what: string, m: string, t: string) { for (const { email } of to) this.mail.later(email, what, `${me.name}: ${what.toLowerCase()}.\n\n${this.mail.page(`/cases/${m}/tasks/${t}`)}\n\nYou can turn these emails off under Your account.`); }

  /** What the person has to do, to review, and has given to others, in open cases. */
  @Get("tasks")
  all(@Me() me: Session) {
    return this.db.as(me, (q) => q(`${ROW} where m.status = 'open' and (t.assignee = ctx_user() or t.given_by = ctx_user() or t.status = 'submitted') and (t.status <> 'approved' or t.updated_at > now() - interval '30 days')
      order by t.status = 'approved', t.due nulls last, t.created_at, t.id limit 500`));
  }
  @Get("matters/:id/tasks")
  of(@Me() me: Session, @Param("id") m: string) {
    return this.db.as(me, async (q) => { if (!(await q("select 1 from matters where id = $1", [id(m)])).length) throw new NotFoundException("Not found."); return q(`${ROW} where t.matter_id = $1 order by t.status = 'approved', t.due nulls last, t.created_at, t.id`, [m]); });
  }
  @Get("matters/:id/tasks/:task")
  get(@Me() me: Session, @Param("id") m: string, @Param("task") t: string) {
    return this.db.as(me, async (q) => {
      const x = await this.one(q, m, t), k = await this.findings.key(q, me, m), [{ body, assignee, created_at }] = await q("select body, assignee, created_at from tasks where id = $1", [t]) as [any];
      return { ...x, body: k.openText(`t/${t}`, body), assignee, created_at,
        notes: (await q("select n.id, n.kind, n.body, n.created_at as at, u.name as by, d.id as document, d.title, r.id as draft, r.kind as draft_kind from task_notes n join users u on u.id = n.made_by left join documents d on d.id = n.document_id left join drafts r on r.id = n.draft_id where n.task_id = $1 order by n.created_at, n.id", [t]))
          .map(({ body, title, draft_kind, ...n }) => ({ ...n, text: body ? k.openText(`tn/${n.id}`, body) : "", work: title ?? (draft_kind ? `Draft: ${LABEL[draft_kind as DraftKind]}` : null) })),
        work: x.mine ? { documents: await q("select id, title from documents where matter_id = $1 order by created_at desc", [m]), drafts: (await q("select id, kind, format_name from drafts where matter_id = $1 order by created_at desc", [m])).map((d) => ({ id: d.id, title: `${LABEL[d.kind as DraftKind]}, ${d.format_name}` })) } : null };
    });
  }

  @Throttle({ default: { limit: 60, ttl: 60_000 } }) @Roles("partner", "senior", "junior") @Post("matters/:id/tasks")
  async add(@Me() me: Session, @Param("id") m: string, @Body() body: unknown) {
    const b = parse(TASK.partial().required({ title: true, assignee: true }), body), t = randomUUID();
    const to = await this.db.as(me, async (q) => {
      await this.open(q, m); await this.onCase(q, m, b.assignee);
      await q("insert into tasks (id, firm_id, matter_id, title, body, assignee, given_by, due) values ($1,$2,$3,$4,$5,$6,$7,$8)", [t, me.firmId, m, b.title, (await this.findings.key(q, me, m)).sealText(`t/${t}`, b.body ?? ""), b.assignee, me.userId, b.due || null]);
      await audit(q, me, "task.added", { matterId: m, entityId: t, detail: { title: b.title } });
      return this.who(q, b.assignee, me);
    });
    this.tell(to, me, "You have a new task", m, t);
    return { id: t };
  }
  @Roles("partner", "senior", "junior") @Patch("matters/:id/tasks/:task")
  async change(@Me() me: Session, @Param("id") m: string, @Param("task") t: string, @Body() body: unknown) {
    const b = parse(TASK.partial(), body);
    const to = await this.db.as(me, async (q) => {
      const old = await this.one(q, m, t); if (old.status === "approved") throw new BadRequestException("This task is approved. Return it first to change it.");
      const [{ assignee }] = await q("select assignee from tasks where id = $1", [t]) as [any]; await this.onCase(q, m, b.assignee ?? assignee);
      const done = await q("update tasks set title = coalesce($2, title), body = coalesce($3, body), assignee = coalesce($4, assignee), due = case when $5::text is null then due else nullif($5, '')::date end where id = $1 returning id",
        [t, b.title, b.body === undefined ? null : (await this.findings.key(q, me, m)).sealText(`t/${t}`, b.body), b.assignee, b.due ?? null]);
      if (!done.length) throw new BadRequestException("Only the person who gave this task, a partner or a senior advocate can change it.");
      await audit(q, me, "task.changed", { matterId: m, entityId: t, detail: { title: b.title ?? old.title, fields: Object.keys(b) } });
      return b.assignee && b.assignee !== assignee ? this.who(q, b.assignee, me) : [];
    });
    this.tell(to, me, "You have a new task", m, t);
    return {};
  }
  /** Hand in, return, approve or comment. Who may do which is decided in the database. */
  @Throttle({ default: { limit: 60, ttl: 60_000 } }) @Post("matters/:id/tasks/:task/step") @HttpCode(200)
  async step(@Me() me: Session, @Param("id") m: string, @Param("task") t: string, @Body() body: unknown) {
    const b = parse(z.object({ step: z.enum(["submitted", "returned", "approved", "comment"]), text: text(4000).default(""), documentId: one, draftId: one }), body), n = randomUUID();
    if (!b.text && (b.step === "returned" || b.step === "comment")) throw new BadRequestException(b.step === "returned" ? "Write what has to be changed." : "Write a comment.");
    const { to, mine } = await this.db.as(me, async (q) => {
      const x = await this.one(q, m, t); if (b.step !== "comment") await this.open(q, m);
      const [{ at }] = await q("select step_task($1,$2,$3,$4,$5,$6) as at", [t, b.step, n, b.text ? (await this.findings.key(q, me, m)).sealText(`tn/${n}`, b.text) : null, b.documentId ?? null, b.draftId ?? null]) as [{ at: string | null }];
      if (!at) throw new BadRequestException("This cannot be done now. Someone may have moved the task on. Reload the page.");
      await audit(q, me, b.step === "comment" ? "task.commented" : `task.${b.step}`, { matterId: m, entityId: t, detail: { title: x.title } });
      const [{ assignee, given_by }] = await q("select assignee, given_by from tasks where id = $1", [t]) as [any];
      return { to: await this.who(q, x.mine ? given_by : assignee, me), mine: x.mine };
    });
    this.tell(to, me, { submitted: "Work was handed in for your review", returned: "A task was returned to you", approved: "Your work was approved", comment: mine ? "There is a comment on a task you gave" : "There is a comment on your task" }[b.step], m, t);
    return {};
  }
  @Roles("partner", "senior", "junior") @Delete("matters/:id/tasks/:task")
  remove(@Me() me: Session, @Param("id") m: string, @Param("task") t: string) {
    return this.db.as(me, async (q) => {
      const x = await this.one(q, m, t);
      if (!(await q("delete from tasks where id = $1 returning id", [t])).length) throw new BadRequestException("Only the person who gave this task, a partner or a senior advocate can delete it.");
      await audit(q, me, "task.deleted", { matterId: m, entityId: t, detail: { title: x.title } });
      return {};
    });
  }
}
