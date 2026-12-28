import { spawn } from "node:child_process";
import { readdirSync, readFileSync, realpathSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Readable, Writable } from "node:stream";

// What goes through, both ways: one letter, the length of what follows, and then that.
// To the child:   t (task, JSON) and then the file itself, to the end.
// From the child: j (an answer, JSON), b (an answer, bytes) or e (why it failed, JSON). x means it gave no answer.
export const frame = (kind: string, body: Buffer) => { const head = Buffer.alloc(5); head.write(kind, 0, "latin1"); head.writeUInt32BE(body.length, 1); return Buffer.concat([head, body]); };

const CHILD = join(realpathSync(__dirname), "reader-child.js");
// Only the installed libraries and this one file. Not .env, not stored documents.
const LIBRARIES = dirname(dirname(realpathSync(require.resolve("pdfjs-dist/package.json"))));
const FLAGS = ["--permission", "--allow-addons", `--allow-fs-read=${LIBRARIES}`, `--allow-fs-read=${CHILD}`, "--allow-fs-read=/usr/share/fonts", "--max-old-space-size=1024", "--no-warnings"];
export const LONGEST = 180_000;

/** Every process of one user, also those that a hostile file may have left behind. */
function killAll(uid: number) {
  for (let i = 0; i < 20; i++) {
    let left = 0;
    for (const p of readdirSync("/proc")) if (/^\d+$/.test(p)) try { const s = readFileSync(`/proc/${p}/status`, "utf8"); if (Number(/^Uid:\s+(\d+)/m.exec(s)?.[1]) === uid && !/^State:\s+Z/m.test(s)) { left++; process.kill(Number(p), "SIGKILL"); } } catch { /* already gone */ }
    if (!left) return;
  }
  console.error("Reader: some processes of a file could not be stopped.");
}

/**
 * Opens one file in a process of its own. What the process says is passed on and not looked at here.
 * With a uid, the process runs as that user, which has no rights to anything and is not used a second time.
 */
export function readOne(from: Readable, to: Writable, uid?: number): Promise<void> {
  return new Promise((done) => {
    // No settings: the child never sees passwords or keys. Windows cannot start a program without SystemRoot. A library asks where the home folder is, and these users have none.
    const p = spawn(process.execPath, [...FLAGS, CHILD], { env: { HOME: "/nonexistent", ...(process.platform === "win32" && { SystemRoot: process.env.SystemRoot }) }, cwd: "/", stdio: ["pipe", "ignore", "pipe", "pipe"], ...(uid !== undefined && { uid, gid: uid }) });
    const kill = () => { p.kill("SIGKILL"); }, answer = p.stdio[3] as Readable; let err = "", said = false;
    const timer = setTimeout(kill, LONGEST + 20_000);
    p.on("error", (e) => { err = e.message; });
    p.stderr!.on("data", (d) => { err = (err + d).slice(-2000); });
    p.stdin!.on("error", () => {}); from.on("error", kill); to.on("error", kill); to.on("close", kill); answer.on("error", () => {});
    from.pipe(p.stdin!); answer.on("data", () => { said = true; }); answer.pipe(to, { end: false });
    if (uid !== undefined) p.once("exit", () => killAll(uid));
    p.once("close", () => {
      clearTimeout(timer); from.unpipe(); to.off("close", kill);
      if (err) console.error("Reader:", JSON.stringify(err));
      to.end(said ? undefined : frame("x", Buffer.alloc(0))); done();
    });
  });
}
