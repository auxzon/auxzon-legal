import { Body, Controller, Delete, Get, HttpCode, NotFoundException, Param, Post } from "@nestjs/common";
import { z } from "zod";
import { audit, Db } from "./db";
import { Fresh, id, Me, parse, Roles, Session } from "./http";

/** For the firm: letting our support team look at one case for a short time, and ending that. */
@Controller("matters/:id/support")
export class SupportGrantController {
  constructor(private db: Db) {}
  @Roles("partner") @Fresh() @Post() @HttpCode(200)
  allow(@Me() me: Session, @Param("id") m: string, @Body() body: unknown) {
    const { hours } = parse(z.object({ hours: z.union([z.literal(1), z.literal(4), z.literal(24), z.literal(72)]) }), body);
    return this.db.as(me, async (q) => {
      if (!(await q("select 1 from matters where id = $1", [id(m)])).length) throw new NotFoundException("Not found.");
      await q("update support_grants set revoked_at = now(), revoked_by = $2 where matter_id = $1 and revoked_at is null", [m, me.userId]); // the new time replaces the old
      const [g] = await q("insert into support_grants (firm_id, matter_id, granted_by, expires_at) values ($1,$2,$3, now() + make_interval(hours => $4)) returning expires_at", [me.firmId, m, me.userId, hours]);
      await audit(q, me, "support.allowed", { matterId: m, detail: { hours } });
      return { until: g.expires_at };
    });
  }
  @Roles("partner") @Delete()
  end(@Me() me: Session, @Param("id") m: string) {
    return this.db.as(me, async (q) => {
      const r = await q("update support_grants set revoked_at = now(), revoked_by = $2 where matter_id = $1 and revoked_at is null and expires_at > now() returning id", [id(m), me.userId]);
      if (!r.length) throw new NotFoundException("Not found.");
      await audit(q, me, "support.ended", { matterId: m });
      return {};
    });
  }
}

/** For our support team. Without a firm's permission there is nothing here, and no other way in. */
@Controller("support")
export class SupportController {
  constructor(private db: Db) {}
  private staff(me: Session) { if (!me.staff) throw new NotFoundException("Not found."); }
  /** Open permissions, by firm. The case is not named before it is opened, since opening is what gets logged. */
  @Get()
  list(@Me() me: Session) {
    this.staff(me);
    return this.db.identity((q) => q("select g.id, f.name as firm, g.expires_at from support_grants g join firms f on f.id = g.firm_id where g.revoked_at is null and g.expires_at > now() and g.firm_id <> $1 order by g.expires_at", [me.home]));
  }
  @Post("open/:grant") @HttpCode(200)
  open(@Me() me: Session, @Param("grant") g: string) {
    this.staff(me);
    return this.db.identity(async (q) => {
      const [x] = await q("select firm_id, matter_id from support_grants where id = $1 and revoked_at is null and expires_at > now() and firm_id <> $2", [id(g), me.home]);
      if (!x) throw new NotFoundException("This permission has ended.");
      await q("update sessions set support_grant = $2 where token_hash = $1", [me.tokenHash, g]);
      await audit(q, { firmId: x.firm_id, userId: me.userId, ip: me.ip, support: me.name }, "support.opened", { matterId: x.matter_id });
      return { matter: x.matter_id };
    });
  }
  @Post("leave") @HttpCode(200)
  async leave(@Me() me: Session) {
    this.staff(me);
    await this.db.identity(async (q) => {
      await q("update sessions set support_grant = null where token_hash = $1", [me.tokenHash]);
      if (me.support) await audit(q, me, "support.left");
    });
    return {};
  }
}
