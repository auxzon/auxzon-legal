// Uses the running app the way a person would, through its public address. Run by run.sh.
import { createHmac } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import assert from "node:assert/strict";
const U = "https://localhost", SAVED = "test/run/person.json", PASSWORD = "a long enough password";
const what = process.argv[2]; let cookie = "";
async function call(method, path, body, headers = {}) {
  const form = body instanceof FormData;
  const r = await fetch(`${U}/api${path}`, { method, body: form ? body : body && JSON.stringify(body), headers: { origin: U, cookie, ...(body && !form && { "content-type": "application/json" }), ...headers } });
  const set = r.headers.getSetCookie().map((c) => c.split(";")[0]); if (set.length) cookie = set.join("; ");
  const text = await r.text(); let json; try { json = JSON.parse(text); } catch { /* a file */ } return { status: r.status, json, text, set: r.headers.getSetCookie() };
}
const ok = async (...a) => { const r = await call(...a); assert.ok(r.status < 300, `${a[0]} ${a[1]} answered ${r.status}: ${r.text.slice(0, 200)}`); return r.json; };
const key = (s) => Buffer.from([...s].map((c) => "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567".indexOf(c).toString(2).padStart(5, "0")).join("").match(/.{8}/g).map((b) => parseInt(b, 2)));
function code(secret) { const n = Buffer.alloc(8); n.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000))); const h = createHmac("sha1", key(secret)).update(n).digest(), o = h[19] & 15; return String((h.readUInt32BE(o) & 0x7fffffff) % 1e6).padStart(6, "0"); }
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function mail(to) {
  for (let i = 0; i < 40; i++, await wait(250)) { const m = (await (await fetch(`http://127.0.0.1:8025/api/v1/search?query=to:${encodeURIComponent(to)}`)).json()).messages?.[0]; if (m) return (await (await fetch(`http://127.0.0.1:8025/api/v1/message/${m.ID}`)).json()).Text; }
  throw new Error("No email came");
}
const paper = (name, text) => { const f = new FormData(); f.set("file", new File([text], name, { type: "text/plain" })); return f; };

if (what === "first") {
  const email = `partner-${Date.now()}@example.test`;
  const site = await fetch(U + "/"), words = await site.text(); assert.ok(site.ok && words.includes("From the case bundle") && words.includes("Early version") && words.includes("noindex"), "the website is at the front door and still says that it is early");
  const plain = await fetch("http://localhost/login", { redirect: "manual" }); assert.ok(plain.status >= 300 && plain.headers.get("location").startsWith("https://"), "http goes to https");
  await ok("POST", "/auth/signup", { email }); const token = /#(\S+)/.exec(await mail(email))[1];
  await ok("POST", "/auth/signup/complete", { token, firm: "Test Chambers", name: "Test Partner", password: PASSWORD });
  const { secret } = await ok("POST", "/auth/two-step/setup"), done = await call("POST", "/auth/two-step", { code: code(secret) });
  assert.equal(done.status, 200, done.text); assert.match(done.set.join(), /Secure/i); assert.match(done.set.join(), /HttpOnly/i);
  const codes = done.json?.recoveryCodes; assert.ok(codes?.length, "recovery codes");
  const { id } = await ok("POST", "/matters", { title: "Kept case" }), doc = (await ok("POST", `/matters/${id}/documents`, paper("Notice.txt", "The notice was sent on 4 March 2025."))).id;
  const bad = await call("POST", `/matters/${id}/documents`, paper("bad.txt", String.raw`X5O!P%@AP[4\PZX54(P^)7CC)7}$EICAR` + "-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*")); assert.equal(bad.status, 400, "the harmless test virus is refused"); assert.match(bad.text, /malware/);
  // A visitor cannot make the app write down an address of their choice.
  await ok("GET", `/matters/${id}/documents/${doc}/file`, undefined, { "x-forwarded-for": "6.6.6.6" }).catch(() => {});
  await call("GET", `/matters/${id}/documents/${doc}/file`, undefined, { "x-forwarded-for": "6.6.6.6" });
  const seen = JSON.stringify(await ok("GET", "/activity")); assert.ok(!seen.includes("6.6.6.6"), "a forged address was believed");
  const ips = [...new Set([...seen.matchAll(/"ip":"([^"]+)"/g)].map((m) => m[1]))]; console.log("addresses in the activity log:", ips.join(", "));
  for (let i = 0; ; i++, await wait(500)) { const d = (await ok("GET", `/matters/${id}`)).documents.find((x) => x.id === doc); if (d.pages) break; assert.ok(i < 60, "the paper was never read"); }
  writeFileSync(SAVED, JSON.stringify({ email, id, doc, codes }));
} else {
  const p = JSON.parse(readFileSync(SAVED, "utf8")); await ok("POST", "/auth/login", { email: p.email, password: PASSWORD }); await ok("POST", "/auth/two-step", { code: p.codes.pop() }); writeFileSync(SAVED, JSON.stringify(p));
  if (what === "later") await ok("POST", "/matters", { title: "Case after the backup" });
  const titles = (await ok("GET", "/matters")), list = JSON.stringify(titles);
  assert.ok(list.includes("Kept case")); assert.equal(list.includes("Case after the backup"), what === "later" || what === "both", "cases after the backup");
  assert.equal((await call("GET", `/matters/${p.id}/documents/${p.doc}/file`)).text, "The notice was sent on 4 March 2025.");
  if (what === "reads") {
    const doc = (await ok("POST", `/matters/${p.id}/documents`, paper("Reply.txt", "The reply came on 9 March 2025."))).id;
    for (let i = 0; ; i++, await wait(500)) { const d = (await ok("GET", `/matters/${p.id}`)).documents.find((x) => x.id === doc); if (d.pages) break; assert.ok(i < 60, "a paper was not read after the file reader came back"); }
  }
}
console.log("ok:", what);
