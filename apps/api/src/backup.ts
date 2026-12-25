import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, open as openFile, readdir, rename, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import { pipeline } from "node:stream/promises";
import { createTransport } from "nodemailer";
import { Client } from "pg";
import { loadConfig } from "./config";
import { MasterKey, open } from "./crypto";
import { roles } from "./migrate";
import { HELD } from "./rotate";
import { BackupCopies, Storage } from "./storage";

/** These programs get no keys or passwords they do not need. */
const bare = () => ({ PATH: process.env.PATH, HOME: process.env.HOME });
/** Settings for PostgreSQL's own tools. A password on the command line would be visible to every user of the machine. */
const pg = (url: string) => { const u = new URL(url), ssl = u.searchParams.get("sslmode"), ca = u.searchParams.get("sslrootcert"); return { ...bare(), PGHOST: u.searchParams.get("host") ?? decodeURIComponent(u.hostname), PGPORT: u.port || "5432", PGUSER: decodeURIComponent(u.username), PGPASSWORD: decodeURIComponent(u.password), PGDATABASE: decodeURIComponent(u.pathname.slice(1)), ...(ssl && { PGSSLMODE: ssl }), ...(ca && { PGSSLROOTCERT: ca }) }; };
function tool(cmd: string, args: string[], env: NodeJS.ProcessEnv = bare()) {
  const p = spawn(cmd, args, { env, stdio: ["pipe", "pipe", "pipe"] }); let err = "";
  p.stderr.on("data", (d) => { err = (err + d).slice(-3000); });
  p.stdin.on("error", () => {}); // its exit says why
  const end = new Promise<void>((ok, no) => { p.once("error", (e: any) => no(new Error(e.code === "ENOENT" ? `${cmd} is not installed.` : e.message))); p.once("close", (code) => (code === 0 ? ok() : no(Object.assign(new Error(`${cmd} failed: ${err.trim() || "code " + code}`), { quit: !p.killed })))); });
  end.catch(() => {});
  return { p, end };
}

/** A copy made by newer tools may not go back into an older server, which would be found out only on the day it is needed. */
async function sameVersion(cmd: string, c: Client) {
  const t = tool(cmd, ["--version"]); let said = ""; t.p.stdout.on("data", (d) => { said += d; }); await t.end;
  const mine = Number(/\(PostgreSQL\) (\d+)/.exec(said)?.[1]), server = Math.floor(Number((await c.query("show server_version_num")).rows[0].server_version_num) / 10_000);
  if (mine !== server) throw new Error(`${cmd} is version ${mine || "unknown"}, but the database server is version ${server}. Install the PostgreSQL ${server} client tools.`);
}

const NAME = /^auxzon-(\d{4})(\d\d)(\d\d)-(\d\d)(\d\d)(\d\d)\.dump\.age$/;
/** Copies the database into one file that only the holder of the private key can open. The server never has that key. */
export async function backup(url: string, publicKey: string, dir: string, keepDays: number, now = new Date(), copies?: Pick<BackupCopies, "add" | "remove" | "list">) {
  if (!/^age1[a-z0-9]{50,}$/.test(publicKey)) throw new Error("BACKUP_PUBLIC_KEY must be an age public key, which starts with age1.");
  const c = new Client({ connectionString: url }); await c.connect(); try { await sameVersion("pg_dump", c); } finally { await c.end(); }
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const name = `auxzon-${now.toISOString().slice(0, 19).replace(/[-:]/g, "").replace("T", "-")}.dump.age`, part = join(dir, name + ".part");
  try {
    // Old sessions, known browsers and email links must not come back to life with a restore, so their rows are left out.
    const dump = tool("pg_dump", ["--format=custom", "--exclude-table-data=sessions", "--exclude-table-data=email_tokens", "--exclude-table-data=known_devices", "--exclude-table-data=request_counts"], pg(url)), lock = tool("age", ["--encrypt", "--recipient", publicKey]);
    const flow = Promise.allSettled([pipeline(dump.p.stdout, lock.p.stdin), pipeline(lock.p.stdout, createWriteStream(part, { mode: 0o600, flags: "wx" })), dump.end, lock.end]);
    dump.end.catch(() => lock.p.kill()); lock.end.catch(() => dump.p.kill());
    const [a, b, c, d] = await flow; for (const r of [c, d, a, b]) if (r!.status === "rejected") throw r!.reason;
    const h = await openFile(part); await h.sync(); await h.close(); await rename(part, join(dir, name));
  } catch (e) { await rm(part, { force: true }); throw e; }
  if (copies) await copies.add(join(dir, name), name); // before it counts as made: a copy on this server alone is lost with it
  const done = new Client({ connectionString: url }); await done.connect(); // the API sends an alert when this gets too old
  try { await done.query("insert into last_done (what) values ('backup') on conflict (what) do update set at = now()"); } finally { await done.end(); }
  // Old copies go only after a new one is safely written.
  const gone: string[] = [];
  const old = (f: string) => { const m = NAME.exec(f); return !!m && f !== name && now.getTime() - Date.parse(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}Z`) > keepDays * 86_400_000; };
  for (const f of await readdir(dir)) if (old(f)) { await rm(join(dir, f)); gone.push(f); }
  if (copies) for (const c of await copies.list()) if (old(c.name)) await copies.remove(c.name);
  return { file: join(dir, name), size: (await stat(join(dir, name))).size, gone };
}

/** Puts a backup into an empty database, all of it or nothing. It never writes over an existing one. */
export async function restore(file: string, identity: string, url: string, appUrl: string, authUrl: string) {
  const c = new Client({ connectionString: url }); await c.connect();
  try {
    await sameVersion("pg_restore", c);
    if ((await c.query("select 1 from pg_class where relnamespace = 'public'::regnamespace limit 1")).rowCount) throw new Error("This database is not empty. Restore into a new one.");
    await roles(c, appUrl, authUrl);
  } finally { await c.end(); }
  const unlock = tool("age", ["--decrypt", "--identity", identity]), load = tool("pg_restore", ["--dbname", new URL(url).pathname.slice(1), "--no-owner", "--exit-on-error", "--single-transaction"], pg(url));
  // pg_restore is told that the file has ended only once all of it could be opened. Otherwise it is stopped, and the database undoes its work.
  const opened = unlock.end.then(() => { load.p.stdin.end(); }, (e) => { load.p.kill(); throw e; });
  const all = await Promise.allSettled([pipeline(createReadStream(file), unlock.p.stdin), opened, pipeline(unlock.p.stdout, load.p.stdin, { end: false }), load.end]);
  // If pg_restore gave up by itself, age only complains that nobody is listening. The first cause is the one to show.
  const own = all[3]!.status === "rejected" && all[3]!.reason.quit;
  for (const i of own ? [3] : [1, 3, 0, 2]) { const r = all[i]!; if (r.status === "rejected") throw r.reason; }
}

/** Opens everything the way the app would: each file, each key, and each firm's activity log. */
export async function check(url: string, store: Storage, keys: MasterKey) {
  const c = new Client({ connectionString: url }); await c.connect(); const wrong: string[] = []; let files = 0, held = 0, firms = 0;
  try {
    for (const h of HELD) for (const r of (await c.query(`select id, ${h.context} as context, ${h.column} as v from ${h.table} where ${h.column} is not null`)).rows) {
      try { keys.open(h.text ? Buffer.from(r.v, "base64") : r.v, r.context); held++; } catch { wrong.push(`${h.table}.${h.column} ${r.id}: cannot be opened with the master key`); }
    }
    for (const d of (await c.query("select id, sha256, file_key, firm_id || '/' || matter_id || '/' || id as place from documents union all select id, sha256, file_key, firm_id || '/library/' || id from authorities order by id")).rows) {
      let body; try { body = await store.get(d.place); } catch { wrong.push(`document ${d.id}: the stored file is missing`); continue; }
      try { if (createHash("sha256").update(open(keys.open(Buffer.from(d.file_key, "base64"), d.place), body, d.place)).digest("hex") !== d.sha256) throw 0; files++; } catch { wrong.push(`document ${d.id}: the stored file is damaged or cannot be opened`); }
    }
    for (const f of (await c.query(`select firm_id, bool_and(prev_hash = before and hash = digest) as whole from (select a.firm_id, a.prev_hash, a.hash, coalesce(lag(a.hash) over w, '') as before, audit_digest(a, coalesce(lag(a.hash) over w, '')) as digest from audit_log a window w as (partition by a.firm_id order by a.id)) x group by firm_id`)).rows) { firms++; if (!f.whole) wrong.push(`activity log of firm ${f.firm_id}: an entry was changed or removed`); }
  } finally { await c.end(); }
  return { files, held, firms, wrong };
}

if (require.main === module) (async () => {
  const e = process.env, need = (...names: string[]) => names.map((n) => { if (!e[n]) throw new Error(`Set ${names.join(", ")}.`); return e[n]!; }), what = process.argv[2];
  if (what === "make") {
    const [url, key, dir] = need("DATABASE_OWNER_URL", "BACKUP_PUBLIC_KEY", "BACKUP_DIR"), days = Number(e.BACKUP_KEEP_DAYS || 30);
    if (!Number.isInteger(days) || days < 1) throw new Error("BACKUP_KEEP_DAYS must be a whole number of days.");
    const r = await backup(url!, key!, dir!, days, new Date(), e.STORAGE === "s3" ? new BackupCopies(e) : undefined); console.log(`Backup written: ${r.file} (${Math.ceil(r.size / 1024)} KB)${r.gone.length ? `. ${r.gone.length} older than ${days} days removed` : ""}`);
  } else if (what === "restore") {
    const [file, identity] = process.argv.slice(3); if (!file || !identity) throw new Error("Give the backup file and the private key file.");
    const [url, app, auth] = need("DATABASE_OWNER_URL", "DATABASE_APP_URL", "DATABASE_AUTH_URL"); await restore(file, identity, url!, app!, auth!); console.log("Restored. Now run: npm run check-data");
  } else if (what === "list") {
    for (const c of await new BackupCopies(e).list()) console.log(`${c.name}  ${Math.ceil(c.size / 1024)} KB`);
  } else if (what === "fetch") {
    const [name, to] = process.argv.slice(3); if (!name || !NAME.test(name) || !to) throw new Error("Give the name of a backup, as shown by list, and where to put it.");
    await new BackupCopies(e).fetch(name, to); console.log(`Fetched ${name}`);
  } else if (what === "check") {
    const c = loadConfig(), [url] = need("DATABASE_OWNER_URL"), r = await check(url!, new Storage(c), new MasterKey(c.MASTER_KEY, c.MASTER_KEY_PREVIOUS));
    console.log(`${r.files} files, ${r.held} keys and secrets, and ${r.firms} activity logs are whole.`); if (r.wrong.length) throw new Error(`${r.wrong.length} problems:\n  ${r.wrong.slice(0, 50).join("\n  ")}`);
  } else throw new Error("Use make, list, fetch, restore or check.");
})().catch(async (e) => {
  console.error(e.message); process.exitCode = 1;
  const { SMTP_URL, ALERT_EMAIL, MAIL_FROM } = process.env, what = process.argv[2];
  if (SMTP_URL && ALERT_EMAIL && (what === "make" || what === "check")) await createTransport(SMTP_URL).sendMail({ from: MAIL_FROM || "Auxzon Legal <no-reply@example.com>", to: ALERT_EMAIL, subject: `Auxzon Legal alert: ${what === "make" ? "backup" : "data check"} failed`, text: e.message }).catch((x) => console.error("The alert could not be sent:", x.message));
});
