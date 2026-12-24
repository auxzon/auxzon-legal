// The file reader as a service of its own. Uploaded files are opened here, in a container that has no network, no keys, no settings
// and no storage. The only way in is a socket that the API can open. It runs as root inside that container for one reason:
// each file is then opened as a user that has never been used before, so that one file can never look at the next. See deploy/compose.yml.
import { chmodSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { readOne } from "./reader-run";

const at = process.env.READER_SOCKET; if (!at) { console.error("READER_SOCKET is not set."); process.exit(1); }
const FIRST = 100_000, LAST = 2_000_000_000, MOST = 6;
let uid = FIRST + Math.floor(Math.random() * 1e9), busy = 0; // starts anywhere, so that a restart does not begin again with the same users
const s = createServer({ allowHalfOpen: true }, (c) => {
  c.on("error", () => {}); if (busy >= MOST) { c.destroy(); return; } // the API never sends this many, and tries again
  busy++; uid = uid >= LAST ? FIRST : uid + 1;
  readOne(c, c, uid).finally(() => { busy--; });
});
rmSync(at, { force: true });
process.umask(0o117); // the socket is for this user and the API's group only
s.listen(at, () => { chmodSync(at, 0o660); console.log("File reader ready"); });
for (const sig of ["SIGTERM", "SIGINT"] as const) process.on(sig, () => { s.close(() => process.exit(0)); setTimeout(() => process.exit(0), 8000).unref(); });
