import { BadRequestException, Inject, Injectable, ServiceUnavailableException } from "@nestjs/common";
import { connect } from "node:net";
import { Alerts } from "./alerts";
import { CONFIG, Config } from "./config";
import { audit, Db } from "./db";
import type { Session } from "./http";

/** Sends a file to ClamAV and returns the name of what it found, or null. Anything but a clear "OK" is an error. */
export function clamav(host: string, port: number, data: Buffer, limit = 60_000): Promise<string | null> {
  return new Promise((done, fail) => {
    const s = connect({ host, port }); let said = "";
    const timer = setTimeout(() => s.destroy(new Error("The scanner took too long.")), limit), size = Buffer.alloc(4);
    s.on("connect", () => {
      size.writeUInt32BE(data.length);
      s.write("zINSTREAM\0"); if (data.length) { s.write(size); s.write(data); } s.write(Buffer.alloc(4));
    });
    s.on("data", (d) => { said += d.toString("latin1"); if (said.length > 4000) s.destroy(new Error("The scanner gave an unexpected answer.")); });
    s.on("error", fail);
    s.on("close", () => {
      clearTimeout(timer);
      const r = said.replace(/\0[^]*$/, "").trim(), found = /^stream: (.+) FOUND$/.exec(r);
      if (r === "stream: OK") done(null); else if (found) done(found[1]!); else fail(new Error("The scanner did not check the file: " + (r.slice(0, 200) || "no answer")));
    });
  });
}

/** Whether the scanner answers at all. */
export const ping = (host: string, port: number) => new Promise<void>((ok, no) => {
  const s = connect({ host, port }); let said = ""; s.setTimeout(5000, () => s.destroy(new Error("no answer")));
  s.on("connect", () => s.write("zPING\0")); s.on("data", (d) => { said += d; }); s.on("error", no);
  s.on("close", () => (said.replace(/\0[^]*$/, "").trim() === "PONG" ? ok() : no(new Error("unexpected answer"))));
});

/** Every upload passes here before it is opened or stored. If the scanner cannot answer, the file is refused. */
@Injectable()
export class Scanner {
  constructor(@Inject(CONFIG) private c: Config, private db: Db, private alerts: Alerts) {}
  async check(me: Session, data: Buffer, filename: string, matterId?: string) {
    if (!this.c.CLAMAV_HOST) return; // allowed outside production only, see config.ts
    let found: string | null;
    try { found = await clamav(this.c.CLAMAV_HOST, this.c.CLAMAV_PORT, data); }
    catch (e: any) { this.alerts.raise("malware scan", `Files cannot be scanned, so nobody can add any: ${e.message}`); throw new ServiceUnavailableException("Files cannot be checked for malware right now, so none can be added. Please try again in a few minutes."); }
    if (!found) return;
    await this.db.as(me, (q) => audit(q, me, "file.refused", { matterId, detail: { filename, found: found.slice(0, 200) } }));
    throw new BadRequestException("This file was refused because the malware scanner flagged it. Ask the person who sent it for a clean copy.");
  }
}
