import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Client } from "pg";

/** The two limited database users. A restored backup needs them to exist first, since the access rules name them. */
export async function roles(c: Client, appUrl: string, authUrl: string) {
  for (const [name, url] of [["auxzon_app", appUrl], ["auxzon_auth", authUrl]] as const) {
    const u = new URL(url);
    if (u.username !== name) throw new Error(`Expected the database user ${name}, got ${u.username}`);
    const exists = (await c.query("select 1 from pg_roles where rolname = $1", [name])).rowCount;
    await c.query(`${exists ? "alter" : "create"} role ${name} login password ${c.escapeLiteral(decodeURIComponent(u.password))}`);
  }
}

/** Creates the two limited roles if needed, then applies each new file in migrations/ once, in order. */
export async function migrate(ownerUrl: string, appUrl: string, authUrl: string, dir = join(__dirname, "../../migrations")) {
  const c = new Client({ connectionString: ownerUrl });
  await c.connect();
  try {
    await c.query("select pg_advisory_lock(727274)");
    await roles(c, appUrl, authUrl);
    await c.query("create table if not exists schema_migrations (name text primary key, at timestamptz not null default now())");
    const done = new Set((await c.query("select name from schema_migrations")).rows.map((r) => r.name));
    for (const f of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) {
      if (done.has(f)) continue;
      await c.query("begin");
      try {
        await c.query(readFileSync(join(dir, f), "utf8"));
        await c.query("insert into schema_migrations (name) values ($1)", [f]);
        await c.query("commit");
      } catch (e) { await c.query("rollback"); throw e; }
      console.log("Applied", f);
    }
  } finally { await c.end(); }
}

if (require.main === module) {
  const { DATABASE_OWNER_URL: o, DATABASE_APP_URL: a, DATABASE_AUTH_URL: b } = process.env;
  if (!o || !a || !b) { console.error("Set DATABASE_OWNER_URL, DATABASE_APP_URL and DATABASE_AUTH_URL."); process.exit(1); }
  migrate(o, a, b).then(() => console.log("Database is up to date."), (e) => { console.error(e.message); process.exit(1); });
}
