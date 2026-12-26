import { Client } from "pg";
import { MasterKey } from "./crypto";

/** Everything encrypted directly with the master key, and the context each value is tied to. Files and pages have keys of their own, which are in this list. */
export const HELD: { table: string; column: string; text: boolean; context: string }[] = [
  { table: "documents", column: "file_key", text: true, context: "firm_id || '/' || matter_id || '/' || id" },
  { table: "matters", column: "notes_key", text: true, context: "firm_id || '/' || id || '#notes'" },
  { table: "users", column: "totp_secret", text: true, context: "'totp:' || id" },
  { table: "formats", column: "body", text: false, context: "firm_id || '#format/' || id" },
  { table: "formats", column: "look", text: false, context: "firm_id || '#look/' || id" },
  { table: "knowledge", column: "body", text: false, context: "firm_id || '#knowledge/' || id" },
  { table: "authorities", column: "file_key", text: true, context: "firm_id || '/library/' || id" },
  { table: "research", column: "body", text: false, context: "firm_id || '#research/' || id" },
  { table: "research", column: "answer", text: false, context: "firm_id || '#research/' || id || '/answer'" },
  { table: "digests", column: "body", text: false, context: "firm_id || '#digest/' || id" },
  { table: "terms", column: "body", text: false, context: "firm_id || '#term/' || id" },
  { table: "fee_settings", column: "body", text: false, context: "id || '#fees'" },
];

/** Encrypts each value again with the current key. It can run while the app is in use, and be stopped and run again. */
export async function rotate(c: Client, keys: MasterKey) {
  const count = { changed: 0, already: 0 }, failed: string[] = [];
  for (const h of HELD) for (let after = "00000000-0000-0000-0000-000000000000"; ;) {
    const { rows } = await c.query(`select id, ${h.context} as context, ${h.column} as v from ${h.table} where id > $1 and ${h.column} is not null order by id limit 500`, [after]);
    if (!rows.length) break;
    for (const r of rows) {
      const old = h.text ? Buffer.from(r.v, "base64") : r.v as Buffer;
      let plain; try { if (keys.current(old, r.context)) { count.already++; continue; } plain = keys.open(old, r.context); } catch { failed.push(`${h.table}.${h.column} ${r.id}`); continue; }
      const fresh = keys.seal(plain, r.context);
      // Only if nobody changed it meanwhile. What the app writes is already under the current key.
      count.changed += (await c.query(`update ${h.table} set ${h.column} = $2 where id = $1 and ${h.column} = $3`, [r.id, h.text ? fresh.toString("base64") : fresh, r.v])).rowCount ?? 0;
    }
    after = rows.at(-1).id;
  }
  return { ...count, failed };
}

if (require.main === module) (async () => {
  const { DATABASE_OWNER_URL: url, MASTER_KEY: now, MASTER_KEY_PREVIOUS: old } = process.env;
  if (!url || !now || !old) throw new Error("Set DATABASE_OWNER_URL, MASTER_KEY (the new key) and MASTER_KEY_PREVIOUS (the old key).");
  const c = new Client({ connectionString: url }); await c.connect();
  try {
    const r = await rotate(c, new MasterKey(now, old));
    console.log(`${r.changed} moved to the new key, ${r.already} already on it.`);
    if (r.failed.length) throw new Error(`${r.failed.length} could not be opened with either key. Keep the old key.\n  ${r.failed.slice(0, 20).join("\n  ")}`);
    console.log("Run this once more. When it moves nothing, remove MASTER_KEY_PREVIOUS and restart the API. Keep the old key as long as you keep backups made with it.");
  } finally { await c.end(); }
})().catch((e) => { console.error(e.message); process.exitCode = 1; });
