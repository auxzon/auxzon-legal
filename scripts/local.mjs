// Runs the whole app on one computer, for trying it out: npm run local
// Everything it makes is in .local/ (settings and database) and .data/ (papers). Delete both to start again from nothing.
import { spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { connect } from "node:net";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseEnv } from "node:util";

const root = join(dirname(fileURLToPath(import.meta.url)), ".."), own = join(root, ".local"), file = join(own, "settings.env"), api = join(root, "apps/api"), web = join(root, "apps/web");
const stop = (why) => { console.error(`\n${why}\n`); process.exit(1); };
if (Number(process.versions.node.split(".")[0]) < 22) stop(`This needs Node.js 22 or later. You have ${process.versions.node}. Get it from https://nodejs.org`);
if (!existsSync(join(root, "node_modules/next"))) stop("Run this first: npm install");

mkdirSync(own, { recursive: true });
if (!existsSync(file)) writeFileSync(file, `# Made by npm run local, for this computer only. Stored papers cannot be opened without this MASTER_KEY.
DATABASE_OWNER_URL=postgres://auxzon_owner:dev-owner@localhost:5434/auxzon_legal
DATABASE_APP_URL=postgres://auxzon_app:dev-app@localhost:5434/auxzon_legal
DATABASE_AUTH_URL=postgres://auxzon_auth:dev-auth@localhost:5434/auxzon_legal
MASTER_KEY=${randomBytes(32).toString("base64")}
WEB_ORIGIN=http://localhost:3000
API_PORT=4000
# Payments are pretended. These prices and seller details are invented, so that the screens can be tried.
PAYMENTS=test
PRICE_SOLO=1500
PRICE_PROFESSIONAL=2500
PRICE_FIRM=7000
YEAR_MONTHS=10
PRICE_PLACE=500
SELLER_NAME=Seller Test
SELLER_ADDRESS=1 Test Road, Kochi
SELLER_GSTIN=32AAAAA0000A1ZB
SELLER_SAC=997331
# AI is off. The README, "Turn on AI", says what to set here.
AI_PROVIDER=none
`, { mode: 0o600 });
const env = { ...process.env, ...parseEnv(readFileSync(file, "utf8")) }, port = Number(new URL(env.DATABASE_OWNER_URL).port);

const open = (p) => new Promise((yes) => { const s = connect({ port: p, host: "localhost" }); s.once("connect", () => { s.destroy(); yes(true); }); s.once("error", () => yes(false)); });
const db = join(own, "database"), win = process.platform === "win32";
const tool = win && await import("@embedded-postgres/windows-x64").then(({ pg_ctl }) => (...a) => spawnSync(pg_ctl, [...a, "-D", db, "-w", "-t", "60"], { stdio: "ignore" }).status === 0);
for (const [p, what] of [[3000, "web app"], [Number(env.API_PORT), "API"]]) if (await open(p)) stop(`Port ${p}, which the ${what} needs, is already in use. Is this app already running in another window? Close it and try again.`);
// On Windows the database stays when the window is closed without Ctrl and C.
if (win && existsSync(db) && tool("status")) tool("stop", "-m", "fast");
if (await open(port)) stop(`Port ${port}, which the database needs, is already in use. Is this app already running in another window? Close it and try again.`);

const kids = [];
let stopDb, ending = false;
async function end(code) {
  if (ending) return; ending = true;
  for (const k of kids) k.kill();
  await stopDb?.();
  process.exit(code);
}
for (const s of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(s, () => { console.log("\nStopping. Your cases are kept for next time."); end(0); });

/** One step that has to finish. What it printed is shown only if it fails. */
const step = (say, cwd, args) => new Promise((done, fail) => {
  console.log(say); let out = "";
  const k = spawn(process.execPath, args, { cwd, env, stdio: ["ignore", "pipe", "pipe"] }); for (const s of [k.stdout, k.stderr]) s.on("data", (d) => { out += d; });
  k.on("error", fail); k.on("exit", (c) => (c === 0 ? done() : fail(new Error(`${out}\nThis step failed: ${say}`))));
});
const from = createRequire(join(web, "package.json")), next = join(dirname(from.resolve("next/package.json")), "dist/bin/next"), tsc = join(dirname(from.resolve("typescript/package.json")), "bin/tsc");
const newest = (d) => Math.max(...readdirSync(d, { withFileTypes: true }).filter((e) => !["node_modules", ".next", "dist"].includes(e.name) && e.name !== "next-env.d.ts" && !e.name.endsWith(".tsbuildinfo")).map((e) => (e.isDirectory() ? newest(join(d, e.name)) : statSync(join(d, e.name)).mtimeMs)), 0);
const stale = (d, made) => !existsSync(made) || statSync(made).mtimeMs < newest(d);

try {
  const { default: Postgres } = await import("embedded-postgres"), said = [], fresh = !existsSync(join(db, "PG_VERSION"));
  console.log(fresh ? "Setting up the database" : "Starting the database");
  const pg = new Postgres({ databaseDir: db, user: "auxzon_owner", password: "dev-owner", port, persistent: true, authMethod: "scram-sha-256", initdbFlags: ["--encoding=UTF8", "--locale=C"], postgresFlags: ["-c", "listen_addresses=localhost"], createPostgresUser: false, onLog: (m) => said.push(m), onError: (m) => said.push(m) });
  try {
    if (fresh) await pg.initialise();
    // On Windows the database will not run for an administrator, unless its own tool starts it, and that tool also stops it properly.
    if (win) {
      const log = join(own, "database.log");
      stopDb = () => tool("stop", "-m", "fast");
      if (!tool("start", "-l", log, "-o", `-p ${port} -c listen_addresses=localhost`)) throw new Error(existsSync(log) ? readFileSync(log, "utf8").slice(-2000) : "");
    } else { await pg.start(); stopDb = () => pg.stop().catch(() => {}); }
  } catch (e) { throw new Error(`${said.join("\n")}\n${e ?? ""}\nThe database did not start.${win ? " If nothing above says why, install Microsoft's Visual C++ files from https://aka.ms/vs/17/release/vc_redist.x64.exe and try again." : ""}`); }
  const c = pg.getPgClient("postgres", "localhost"); await c.connect(); if (!(await c.query("select 1 from pg_database where datname = 'auxzon_legal'")).rowCount) await c.query("create database auxzon_legal"); await c.end();

  if (stale(api, join(api, "dist/src/main.js"))) await step("Building the API", api, [tsc, "-p", "tsconfig.json"]);
  await step("Bringing the database up to date", api, ["dist/src/migrate.js"]);
  if (stale(web, join(web, ".next/BUILD_ID"))) await step("Building the web app. This takes a minute or two the first time", web, [next, "build"]);

  for (const [name, cwd, args] of [["API", api, ["dist/src/main.js"]], ["web app", web, [next, "start", "-p", "3000", "-H", "localhost"]]]) {
    const k = spawn(process.execPath, args, { cwd, env, stdio: ["ignore", name === "API" ? "inherit" : "ignore", "inherit"] }); kids.push(k);
    k.on("exit", () => { if (!ending) { console.error(`\nThe ${name} stopped.`); end(1); } });
  }
  for (let i = 0; !(await open(3000)) || !(await open(Number(env.API_PORT))); i++) { if (i > 240) throw new Error("The app did not start."); await new Promise((r) => setTimeout(r, 250)); }
  console.log(`
============================================================
  Auxzon Legal is running.

  Open this in your browser:  http://localhost:3000/signup

  Emails are not sent. They are printed here, with their links.
  Leave this window open. To stop, press Ctrl and C.
============================================================
`);
} catch (e) { console.error(e?.message ?? e); await end(1); }
