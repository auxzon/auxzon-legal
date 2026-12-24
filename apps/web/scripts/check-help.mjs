// The guides name buttons and pages. This stops the build when one of them is no longer on the screen.
import { existsSync, readdirSync, readFileSync } from "node:fs";
const files = ["app", "lib"].flatMap((d) => readdirSync(d, { recursive: true }).map((f) => `${d}/${f}`)).filter((f) => /\.tsx?$/.test(f) && !/(^|\/)help/.test(f));
const code = files.map((f) => readFileSync(f, "utf8")).join("\n").replace(/aria-label="[^"]*"/g, ""), help = readFileSync("lib/help.ts", "utf8").replace(/^\/\*\*.*$/m, ""), wrong = [];
const names = new Set([...help.matchAll(/\[\[([^\]]+)\]\]/g)].map((m) => m[1])), links = new Set([...help.matchAll(/\]\((\/[^)]*)\)/g)].map((m) => m[1])), slugs = new Set([...help.matchAll(/slug: "([^"]+)"/g)].map((m) => m[1]));
for (const n of names) if (!["\"", ">", "`", "}"].some((a) => ["\"", "<", "`", "{"].some((b) => code.includes(a + n + b)))) wrong.push(`“${n}” is not on any screen`);
for (const l of links) if (!existsSync(`app/(app)${l}/page.tsx`)) wrong.push(`${l} is not a page`);
for (const [, s] of help.slice(help.indexOf("const AT")).matchAll(/\/, "([a-z]+)"\]/g)) if (!slugs.has(s)) wrong.push(`there is no guide “${s}”`);
if (!names.size || !links.size || !slugs.size) wrong.push("the guides could not be read");
if (wrong.length) { console.error("Help is out of date:\n" + wrong.map((w) => "  " + w).join("\n")); process.exit(1); }
console.log(`Help matches the screens: ${slugs.size} guides, ${names.size} names, ${links.size} pages.`);
