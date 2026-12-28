// Checks that "npm run local" works on this computer: starts it, uses it, stops it and starts it again.
// Only for a copy that is not in use. It is run on Windows and Mac by .github/workflows/local.yml.
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { createHmac } from "node:crypto";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), ".."), WEB = "http://localhost:3000", email = "check@example.test", password = "correct horse battery", win = process.platform === "win32";
if (existsSync(join(root, ".local"))) { console.error("This copy has been used already. Run this in a fresh one."); process.exit(1); }
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

let out = "";
async function start() {
  out = ""; const k = spawn(win ? '"Start on Windows.cmd"' : "npm run local", { cwd: root, shell: true, detached: !win, env: { ...process.env, CI: "1" } });
  for (const s of [k.stdout, k.stderr]) s.on("data", (d) => { out += d; process.stdout.write(d); });
  let gone = false; k.on("exit", () => { gone = true; });
  for (let i = 0; !out.includes("is running"); i++) { assert.ok(!gone, "it stopped by itself"); assert.ok(i < 600, "it did not start in ten minutes"); await wait(1000); }
  return k;
}
/** Windows: as when the window is closed. Elsewhere: as with Ctrl and C. */
async function stop(k) {
  if (win) spawnSync("taskkill", ["/pid", String(k.pid), "/t", "/f"]); else process.kill(-k.pid, "SIGINT");
  for (let i = 0; i < 30; i++) { await wait(1000); if (await fetch(WEB).then(() => false, () => true)) return; } throw new Error("it did not stop");
}

let cookies = {};
async function call(method, path, body) {
  const form = body instanceof FormData;
  const r = await fetch(`${WEB}/api${path}`, { method, headers: { origin: WEB, cookie: Object.entries(cookies).map((c) => c.join("=")).join("; "), ...(body && !form && { "content-type": "application/json" }) }, body: form ? body : body && JSON.stringify(body) });
  for (const c of r.headers.getSetCookie()) { const [n, ...v] = c.split(";")[0].split("="); cookies[n] = v.join("="); }
  const data = Buffer.from(await r.arrayBuffer()); assert.ok(r.ok, `${method} ${path}: ${r.status} ${data.toString().slice(0, 300)}`);
  return r.headers.get("content-type")?.includes("json") ? JSON.parse(data.toString()) : data;
}
let used = 0;
function code(secret) {
  const key = Buffer.from([...secret].map((c) => "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567".indexOf(c).toString(2).padStart(5, "0")).join("").match(/.{8}/g).map((b) => parseInt(b, 2)));
  used = Math.max(Math.floor(Date.now() / 30000), used + 1); const n = Buffer.alloc(8); n.writeBigUInt64BE(BigInt(used));
  const h = createHmac("sha1", key).update(n).digest(), at = h[19] & 15; return String((h.readUInt32BE(at) & 0x7fffffff) % 1e6).padStart(6, "0");
}
function pdf(words) {
  const text = `BT /F1 12 Tf 40 800 Td (${words}) Tj ET`, objs = ["<< /Type /Catalog /Pages 2 0 R >>", "<< /Type /Pages /Kids [3 0 R] /Count 1 >>", "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 5 0 R /Resources << /Font << /F1 4 0 R >> >> >>", "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>", `<< /Length ${text.length} >>\nstream\n${text}\nendstream`];
  let s = "%PDF-1.4\n"; const at = objs.map((o, i) => { const n = s.length; s += `${i + 1} 0 obj\n${o}\nendobj\n`; return n; }), x = s.length;
  return `${s}xref\n0 6\n0000000000 65535 f \n${at.map((n) => `${String(n).padStart(10, "0")} 00000 n \n`).join("")}trailer << /Size 6 /Root 1 0 R >>\nstartxref\n${x}\n%%EOF`;
}

let k;
try {
  k = await start();
  assert.equal((await fetch(`${WEB}/signup`)).status, 200);
  await call("POST", "/auth/signup", { email }); await wait(1500);
  const token = /signup\S*#(\S+)/.exec(out)?.[1]; assert.ok(token, "the sign-up link is printed");
  await call("POST", "/auth/signup/complete", { token, firm: "Check", name: "Check Person", password });
  const { secret } = await call("POST", "/auth/two-step/setup"); await call("POST", "/auth/two-step", { code: code(secret) });
  const sample = (await call("POST", "/sample-case", {})).id;
  const { id } = await call("POST", "/matters", { title: "One v. Two", caseNumber: "", court: "", side: "", about: "" });
  const f = new FormData(); f.set("file", new Blob([pdf("The rent was paid on 4 May 2026.")]), "receipt.pdf");
  const doc = (await call("POST", `/matters/${id}/documents`, f)).id, at = `/matters/${id}/documents/${doc}`;
  let d; for (let i = 0; i < 60; i++) { d = await call("GET", at); if (d.job && !["queued", "running"].includes(d.job.status)) break; await wait(500); }
  assert.equal(d.job.status, "done", JSON.stringify(d.job));
  assert.match((await call("GET", `${at}/pages/1`)).text, /The rent was paid on 4 May 2026/);
  assert.ok((await call("GET", `${at}/pages/1/picture`)).length > 1000, "the page has a picture");
  const draft = (await call("GET", `/matters/${sample}/drafts`)).drafts[0].id, head = async (p, n = 4) => (await call("GET", p)).subarray(0, n).toString("latin1");
  assert.equal(await head(`/matters/${sample}/drafts/${draft}/pdf?v=1`), "%PDF"); assert.equal(await head(`/matters/${sample}/drafts/${draft}/word?v=1`, 2), "PK"); assert.equal(await head(`/matters/${id}/export`, 2), "PK");
  console.log("\nUsed it: signed up, sample case, a case, a PDF that was read, a draft as PDF and Word, and a case export.\n");
  await stop(k); k = await start();
  assert.match((await call("GET", `${at}/pages/1`)).text, /The rent was paid/); assert.equal((await call("GET", "/matters")).length, 2);
  console.log("\nIt works, and everything was still there after a restart.");
} catch (e) { console.error(e); process.exitCode = 1; } finally { if (k) await stop(k).catch((e) => { console.error(e); process.exitCode = 1; }); }
process.exit();
