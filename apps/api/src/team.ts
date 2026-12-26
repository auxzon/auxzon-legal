import { BadRequestException, Body, ConflictException, Controller, Delete, Get, HttpCode, NotFoundException, Param, Patch, Post, Query } from "@nestjs/common";
import { z } from "zod";
import { sha256, token } from "./crypto";
import { audit, Db, Q, ROLES } from "./db";
import { Throttle } from "@nestjs/throttler";
import { email, Fresh, id, Me, needFresh, parse, Roles, Session } from "./http";
import { Mail } from "./mail";

@Controller("team")
export class TeamController {
  constructor(private db: Db, private mail: Mail) {}

  @Get()
  list(@Me() me: Session) {
    return this.db.as(me, async (q) => ({
      people: await q("select id, name, email, role, active, totp_confirmed_at is not null as two_step, phone, enrolment, may_download or role = 'partner' as download from users order by active desc, name"),
      invites: await q("select id, email, role, expires_at, may_download as download from email_tokens where used_at is null and expires_at > now() order by created_at desc"), // partners only, by database policy
    }));
  }

  @Throttle({ default: { limit: 20, ttl: 60_000 } }) @Roles("partner") @Post("invites")
  async invite(@Me() me: Session, @Body() body: unknown) {
    const b = parse(z.object({ email, role: z.enum(ROLES), download: z.boolean().optional() }), body), t = token(); if (b.role === "partner") needFresh(me);
    const firm = await this.db.as(me, async (q) => {
      if ((await q("select 1 from users where email = $1", [b.email])).length) throw new ConflictException("This person is already in your team.");
      const [n] = await q("select seats, (select count(*)::int from users where active) as people, (select count(*)::int from email_tokens where used_at is null and expires_at > now() and email <> $1) as invited from firms", [b.email]);
      if (n.people + n.invited >= n.seats) throw new BadRequestException(`Your plan is for ${n.seats === 1 ? "1 person" : `${n.seats} people`}, counting open invitations. End someone's access, cancel an invitation, or contact Auxzon for more.`);
      // Taken back and sent again without end, invitations would let anyone send mail from our address.
      await q("select pg_advisory_xact_lock(hashtextextended('team:' || $1, 0))", [me.firmId]); const most = Math.max(20, n.seats);
      if ((await q("select count(*)::int as n from audit_log where action = 'team.invited' and at > now() - interval '1 day'"))[0].n >= most) throw new BadRequestException(`Your firm can send ${most} invitations in a day. Try again tomorrow.`);
      await q("delete from email_tokens where email = $1 and used_at is null", [b.email]); // a new invitation replaces the old one
      await audit(q, me, "team.invited", { detail: b });
      return (await q("select name from firms"))[0].name;
    });
    await this.db.identity((q) => q("insert into email_tokens (purpose, email, token_hash, firm_id, role, invited_by, may_download, expires_at) values ('invite',$1,$2,$3,$4,$5,$6, now() + interval '7 days')", [b.email, sha256(t), me.firmId, b.role, me.userId, b.download ?? true]));
    await this.mail.send(b.email, `Join ${firm} on Auxzon Legal`.replace(/[\r\n]/g, " "), `${me.name} has invited you to join ${firm}. Open this link within 7 days:\n\n${this.mail.link("/invite", t)}`);
    return {};
  }
  @Roles("partner") @Delete("invites/:id")
  cancel(@Me() me: Session, @Param("id") i: string) {
    return this.db.as(me, async (q) => {
      const [r] = await q("delete from email_tokens where id = $1 and used_at is null returning email", [id(i)]);
      if (!r) throw new NotFoundException("Not found.");
      await audit(q, me, "team.invite_cancelled", { detail: { email: r.email } });
      return {};
    });
  }

  @Roles("partner") @Patch(":id")
  update(@Me() me: Session, @Param("id") u: string, @Body() body: unknown) {
    const b = parse(z.object({ role: z.enum(ROLES).optional(), active: z.boolean().optional(), download: z.boolean().optional() }), body);
    return this.db.as(me, async (q) => {
      await q("select pg_advisory_xact_lock(hashtextextended('team:' || $1, 0))", [me.firmId]); // two partners cannot remove each other at once
      const [p] = await q("select name, role, active from users where id = $1", [id(u)]);
      if (!p) throw new NotFoundException("Not found.");
      if (b.download !== undefined) {
        if (p.role === "partner") throw new BadRequestException("A partner can always download.");
        await q("update users set may_download = $2 where id = $1", [u, b.download]); await audit(q, me, b.download ? "team.downloads_on" : "team.downloads_off", { entityId: u, detail: { name: p.name } });
        if (b.role === undefined && b.active === undefined) return {};
      }
      const next = { role: b.role ?? p.role, active: b.active ?? p.active };
      if (next.role === "partner" && next.active && (p.role !== "partner" || !p.active)) needFresh(me); // a new partner can open and download everything
      if (p.role === "partner" && p.active && (next.role !== "partner" || !next.active) && Number((await q("select count(*) from users where role = 'partner' and active"))[0].count) < 2)
        throw new BadRequestException("A firm needs at least one active partner.");
      if (p.active && !next.active) {
        const [{ n }] = await q("select restricted_only_with($1) as n", [u]) as [{ n: number }];
        if (n) throw new BadRequestException(`${p.name} is the only person on ${n} restricted case${n > 1 ? "s" : ""}. They must add someone else first.`);
      }
      await q("update users set role = $2, active = $3 where id = $1", [u, next.role, next.active]).catch((e) => { throw e.code === "AX001" ? new BadRequestException("Your plan has no free place for another person. End someone else's access first, or contact Auxzon.") : e; });
      await audit(q, me, "team.changed", { entityId: u, detail: { from: { role: p.role, active: p.active }, to: next } });
      return {};
    });
  }

  /** For a computer or phone that was lost. The person can sign in again with their password and code. */
  @Roles("partner") @Post(":id/sign-out") @HttpCode(200)
  async signOut(@Me() me: Session, @Param("id") u: string) {
    if (u === me.userId) throw new BadRequestException("Use Sign out everywhere on Your account.");
    await this.db.as(me, async (q) => { const [p] = await q("select name from users where id = $1", [id(u)]); if (!p) throw new NotFoundException("Not found."); await audit(q, me, "team.signed_out", { entityId: u, detail: { name: p.name } }); });
    await this.db.identity(async (q) => { const [p] = await q("select 1 from users where id = $1 and firm_id = $2", [u, me.firmId]); if (p) { await q("delete from sessions where user_id = $1", [u]); await q("delete from known_devices where user_id = $1", [u]); } });
    return {};
  }
  /** For someone who lost both their phone and their recovery codes. Signs them out and makes them set it up again. */
  @Roles("partner") @Fresh() @Post(":id/reset-two-step") @HttpCode(200)
  async resetTwoStep(@Me() me: Session, @Param("id") u: string) {
    if (u === me.userId) throw new BadRequestException("Ask another partner to do this for you.");
    const p = await this.db.as(me, async (q) => {
      const [p] = await q("select email from users where id = $1", [id(u)]);
      if (!p) throw new NotFoundException("Not found.");
      await audit(q, me, "two_step.reset", { entityId: u });
      return p;
    });
    await this.db.identity(async (q: Q) => {
      await q("update users set totp_secret = null, totp_confirmed_at = null where id = $1 and firm_id = $2", [u, me.firmId]);
      await q("delete from recovery_codes where user_id = $1", [u]); await q("update email_tokens set used_at = now() where user_id = $1 and used_at is null", [u]);
      await q("delete from sessions where user_id = $1", [u]); await q("delete from known_devices where user_id = $1", [u]); await q("update users set code_failed = 0, code_locked_until = null where id = $1", [u]);
    });
    this.mail.later(p.email, "Your two-step sign-in was reset", `${me.name} reset your two-step sign-in. You will set it up again when you next sign in. If you did not expect this, contact your firm.`);
    return {};
  }
}

@Controller("activity")
export class ActivityController {
  constructor(private db: Db) {}
  @Roles("partner") @Get()
  list(@Me() me: Session, @Query("before") before?: string) {
    return this.db.as(me, (q) => q(`select a.id, a.at, a.action, a.detail, a.ip, u.name as person, m.title as matter
      from audit_log a left join users u on u.id = a.user_id left join matters m on m.id = a.matter_id
      where ($1::bigint is null or a.id < $1) order by a.id desc limit 100`, [before && /^\d{1,18}$/.test(before) ? before : null]));
  }
  @Roles("partner") @Get("check")
  async check(@Me() me: Session) { return { brokenAt: (await this.db.as(me, (q) => q("select audit_broken_at() as at")))[0].at }; }
}
