import { Injectable, type OnApplicationShutdown } from "@nestjs/common";
import { ThrottlerStorageService, type ThrottlerStorage } from "@nestjs/throttler";
import { Alerts } from "./alerts";
import { Db } from "./db";

/** Requests a minute from one address to one route, where the route has no limit of its own. */
export const USUAL = 300;

/**
 * Counts requests. Routes with a limit of their own, such as signing in or starting AI work, are counted in the database, so a restart does not reset them
 * and several API processes share them. The usual limit only stops floods and is counted here, or each page view would write to the database.
 */
@Injectable()
export class Limits implements ThrottlerStorage, OnApplicationShutdown {
  private here = new ThrottlerStorageService();
  constructor(private db: Db, private alerts: Alerts) {}
  async increment(key: string, ttl: number, limit: number, block: number, name: string) {
    // Counted here first: someone already refused by this process costs the database nothing.
    const mine = await this.here.increment(key, ttl, limit, block, name);
    if (mine.isBlocked || limit >= USUAL) return mine;
    let timer: NodeJS.Timeout | undefined;
    try {
      const late = new Promise<never>((_, no) => { timer = setTimeout(() => no(new Error("no answer in time")), 2000); });
      const [r] = await Promise.race([this.db.anyone((q) => q("select * from count_request($1, $2)", [key, ttl])), late]);
      const over = r.n > limit;
      return { totalHits: Math.max(r.n, mine.totalHits), timeToExpire: r.seconds, isBlocked: over, timeToBlockExpire: over ? r.seconds : 0 };
    } catch (e: any) {
      // The count of this process still holds, and what the person asked for fails by itself if the database is down.
      this.alerts.raise("request limits", `Requests could not be counted in the database (${e?.code ?? e?.message ?? "unknown"}). Until it works, each API process counts alone.`);
      return mine;
    } finally { clearTimeout(timer); }
  }
  onApplicationShutdown() { this.here.onApplicationShutdown(); }
}
