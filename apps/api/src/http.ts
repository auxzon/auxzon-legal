import { ArgumentsHost, BadRequestException, CanActivate, Catch, createParamDecorator, ExceptionFilter, ExecutionContext, ForbiddenException, HttpException, Inject, Injectable, NotFoundException, SetMetadata, UnauthorizedException } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import type { Request, Response } from "express";
import { z } from "zod";
import { Alerts } from "./alerts";
import { CONFIG, Config } from "./config";
import { sha256 } from "./crypto";
import { Db, Role, Who } from "./db";
import { ENDED, stillAllowed } from "./plans";

export interface Session extends Who { tokenHash: string; mfa: boolean; enrolled: boolean; name: string; email: string; home: string; staff: boolean; until: Date | null; fresh: boolean; download: boolean }
type Req = Request & { session?: Session };

/** No sign-in needed. */
export const Public = () => SetMetadata("open", "public");
/** A report from another company's server, which proves itself with a signature that the route checks. */
export const Hook = () => SetMetadata("open", "hook");
/** Signed in with a password, second step not done yet. */
export const BeforeTwoStep = () => SetMetadata("open", "pending");
/** Gives out a file. A partner can stop this for a person, and support never may. */
export const Takes = () => SetMetadata("takes", true);
export const Roles = (...roles: Role[]) => SetMetadata("roles", roles);
/** Needs a two-step code given in the last ten minutes, so that an unattended computer is not enough. */
export const Fresh = () => SetMetadata("fresh", true);
/** The same, for a route where only some requests need it. */
export function needFresh(s: Session) { if (!s.fresh) throw new ForbiddenException("Confirm with a code from your authenticator app first."); }
export const Me = createParamDecorator((_: unknown, c: ExecutionContext) => c.switchToHttp().getRequest<Req>().session!);

const COOKIE = "auxzon_session";
export const cookieName = (c: Config) => (c.WEB_ORIGIN.startsWith("https://") ? `__Host-${COOKIE}` : COOKIE);
export function setCookie(res: Response, c: Config, value: string | null) {
  const o = { httpOnly: true, secure: c.WEB_ORIGIN.startsWith("https://"), sameSite: "lax" as const, path: "/" };
  if (value) res.cookie(cookieName(c), value, o); else res.clearCookie(cookieName(c), o);
}
/** Marks a browser where someone has fully signed in. It opens nothing. It only gives that browser its own count of wrong passwords. */
export const deviceName = (c: Config) => (c.WEB_ORIGIN.startsWith("https://") ? "__Host-auxzon_device" : "auxzon_device");
export function setDevice(res: Response, c: Config, value: string) { res.cookie(deviceName(c), value, { httpOnly: true, secure: c.WEB_ORIGIN.startsWith("https://"), sameSite: "lax", path: "/", maxAge: 180 * 864e5 }); }
export function readCookie(req: Request, name: string) {
  for (const p of (req.headers.cookie ?? "").split(";")) { const i = p.indexOf("="); if (p.slice(0, i).trim() === name) return p.slice(i + 1).trim(); }
}

/** A browser and system by the name it gives itself. It can say what it likes, so this only helps to recognise one's own. */
export function browser(ua: string) {
  const has = (r: RegExp) => r.test(ua);
  const app = has(/Edg/) ? "Edge" : has(/OPR|Opera/) ? "Opera" : has(/SamsungBrowser/) ? "Samsung Internet" : has(/Firefox|FxiOS/) ? "Firefox" : has(/Chrome|CriOS/) ? "Chrome" : has(/Safari/) ? "Safari" : "Unknown browser";
  const on = has(/iPhone/) ? "iPhone" : has(/iPad/) ? "iPad" : has(/Android/) ? "Android" : has(/Windows/) ? "Windows" : has(/Mac OS X/) ? "Mac" : has(/CrOS/) ? "Chromebook" : has(/Linux/) ? "Linux" : "";
  return { name: on ? `${app} on ${on}` : app, phone: ["iPhone", "iPad", "Android"].includes(on) };
}

/** All that a support person can reach inside a firm that let them in. The database allows them no change either, and gives out no formats. */
const supportMay = (method: string, path: string) => (method === "GET" ? /^\/api\/(matters(\/.*)?|auth\/me|support|formats)$/ : method === "POST" ? /^\/api\/(support\/leave|auth\/logout)$/ : /^$/).test(path);

/** Runs before every request. A route is closed unless it says otherwise. */
@Injectable()
export class Gate implements CanActivate {
  constructor(private reflect: Reflector, private db: Db, @Inject(CONFIG) private c: Config) {}
  async canActivate(ctx: ExecutionContext) {
    const req = ctx.switchToHttp().getRequest<Req>();
    const meta = <T>(k: string) => this.reflect.getAllAndOverride<T>(k, [ctx.getHandler(), ctx.getClass()]);
    const open = meta<string>("open"); if (open === "hook") return true;
    // Browsers attach Origin to every change. Another site cannot forge it, which stops cross-site requests.
    if (!["GET", "HEAD"].includes(req.method) && req.headers.origin !== this.c.WEB_ORIGIN) throw new ForbiddenException("Request came from another site.");
    if (open === "public") return true;

    const raw = readCookie(req, cookieName(this.c));
    if (!raw) throw new UnauthorizedException("Please sign in.");
    const hash = sha256(raw);
    const [s] = await this.db.identity(async (q) => {
      const rows = await q(`select s.user_id, s.mfa_at, s.last_seen_at < now() - interval '1 minute' as stale, u.firm_id, u.role, u.name, u.email, u.totp_confirmed_at, u.may_download,
          s.confirmed_at > now() - interval '10 minutes' as fresh, h.support as staff, not h.support and h.plan_until < today_india() as ended, g.firm_id as guest_of, g.expires_at as until
        from sessions s join users u on u.id = s.user_id join firms h on h.id = u.firm_id
        left join support_grants g on g.id = s.support_grant and h.support and g.firm_id <> h.id and g.revoked_at is null and g.expires_at > now()
        where s.token_hash = $1 and s.expires_at > now() and s.last_seen_at > now() - interval '2 hours' and u.active`, [hash]);
      if (rows[0]?.stale) await q("update sessions set last_seen_at = now() where token_hash = $1", [hash]);
      return rows;
    });
    if (!s) throw new UnauthorizedException("Please sign in again.");
    if (!s.mfa_at && open !== "pending") throw new UnauthorizedException("Finish two-step sign-in first.");
    const role: Role = s.guest_of ? "assistant" : s.role;
    req.session = { tokenHash: hash, userId: s.user_id, firmId: s.guest_of ?? s.firm_id, role, home: s.firm_id, staff: s.staff, until: s.until, fresh: !!s.fresh, download: !s.guest_of && (s.role === "partner" || s.may_download), ...(s.guest_of && { support: s.name }), name: s.name, email: s.email, mfa: !!s.mfa_at, enrolled: !!s.totp_confirmed_at, ip: req.ip ?? "" };
    if (s.guest_of && !supportMay(req.method, req.path)) throw new ForbiddenException("Support access is for looking only.");
    const roles = meta<Role[]>("roles");
    if (roles && !roles.includes(role)) throw new ForbiddenException("Your role does not allow this.");
    if (s.ended && s.mfa_at && !stillAllowed(req.method, req.path)) throw new ForbiddenException(ENDED);
    if (meta<boolean>("takes") && !req.session!.download) throw new ForbiddenException(s.guest_of ? "Support access is for looking only." : "You cannot download files. A partner of your firm can allow it on the Team page.");
    if (meta<boolean>("fresh")) needFresh(req.session!);
    return true;
  }
}

export function parse<T extends z.ZodTypeAny>(schema: T, body: unknown): z.output<T> {
  const r = schema.safeParse(body);
  if (r.success) return r.data;
  const i = r.error.issues[0]!;
  throw new BadRequestException(`${i.path.join(".") || "Request"}: ${i.message}`);
}
export const id = (v: string) => { if (!z.string().uuid().safeParse(v).success) throw new NotFoundException("Not found."); return v; };
export const email = z.string().trim().toLowerCase().email().max(254);

const TOO_MUCH = "This is too much to save at once. Split it into parts.";
/** Database refusals become plain answers. Anything unexpected is logged here and stays vague to the caller. */
@Catch()
export class Errors implements ExceptionFilter {
  constructor(private alerts: Alerts) {}
  catch(e: any, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse<Response>();
    if (res.headersSent) { res.end(); return; }
    if (e instanceof HttpException) { const b: any = e.getResponse(); if (e.getStatus() === 413 && !/file/i.test(b?.message ?? "")) { res.status(413).json({ message: TOO_MUCH }); return; } res.status(e.getStatus()).json({ message: typeof b === "string" ? b : b.message }); return; }
    // From the part that reads the request, before any route.
    if (e?.type === "entity.too.large") { res.status(413).json({ message: TOO_MUCH }); return; }
    if (e?.code === "42501") { res.status(403).json({ message: "You do not have access to do this." }); return; }
    console.error(e?.stack ?? e);
    this.alerts.raise("error", `A request ended in an unexpected error (${e?.code ?? e?.name ?? "unknown"}). The details are in the API's own log.`);
    res.status(500).json({ message: "Something went wrong. Please try again." });
  }
}
