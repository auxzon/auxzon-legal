import { Inject, Injectable } from "@nestjs/common";
import { connect } from "node:net";
import { duplexPair } from "node:stream";
import { z } from "zod";
import { CONFIG, Config } from "./config";
import { LOOK, Look } from "./look";
import type { PageText, Task } from "./reader-child";
import { frame, LONGEST, readOne } from "./reader-run";

/** An explanation meant for the person using the app. */
export class Plain extends Error {}
/** The file reader itself is not there. That says nothing about the file. */
export class ReaderDown extends Error { code = "READER_DOWN"; }

const PAGES = z.array(z.object({ text: z.string(), how: z.enum(["file", "scan", "font"]) })).min(1).max(1500);
const WHY = z.object({ error: z.string().max(300), detail: z.string() });
const MOST = { j: 64e6, b: 40e6, e: 20_000, x: 0 } as Record<string, number>;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Has each uploaded file opened by a separate, short-lived process, a few at a time. In production that is in another container. */
@Injectable()
export class Reader {
  private busy = 0;
  private waiting: (() => void)[] = [];
  constructor(@Inject(CONFIG) private c: Config) {}

  // The answers come from a process that has opened a stranger's file, so they are checked like anything from outside.
  async text(mime: string, data: Buffer): Promise<PageText[]> { const r = PAGES.safeParse(await this.json({ op: "text", mime, page: 0 }, data, LONGEST)); if (!r.success) throw new Plain("This file could not be read."); return r.data; }
  async look(data: Buffer): Promise<Look | null> { const r = LOOK.safeParse(await this.json({ op: "look", mime: "", page: 0 }, data, 60_000)); return r.success ? r.data : null; }
  async picture(mime: string, data: Buffer, page: number) {
    const [kind, b] = await this.run({ op: "picture", mime, page }, data, 60_000);
    if (kind !== "b" || b.length < 4 || b.readUInt16BE(0) !== 0xffd8) throw new Plain("This file could not be read."); return b; // a JPEG and nothing else, because browsers are shown it
  }
  /** Reads one word, from end to end. It does not wait behind other files, so a busy reader does not look like a broken one. */
  async ping() { const [, b] = await this.once({ op: "text", mime: "text/plain", page: 0 }, Buffer.from("ready"), 7000); if (PAGES.parse(JSON.parse(b.toString()))[0]!.text !== "ready") throw new Error("a wrong answer"); }

  private async json(t: Task, data: Buffer, limit: number) { const [kind, b] = await this.run(t, data, limit); try { if (kind === "j") return JSON.parse(b.toString()) as unknown; } catch { /* no answer to use */ } return undefined; }
  private async run(t: Task, data: Buffer, limit: number): Promise<[string, Buffer]> {
    if (this.busy >= 3) await new Promise<void>((go) => this.waiting.push(go)); else this.busy++;
    try {
      // The reader is away for a moment while it is updated or restarted.
      for (const end = Date.now() + 20_000; ;) try { return await this.once(t, data, limit); } catch (e) { if (!(e instanceof ReaderDown) || Date.now() > end) throw e; await sleep(500); }
    } finally { const next = this.waiting.shift(); if (next) next(); else this.busy--; }
  }
  private once(t: Task, data: Buffer, limit: number) {
    return new Promise<[string, Buffer]>((done, fail) => {
      let s; if (this.c.READER_SOCKET) s = connect({ path: this.c.READER_SOCKET, allowHalfOpen: true }); else { const [here, there] = duplexPair(); s = here; void readOne(there, there); }
      const got: Buffer[] = []; let size = 0, want = -1, late = false, why = "it closed the connection";
      const timer = setTimeout(() => { late = true; s.destroy(); }, limit);
      s.on("error", (e: NodeJS.ErrnoException) => { why = e.code ?? e.message; });
      s.on("data", (d: Buffer) => {
        got.push(d); size += d.length;
        if (want < 0 && size >= 5) { const h = Buffer.concat(got), most = MOST[h.toString("latin1", 0, 1)], n = h.readUInt32BE(1); want = most !== undefined && n <= most ? n + 5 : 0; }
        if (want >= 0 && size >= want) s.destroy();
      });
      s.on("close", () => {
        clearTimeout(timer);
        if (late) return fail(new Plain("This file took too long to read. Split it into smaller parts and add them."));
        if (!size) return fail(new ReaderDown(`The file reader does not answer: ${why}`));
        const all = Buffer.concat(got), kind = all.toString("latin1", 0, 1);
        if (size !== want || kind === "x") return fail(new Plain("This file could not be read. It may be damaged or too complex."));
        if (kind !== "e") return done([kind, all.subarray(5)]);
        let e; try { e = WHY.parse(JSON.parse(all.toString("utf8", 5))); } catch { e = { error: "", detail: "no reason" }; }
        console.error("Reading a file failed:", JSON.stringify(e.detail.split("\n")[0]!.slice(0, 300))); fail(new Plain(e.error || "This file could not be read."));
      });
      s.write(frame("t", Buffer.from(JSON.stringify(t)))); s.end(data);
    });
  }
}
