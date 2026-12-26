import { hash, verify } from "@node-rs/argon2";
import { BadRequestException, Body, Controller, Get, HttpCode, Inject, Injectable, Optional, Post, Req, Res, UnauthorizedException } from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import type { Request, Response } from "express";
import { randomBytes } from "node:crypto";
import { toDataURL } from "qrcode";
import { z } from "zod";
import { CONFIG, Config } from "./config";
import { base32, MasterKey, matchTotp, sha256, token } from "./crypto";
import { audit, Db, Q } from "./db";
import { SPEECH } from "./speech-kind";
import { BeforeTwoStep, browser, deviceName, email, Me, parse, Public, readCookie, Session, setCookie, setDevice } from "./http";
import { Mail } from "./mail";

const password = z.string().min(12, "use at least 12 characters").max(200);
// Names stand in emails that we send to others, so they cannot hold an address to open.
const label = (max: number) => z.string().trim().min(2).max(max).refine((s) => !/[\r\n<>]|:\/\/|www\.|[a-z0-9-]{3,}\.(com|net|org|info|biz|xyz|top|site|online|link|click|shop|live|app|dev|io|ru|cn)\b/i.test(s), "write a name, without a web address or a new line");
export const person = label(120);
const ARGON = { memoryCost: 19456, timeCost: 2, parallelism: 1 };
const BAD_LOGIN = "Wrong email or password. After five wrong tries, sign-in from a new browser is locked for 15 minutes. You can also choose a new password with the link below.";
const BAD_CODE = "That code did not work. Wait for a new one and try again.";
const BAD_LINK = "This link has expired or was already used.";
const normal = (code: string) => code.replace(/[\s-]/g, "").toLowerCase();

@Injectable()
export class Auth {
  private key: MasterKey;
  // Checked when the email is unknown, so both cases take the same time.
  private dummy = hash(token(), ARGON);
  constructor(private db: Db, private mail: Mail, @Inject(CONFIG) private c: Config) { this.key = new MasterKey(c.MASTER_KEY, c.MASTER_KEY_PREVIOUS); }

  private async startSession(q: Q, userId: string, req: Request, mfa: boolean) {
    const t = token();
    await q(`insert into sessions (token_hash, user_id, mfa_at, expires_at, ip, user_agent)
      values ($1, $2, case when $3 then now() end, now() + case when $3 then interval '12 hours' else interval '10 minutes' end, $4, $5)`,
      [sha256(t), userId, mfa, req.ip, (req.headers["user-agent"] ?? "").slice(0, 300)]);
    return t;
  }
  /** Counts a wrong password against the browser, if it is a known one, or else against the account for all unknown browsers together. */
  private async wrongPassword(q: Q, userId: string, device: string | null) {
    const next = "failed_count = case when failed_count >= 4 then 0 else failed_count + 1 end, locked_until = case when failed_count >= 4 then now() + interval '15 minutes' else locked_until end";
    if (device) await q(`update known_devices set ${next} where user_id = $1 and token_hash = $2`, [userId, device]); else await q(`update users set ${next} where id = $1`, [userId]);
  }
  /** Counts a wrong code. These need the password first, so strangers cannot use them up. True if this one locks. */
  private async wrongCode(q: Q, userId: string): Promise<boolean> {
    const [u] = await q(`update users set code_failed = case when code_failed >= 4 then 0 else code_failed + 1 end,
      code_locked_until = case when code_failed >= 4 then now() + interval '15 minutes' else code_locked_until end where id = $1 returning code_failed = 0 as locked`, [userId]);
    return u.locked;
  }
  /** Remembers this browser for this person. Several people can share one, each with a count of their own. */
  private async remember(q: Q, userId: string, req: Request) {
    let t = readCookie(req, deviceName(this.c)); if (!t || !(await q("select 1 from known_devices where token_hash = $1", [sha256(t)])).length) t = token(); // never one that somebody else made up
    await q("insert into known_devices (token_hash, user_id) values ($1, $2) on conflict (token_hash, user_id) do update set last_used_at = now(), failed_count = 0, locked_until = null", [sha256(t), userId]);
    await q("delete from known_devices where user_id = $1 and token_hash in (select token_hash from known_devices where user_id = $1 order by last_used_at desc, token_hash offset 10)", [userId]);
    return t;
  }

  async login(mail: string, pw: string, req: Request) {
    const [u] = await this.db.identity((q) => q("select id, firm_id, password_hash, totp_confirmed_at from users where email = $1", [mail]));
    const ok = await verify(u?.password_hash ?? (await this.dummy), pw), cookie = readCookie(req, deviceName(this.c));
    const t = await this.db.identity(async (q) => {
      // Looked at now, one at a time: guesses sent all at once were let in before the first of them was counted.
      const [n] = u ? await q("select active, password_hash = $2 as same, coalesce(locked_until > now(), false) as locked from users where id = $1 for update", [u.id, u.password_hash]) : [];
      const [d] = n && cookie ? await q("select token_hash, coalesce(locked_until > now(), false) as locked from known_devices where user_id = $1 and token_hash = $2 and last_used_at > now() - interval '180 days'", [u.id, sha256(cookie)]) : [];
      const locked = d ? d.locked : n?.locked;
      if (n && ok && n.same && n.active && !locked) return this.startSession(q, u.id, req, false);
      if (n && !locked) {
        if (!ok) await this.wrongPassword(q, u.id, d?.token_hash ?? null);
        await audit(q, { firmId: u.firm_id, userId: u.id, ip: req.ip ?? "" }, "login.failed");
      }
      return null;
    });
    if (!t) throw new UnauthorizedException(BAD_LOGIN);
    return { token: t, enrolled: !!u.totp_confirmed_at };
  }

  /** A new secret for someone who has not finished setup. It counts only once a code confirms it. */
  async enrol(s: Session) {
    if (s.enrolled) throw new BadRequestException("Two-step sign-in is already set up.");
    const secret = randomBytes(20);
    await this.db.identity((q) => q("update users set totp_secret = $2 where id = $1 and totp_confirmed_at is null", [s.userId, this.key.seal(secret, `totp:${s.userId}`).toString("base64")]));
    const label = encodeURIComponent(`Auxzon Legal:${s.email}`), code = base32(secret);
    return { secret: code, qr: await toDataURL(`otpauth://totp/${label}?secret=${code}&issuer=Auxzon%20Legal`, { margin: 1, width: 220 }) };
  }

  /** How the code was good: from the app, or a recovery code. Empty when it was not, and then the try is counted. */
  private async codeCheck(q: Q, s: Session, code: string) {
    const [u] = await q("select totp_secret, totp_confirmed_at, totp_last_step, coalesce(code_locked_until > now(), false) as locked from users where id = $1 for update", [s.userId]);
    let how = "";
    if (u.locked || !u.totp_secret) return { u, how };
    const step = matchTotp(this.key.open(Buffer.from(u.totp_secret, "base64"), `totp:${s.userId}`), normal(code));
    if (step && step > Number(u.totp_last_step)) { // each code works once
      await q("update users set totp_last_step = $2 where id = $1", [s.userId, step]); how = "app";
    } else if (u.totp_confirmed_at) {
      const used = await q("update recovery_codes set used_at = now() where user_id = $1 and code_hash = $2 and used_at is null returning 1", [s.userId, sha256(normal(code))]);
      if (used.length) { how = "recovery code"; const [{ n }] = await q("select count(*)::int as n from recovery_codes where user_id = $1 and used_at is null", [s.userId]) as [any]; this.mail.later(s.email, "A recovery code was used", `One of your recovery codes was used on your Auxzon Legal account. ${n} ${n === 1 ? "is" : "are"} left. If this was not you, choose a new password at once and tell a partner of your firm:\n\n${this.mail.page("/forgot")}`); }
    }
    if (!how) {
      // Whoever does this already has the password, so the owner should know.
      if (await this.wrongCode(q, s.userId)) this.mail.later(s.email, "Wrong sign-in codes on your account", `Someone who knows your password gave several wrong two-step codes. No code is accepted for 15 minutes. If this was not you, choose a new password now:\n\n${this.mail.page("/forgot")}`);
      await audit(q, s, "login.code_failed");
    }
    return { u, how };
  }
  /** Asked for again before the most sensitive actions. */
  async confirm(s: Session, code: string) {
    const ok = await this.db.identity(async (q) => {
      if (!(await this.codeCheck(q, s, code)).how) return false;
      await q("update users set code_failed = 0, code_locked_until = null where id = $1", [s.userId]);
      await q("update sessions set confirmed_at = now() where token_hash = $1", [s.tokenHash]);
      return true;
    });
    if (!ok) throw new BadRequestException(BAD_CODE);
  }

  async twoStep(s: Session, code: string, req: Request) {
    // Failures must be saved, so the transaction returns a result and the error is raised afterwards.
    const r = await this.db.identity(async (q) => {
      const { u, how } = await this.codeCheck(q, s, code);
      if (!how) return null;
      let recovery: string[] | undefined;
      if (!u.totp_confirmed_at) {
        recovery = Array.from({ length: 10 }, () => randomBytes(5).toString("hex").replace(/(.{5})/, "$1-"));
        await q("delete from recovery_codes where user_id = $1", [s.userId]);
        await q("insert into recovery_codes (user_id, code_hash) select $1, unnest($2::text[])", [s.userId, recovery.map((x) => sha256(normal(x)))]);
        await q("update users set totp_confirmed_at = now() where id = $1", [s.userId]);
        await audit(q, s, "two_step.set_up");
      }
      // A lock for unknown browsers stays: the owner coming in from a known one is no reason to give a stranger more tries.
      await q("update users set code_failed = 0, code_locked_until = null, failed_count = 0 where id = $1", [s.userId]);
      await q("delete from sessions where token_hash = $1", [s.tokenHash]); // a fresh token after the second step
      const t = await this.startSession(q, s.userId, req, true);
      await audit(q, s, "login", { detail: { with: how } });
      // Someone who has signed in before, now from a browser that has not: the owner hears of it, wherever they are.
      const was = readCookie(req, deviceName(this.c));
      if (u.totp_confirmed_at && !(was && (await q("select 1 from known_devices where user_id = $1 and token_hash = $2", [s.userId, sha256(was)])).length))
        this.mail.later(s.email, "New sign-in to your account", `Your Auxzon Legal account was opened from a browser that was not used before: ${browser(req.headers["user-agent"] ?? "").name}.\n\nIf this was you, there is nothing to do. If not, choose a new password now, which signs out every device, and tell a partner of your firm:\n\n${this.mail.page("/forgot")}`);
      return { token: t, recovery, device: await this.remember(q, s.userId, req) };
    });
    if (!r) throw new UnauthorizedException(BAD_CODE);
    return r;
  }

  private async issue(q: Q, purpose: "signup" | "reset", mail: string) {
    // Counted for each inbox, so that nobody can flood one from many addresses. Links last an hour, so this is three an hour.
    await q("select pg_advisory_xact_lock(hashtextextended($1, 0))", [mail]);
    if ((await q("select count(*)::int as n from email_tokens where email = $1 and purpose = $2 and expires_at > now()", [mail, purpose]))[0].n >= 3) return null;
    const t = token();
    await q("insert into email_tokens (purpose, email, token_hash, expires_at) values ($1, $2, $3, now() + interval '1 hour')", [purpose, mail, sha256(t)]);
    return t;
  }
  /** The answer is the same for known and unknown emails. Only the email itself differs. */
  async askSignup(mail: string) {
    await this.db.identity(async (q) => {
      const known = (await q("select 1 from users where email = $1", [mail])).length > 0, t = await this.issue(q, "signup", mail); if (!t) return;
      if (known) this.mail.later(mail, "You already have an Auxzon Legal account", `Someone asked to open an account with this email. You already have one: ${this.c.WEB_ORIGIN}/login`);
      else this.mail.later(mail, "Open your firm's Auxzon Legal account", `Open this link within one hour to set up your firm:\n\n${this.mail.link("/signup/complete", t)}\n\nIf you did not ask for this, ignore this email.`);
    });
  }
  async askReset(mail: string) {
    await this.db.identity(async (q) => {
      const known = (await q("select 1 from users where email = $1 and active", [mail])).length > 0, t = await this.issue(q, "reset", mail); if (!t) return;
      if (known) this.mail.later(mail, "Reset your Auxzon Legal password", `Open this link within one hour to choose a new password:\n\n${this.mail.link("/reset", t)}\n\nIf you did not ask for this, ignore this email.`);
    });
  }
  /** The answer is the same whether or not the new address already has an account. Both addresses are told. */
  async askEmail(s: Session, mail: string) {
    await this.db.identity(async (q) => {
      const known = (await q("select 1 from users where email = $1", [mail])).length > 0;
      await q("select pg_advisory_xact_lock(hashtextextended($1, 0))", [mail]);
      if ((await q("select count(*)::int as n from email_tokens where purpose = 'email' and expires_at > now() and user_id = $1", [s.userId]))[0].n >= 3) throw new BadRequestException("You asked for this three times in an hour. Use the newest link, or try again later.");
      if ((await q("select count(*)::int as n from email_tokens where purpose = 'email' and expires_at > now() and email = $1", [mail]))[0].n >= 3) return; // nobody can flood one inbox
      const t = token(); await q("update email_tokens set used_at = now() where user_id = $1 and used_at is null", [s.userId]); // only the newest link works
      await q("insert into email_tokens (purpose, email, token_hash, user_id, expires_at) values ('email', $1, $2, $3, now() + interval '1 hour')", [mail, sha256(t), s.userId]);
      await audit(q, { firmId: s.home, userId: s.userId, ip: s.ip }, "email.asked");
      if (known) this.mail.later(mail, "This address already has an account", "Someone asked to use this address for their Auxzon Legal account. It already has one, so nothing was changed.");
      else this.mail.later(mail, "Confirm your new email address", `Open this link within one hour to use this address for your Auxzon Legal account:\n\n${this.mail.link("/email", t)}\n\nIf you did not ask for this, ignore this email.`);
      this.mail.later(s.email, "Your email address is being changed", `Someone signed in to your Auxzon Legal account asked to use another email address for it. If this was not you, choose a new password now, which also stops the change:\n\n${this.mail.page("/forgot")}`);
    });
  }
  async changeEmail(t: string) {
    return this.db.identity(async (q) => {
      const r = await this.redeem(q, "email", t), [u] = await q("select id, firm_id, email from users where id = $1 and active for update", [r.user_id]); if (!u) throw new BadRequestException(BAD_LINK);
      if ((await q("select 1 from users where email = $1", [r.email])).length) throw new BadRequestException(BAD_LINK);
      await q("update users set email = $2 where id = $1", [u.id, r.email]).catch((e) => { throw e.code === "23505" ? new BadRequestException(BAD_LINK) : e; });
      await q("update email_tokens set used_at = now() where email = $1 and purpose = 'reset' and used_at is null", [u.email]);
      await audit(q, { firmId: u.firm_id, userId: u.id, ip: "" }, "email.changed", { entityId: u.id, detail: { was: u.email, email: r.email } });
      this.mail.later(u.email, "Your email address was changed", "Your Auxzon Legal account now uses another email address, and this one no longer opens it. If you did not do this, tell a partner of your firm at once.");
      return { email: r.email };
    });
  }
  private async redeem(q: Q, purpose: string, t: string) {
    const [r] = await q("update email_tokens set used_at = now() where token_hash = $1 and purpose = $2 and used_at is null and expires_at > now() returning *", [sha256(t), purpose]);
    if (!r) throw new BadRequestException(BAD_LINK);
    return r;
  }
  private async addUser(q: Q, firmId: string, mail: string, name: string, role: string, pwHash: string, download = true) {
    const [u] = await q("insert into users (firm_id, email, name, role, password_hash, may_download) values ($1,$2,$3,$4,$5,$6) on conflict (email) do nothing returning id", [firmId, mail, name, role, pwHash, download])
      .catch((e) => { throw e.code === "AX001" ? new BadRequestException("This firm has no free place left. Ask a partner of the firm to make room.") : e; });
    if (!u) throw new BadRequestException("This email already has an account. Each email can belong to one firm.");
    return u.id as string;
  }
  async completeSignup(b: { token: string; firm: string; name: string; password: string }, req: Request) {
    const h = await hash(b.password, ARGON);
    return this.db.identity(async (q) => {
      const r = await this.redeem(q, "signup", b.token);
      const [f] = await q("insert into firms (name) values ($1) returning id", [b.firm]);
      const userId = await this.addUser(q, f.id, r.email, b.name, "partner", h);
      await audit(q, { firmId: f.id, userId, ip: req.ip ?? "" }, "firm.created");
      return this.startSession(q, userId, req, false);
    });
  }
  async acceptInvite(b: { token: string; name: string; password: string }, req: Request) {
    const h = await hash(b.password, ARGON);
    return this.db.identity(async (q) => {
      const r = await this.redeem(q, "invite", b.token);
      const userId = await this.addUser(q, r.firm_id, r.email, b.name, r.role, h, r.may_download);
      await audit(q, { firmId: r.firm_id, userId, ip: req.ip ?? "" }, "team.joined", { entityId: userId, detail: { role: r.role } });
      return this.startSession(q, userId, req, false);
    });
  }
  async reset(b: { token: string; password: string }, req: Request) {
    const h = await hash(b.password, ARGON);
    return this.db.identity(async (q) => {
      const r = await this.redeem(q, "reset", b.token);
      const [u] = await q("update users set password_hash = $2, failed_count = 0, locked_until = null, code_failed = 0, code_locked_until = null where email = $1 and active returning id, firm_id", [r.email, h]);
      if (!u) throw new BadRequestException(BAD_LINK);
      await q("delete from sessions where user_id = $1", [u.id]); await q("delete from known_devices where user_id = $1", [u.id]);
      await q("update email_tokens set used_at = now() where email = $1 and purpose = 'reset' and used_at is null", [r.email]);
      await q("update email_tokens set used_at = now() where user_id = $1 and used_at is null", [u.id]); // a change of address that somebody else may have asked for
      await audit(q, { firmId: u.firm_id, userId: u.id, ip: req.ip ?? "" }, "password.reset");
      this.mail.later(r.email, "Your password was changed", `The password of your Auxzon Legal account was changed, and you were signed out everywhere. If this was not you, choose a new one now and tell a partner of your firm:\n\n${this.mail.page("/forgot")}`);
      return this.remember(q, u.id, req); // whoever can read the email is the owner, so a stranger cannot lock this browser out again
    });
  }
  async logout(s: Session, everywhere: boolean) {
    await this.db.identity(async (q) => {
      await q(everywhere ? "delete from sessions where user_id = $1" : "delete from sessions where token_hash = $1", [everywhere ? s.userId : s.tokenHash]); if (everywhere) await q("delete from known_devices where user_id = $1", [s.userId]);
      if (s.mfa) await audit(q, s, everywhere ? "logout.everywhere" : "logout");
    });
  }
}

@Controller("auth")
export class AuthController {
  constructor(private auth: Auth, private db: Db, @Inject(CONFIG) private c: Config, @Optional() @Inject(SPEECH) private speech: object | null) {}

  @Public() @Throttle({ default: { limit: 20, ttl: 60_000 } }) @Post("login") @HttpCode(200)
  async login(@Body() body: unknown, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const b = parse(z.object({ email, password: z.string().min(1).max(200) }), body);
    const r = await this.auth.login(b.email, b.password, req);
    setCookie(res, this.c, r.token);
    return { enrolled: r.enrolled };
  }
  @BeforeTwoStep() @Post("two-step/setup") @HttpCode(200)
  enrol(@Me() s: Session) { return this.auth.enrol(s); }

  @BeforeTwoStep() @Throttle({ default: { limit: 20, ttl: 60_000 } }) @Post("two-step") @HttpCode(200)
  async twoStep(@Me() s: Session, @Body() body: unknown, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const r = await this.auth.twoStep(s, parse(z.object({ code: z.string().min(6).max(20) }), body).code, req);
    setCookie(res, this.c, r.token); setDevice(res, this.c, r.device);
    return { recoveryCodes: r.recovery ?? null };
  }
  @Throttle({ default: { limit: 10, ttl: 60_000 } }) @Post("confirm") @HttpCode(200)
  async confirm(@Me() s: Session, @Body() body: unknown) { await this.auth.confirm(s, parse(z.object({ code: z.string().min(6).max(20) }), body).code); return {}; }

  @Public() @Throttle({ default: { limit: 5, ttl: 60_000 } }) @Post("signup") @HttpCode(202)
  async signup(@Body() body: unknown) { await this.auth.askSignup(parse(z.object({ email }), body).email); return {}; }

  @Public() @Throttle({ default: { limit: 5, ttl: 60_000 } }) @Post("forgot") @HttpCode(202)
  async forgot(@Body() body: unknown) { await this.auth.askReset(parse(z.object({ email }), body).email); return {}; }

  @Public() @Throttle({ default: { limit: 10, ttl: 60_000 } }) @Post("signup/complete") @HttpCode(200)
  async complete(@Body() body: unknown, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    setCookie(res, this.c, await this.auth.completeSignup(parse(z.object({ token: z.string().max(100), firm: label(200), name: person, password }), body), req));
    return {};
  }
  @Public() @Throttle({ default: { limit: 10, ttl: 60_000 } }) @Post("invite/accept") @HttpCode(200)
  async accept(@Body() body: unknown, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    setCookie(res, this.c, await this.auth.acceptInvite(parse(z.object({ token: z.string().max(100), name: person, password }), body), req));
    return {};
  }
  @Public() @Throttle({ default: { limit: 10, ttl: 60_000 } }) @Post("reset") @HttpCode(200)
  async reset(@Body() body: unknown, @Req() req: Request, @Res({ passthrough: true }) res: Response) { setDevice(res, this.c, await this.auth.reset(parse(z.object({ token: z.string().max(100), password }), body), req)); return {}; }

  @BeforeTwoStep() @Post("logout") @HttpCode(200)
  async logout(@Me() s: Session, @Body() body: any, @Res({ passthrough: true }) res: Response) { await this.auth.logout(s, body?.everywhere === true); setCookie(res, this.c, null); return {}; }

  @BeforeTwoStep() @Get("me")
  async me(@Me() s: Session) {
    const [f] = s.mfa ? await this.db.as(s, (q) => q("select f.name, f.delete_after, ai_percent() as ai, f.plan, f.plan_until::text as plan_until, case when not f.support and not f.renews then f.plan_until - today_india() end as plan_left, u.reminders, u.task_mail, u.phone, u.enrolment from firms f left join users u on u.id = $1", [s.userId])) : [], firm = f?.name ?? null;
    return { id: s.userId, name: s.name, email: s.email, role: s.role, firm, twoStepDone: s.mfa, twoStepSetUp: s.enrolled, staff: s.mfa && s.staff, supportUntil: s.until, closing: f?.delete_after ?? null, reminders: f?.reminders ?? null, taskMail: f?.task_mail ?? null, aiPercent: f?.ai ?? null, plan: s.until ? null : f?.plan ?? null, planUntil: f?.plan_until ?? null, planLeft: s.until ? null : f?.plan_left ?? null, dictation: !!this.speech, phone: f?.phone ?? "", enrolment: f?.enrolment ?? "", mayDownload: s.download };
  }
}
