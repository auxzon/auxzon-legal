import { Injectable } from "@nestjs/common";
import { fork } from "node:child_process";
import { realpathSync } from "node:fs";
import { dirname, join } from "node:path";
import { LOOK, Look } from "./look";
import type { PageText, Task } from "./reader-child";

/** An explanation meant for the person using the app. */
export class Plain extends Error {}

const CHILD = join(__dirname, "reader-child.js");
// Only the installed libraries and this one file. Not .env, not stored documents.
const LIBRARIES = dirname(dirname(realpathSync(require.resolve("pdfjs-dist/package.json"))));
const FLAGS = ["--permission", "--allow-addons", `--allow-fs-read=${LIBRARIES}`, `--allow-fs-read=${realpathSync(__dirname)}/reader-child.js`, "--allow-fs-read=/usr/share/fonts", "--max-old-space-size=1024", "--no-warnings"];

/** Runs each uploaded file through a separate, short-lived process, a few at a time. */
@Injectable()
export class Reader {
  private busy = 0;
  private waiting: (() => void)[] = [];

  text(mime: string, data: Buffer) { return this.run<PageText[]>({ op: "text", mime, data, page: 0 }, 180_000); }
  /** The page layout of a Word file. The child's answer is checked as strictly as anything from outside. */
  async look(data: Buffer): Promise<Look | null> { const r = LOOK.safeParse(await this.run<unknown>({ op: "look", mime: "", data, page: 0 }, 60_000)); return r.success ? r.data : null; }
  async picture(mime: string, data: Buffer, page: number) { return Buffer.from(await this.run<Uint8Array>({ op: "picture", mime, data, page }, 60_000)); }

  private async run<T>(task: Task, limit: number): Promise<T> {
    if (this.busy >= 3) await new Promise<void>((go) => this.waiting.push(go)); else this.busy++;
    try {
      return await new Promise<T>((done, fail) => {
        // An empty environment: the child never sees passwords or keys.
        const p = fork(CHILD, [], { execArgv: FLAGS, env: {}, serialization: "advanced", stdio: ["ignore", "ignore", "pipe", "ipc"] });
        let err = "";
        p.stderr!.on("data", (d) => { err = (err + d).slice(-2000); });
        const timer = setTimeout(() => { p.kill("SIGKILL"); fail(new Plain("This file took too long to read. Split it into smaller parts and add them.")); }, limit);
        p.once("message", (m: any) => { if ("ok" in m) done(m.ok); else { console.error("Reading a file failed:", String(m.detail).split("\n")[0]); fail(new Plain(m.error || "This file could not be read.")); } });
        p.once("error", fail);
        p.once("exit", (code) => { clearTimeout(timer); if (err) console.error("Reader:", err); fail(new Plain(code ? "This file could not be read. It may be damaged or too complex." : "This file could not be read.")); });
        p.send(task, (e) => { if (e) fail(e); });
      });
    } finally { const next = this.waiting.shift(); if (next) next(); else this.busy--; }
  }
}
