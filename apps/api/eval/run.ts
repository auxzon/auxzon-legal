import { readFileSync } from "node:fs";
import { join } from "node:path";
import { claude } from "../src/ai";
import { askPrompt, Paper, parseAnswer } from "../src/analysis";
import type { Config } from "../src/config";
import { faults, QUESTIONS } from "./questions";

// Asks the real AI the fixed questions. It needs a key and costs money. It uses the invented case only, and no database.
const { ANTHROPIC_API_KEY, AI_MODEL } = process.env;
if (!ANTHROPIC_API_KEY || !AI_MODEL) { console.error("Set ANTHROPIC_API_KEY and AI_MODEL in .env first."); process.exit(1); }
const sample = new Function(readFileSync(join(__dirname, "../../../../prototype/sample.js"), "utf8") + ";return SAMPLE")();
const papers: Paper[] = sample.docs.map((d: any) => ({ id: d.id, title: d.title, restricted: !!d.priv, pages: d.pages.map((text: string, i: number) => ({ n: i + 1, text })) }));
const matter = { title: sample.matter.title, case_number: sample.matter.number, court: sample.matter.court, side: sample.matter.side, about: sample.matter.about };
const ai = claude({ ANTHROPIC_API_KEY, AI_MODEL } as Config);

(async () => {
  const left = QUESTIONS.map((a, i) => ({ a, i })), out: string[] = []; let bad = 0, tokensIn = 0, tokensOut = 0;
  await Promise.all([1, 2, 3].map(async () => { for (let x; (x = left.shift()); ) {
    let wrong: string[], said = "";
    try { const r = await ai.write(askPrompt(matter, papers, x.a.q, false), AbortSignal.timeout(300_000)), lines = parseAnswer(r.text, papers); tokensIn += r.tokensIn; tokensOut += r.tokensOut; said = lines.map((l) => `     ${l.kind}: ${l.text}`).join("\n"); wrong = faults(x.a, lines, papers); }
    catch (e: any) { wrong = [e.message]; }
    if (wrong.length) bad++;
    out[x.i] = `${wrong.length ? "FAIL" : "ok  "} ${x.a.q}\n${said}${wrong.map((w) => `\n   ! ${w}`).join("")}`;
  } }));
  console.log(out.join("\n") + `\n\n${QUESTIONS.length - bad} of ${QUESTIONS.length} passed. ${tokensIn} tokens in, ${tokensOut} out. Read the answers too: these checks cannot see every mistake.`);
  process.exit(bad ? 1 : 0);
})();
