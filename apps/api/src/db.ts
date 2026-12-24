import { Inject, Injectable, OnApplicationShutdown, OnModuleInit } from "@nestjs/common";
import { Pool, PoolClient } from "pg";
import { CONFIG, Config } from "./config";

export type Role = "partner" | "senior" | "junior" | "intern" | "assistant";
export const ROLES = ["partner", "senior", "junior", "intern", "assistant"] as const;
export interface Who { userId: string; firmId: string; role: Role; ip: string; support?: string }
export type Q = <T = any>(text: string, params?: unknown[]) => Promise<T[]>;

@Injectable()
export class Db implements OnModuleInit, OnApplicationShutdown {
  private app: Pool;
  private auth: Pool;
  constructor(@Inject(CONFIG) c: Config) {
    this.app = new Pool({ connectionString: c.DATABASE_APP_URL, max: 10 });
    this.auth = new Pool({ connectionString: c.DATABASE_AUTH_URL, max: 5 });
    for (const p of [this.app, this.auth]) p.on("error", (e) => console.error("Database connection lost:", e.message));
  }

  // Row-level security does not apply to superusers or table owners. Refuse to run rather than run without it.
  async onModuleInit() {
    for (const pool of [this.app, this.auth]) {
      const { rows } = await pool.query(`select current_user as name, (rolsuper or rolbypassrls
        or exists (select 1 from pg_class c where c.relnamespace = 'public'::regnamespace and pg_has_role(current_user, c.relowner, 'member'))) as unsafe
        from pg_roles where rolname = current_user`);
      if (rows[0].unsafe) throw new Error(`Database role ${rows[0].name} bypasses row-level security. Use auxzon_app and auxzon_auth.`);
    }
  }
  async onApplicationShutdown() { await Promise.all([this.app.end(), this.auth.end()]); }

  /** Work done for a signed-in person. The database limits it to what that person may see. */
  as<T>(who: Who, fn: (q: Q) => Promise<T>): Promise<T> {
    return this.tx(this.app, async (q) => {
      // `true` makes these last for this transaction only, so a pooled connection never carries them over.
      await q("select set_config('app.firm_id', $1, true), set_config('app.user_id', $2, true)", [who.firmId, who.userId]);
      return fn(q);
    });
  }
  /** Takes the next background job, from any firm. Returns ids only. The work then goes through `as`. */
  claim<T>(): Promise<T[]> { return this.tx(this.app, (q) => q<T>("select * from claim_job()")); }
  /** Work for no one in particular. No firm and no person are set, so no rows can be seen, only what the database's own functions give out. */
  anyone<T>(fn: (q: Q) => Promise<T>): Promise<T> { return this.tx(this.app, fn); }
  /** Sign-in and tokens only. */
  identity<T>(fn: (q: Q) => Promise<T>): Promise<T> { return this.tx(this.auth, fn); }

  private async tx<T>(pool: Pool, fn: (q: Q) => Promise<T>): Promise<T> {
    const c: PoolClient = await pool.connect();
    let broken: Error | undefined;
    try {
      await c.query("begin");
      const out = await fn(async (text, params) => (await c.query(text, params as any[])).rows as any);
      await c.query("commit");
      return out;
    } catch (e) {
      await c.query("rollback").catch((x) => { broken = x; });
      throw e;
    } finally { c.release(broken); }
  }
}

export interface Entry { matterId?: string; entityId?: string; detail?: Record<string, unknown> }
export const audit = (q: Q, who: { firmId: string; userId: string | null; ip: string; support?: string }, action: string, e: Entry = {}) =>
  q("insert into audit_log (firm_id, user_id, action, matter_id, entity_id, detail, ip) values ($1,$2,$3,$4,$5,$6,$7)",
    [who.firmId, who.userId, action, e.matterId ?? null, e.entityId ?? null, { ...e.detail, ...(who.support && { support: who.support }) }, who.ip]);
