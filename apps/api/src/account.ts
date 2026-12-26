import { BadRequestException, Body, Controller, Delete, Get, HttpCode, NotFoundException, Param, Patch, Post } from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { z } from "zod";
import { Auth, person } from "./auth";
import { audit, Db } from "./db";
import { browser, email, Fresh, id, Me, parse, Public, Session } from "./http";

/** What each person does with their own account. Nobody else's can be named here. */
@Controller("account")
export class AccountController {
  constructor(private db: Db, private auth: Auth) {}

  @Get("devices")
  async devices(@Me() me: Session) {
    const rows = await this.db.identity((q) => q(`select id, user_agent, ip, created_at, last_seen_at, token_hash = $2 as here from sessions
      where user_id = $1 and mfa_at is not null and expires_at > now() and last_seen_at > now() - interval '2 hours' order by token_hash = $2 desc, last_seen_at desc`, [me.userId, me.tokenHash]));
    return { devices: rows.map((s) => ({ id: s.id, ...browser(s.user_agent ?? ""), ip: s.ip, since: s.created_at, seen: s.last_seen_at, here: s.here })) };
  }
  @Delete("devices/:d")
  end(@Me() me: Session, @Param("d") d: string) {
    return this.db.identity(async (q) => {
      const [s] = await q("delete from sessions where id = $1 and user_id = $2 and token_hash <> $3 and mfa_at is not null returning user_agent", [id(d), me.userId, me.tokenHash]);
      if (!s) throw new NotFoundException("That device is already signed out.");
      await audit(q, { firmId: me.home, userId: me.userId, ip: me.ip }, "session.ended", { detail: { name: browser(s.user_agent ?? "").name } }); return {};
    });
  }
  @Patch("profile")
  profile(@Me() me: Session, @Body() body: unknown) {
    const b = parse(z.object({ name: person, phone: z.string().trim().max(30).regex(/^[+\d][\d ()-]*$|^$/, "write the number with digits only"), enrolment: z.string().trim().max(60).regex(/^[\p{L}\d /.()-]*$/u, "use letters, digits and / only") }), body);
    return this.db.as(me, async (q) => {
      // Approvals and checks show a name, so nobody can take a colleague's.
      const same = (s: string) => s.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{M}\p{N}]/gu, "");
      if (same(b.name) !== same(me.name) && (await q("select name from users where id <> $1", [me.userId])).some((u) => same(u.name) === same(b.name))) throw new BadRequestException("Someone else in your firm has this name. Add an initial, so that the two can be told apart.");
      await q("select set_profile($1,$2,$3)", [b.name, b.phone, b.enrolment]);
      await audit(q, me, "profile.changed", { entityId: me.userId, detail: b.name === me.name ? {} : { was: me.name, name: b.name } }); return {};
    });
  }
  /** The new address counts once its link is opened. */
  @Throttle({ default: { limit: 5, ttl: 60_000 } }) @Fresh() @Post("email") @HttpCode(202)
  async email(@Me() me: Session, @Body() body: unknown) {
    const b = parse(z.object({ email }), body); if (b.email === me.email) throw new BadRequestException("This is already your email address.");
    await this.auth.askEmail(me, b.email); return {};
  }
}

@Controller("auth/email")
export class NewEmailController {
  constructor(private auth: Auth) {}
  @Public() @Throttle({ default: { limit: 10, ttl: 60_000 } }) @Post() @HttpCode(200)
  async use(@Body() body: unknown) { return this.auth.changeEmail(parse(z.object({ token: z.string().max(100) }), body).token); }
}
