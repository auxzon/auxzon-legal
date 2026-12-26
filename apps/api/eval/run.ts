import { claude } from "../src/ai";
import { notesPrompt, parseNotes, askPrompt, checkPrompt, draftPrompt, lawPrompt, orderPrompt, Paper, parseAnswer, parseCheck, parseDraft, parseLaw, parseOrder, parseReview, parseStrategy, parseUpdate, reviewPrompt, strategyPrompt, updatePrompt } from "../src/analysis";
import type { Config } from "../src/config";
import { ASIDE, LABEL, OUTLINE } from "../src/outlines";
import { SAMPLE as sample } from "../src/sample-case";
import { draftFaults, faults, orderFaults, ORDERS, paperFaults, PAPERS, strategyFaults, QUESTIONS, sampleFacts, UPDATE, updateFaults, BOOKS, LAW_QUESTIONS, lawFaults, BAD_DRAFT, checkFaults, OTHER_DRAFTS, otherFaults, TALK, notesFaults, TO_TRANSLATE, translateFaults } from "./questions";
import { parseTranslation, TONGUE, translatePrompt } from "../src/translate";

// Asks the real AI the fixed questions, has it read a few invented orders and write two messages to a client, has it summarise two papers and review the clauses of two, work out a strategy, has it check a draft with mistakes put into it, and has it draft a written statement, an opinion and an agreement. It needs a key and costs money. It uses the invented case only, and no database.
const { ANTHROPIC_API_KEY, AI_MODEL } = process.env;
if (!ANTHROPIC_API_KEY || !AI_MODEL) { console.error("Set ANTHROPIC_API_KEY and AI_MODEL in .env first."); process.exit(1); }
const papers: Paper[] = sample.docs.map((d: any) => ({ id: d.id, title: d.title, restricted: !!d.priv, pages: d.pages.map((text: string, i: number) => ({ n: i + 1, text })) }));
const matter = { title: sample.matter.title, case_number: sample.matter.number, court: sample.matter.court, side: sample.matter.side, about: sample.matter.about };
const ai = claude({ ANTHROPIC_API_KEY, AI_MODEL } as Config);

(async () => {
  const left = QUESTIONS.map((a, i) => ({ a, i })), out: string[] = []; let bad = 0, tokensIn = 0, tokensOut = 0;
  const draft = (async () => {
    const facts = sampleFacts(sample), plaint = [papers[0]!];
    try { const r = await ai.write(draftPrompt(matter, LABEL.written_statement, OUTLINE.written_statement, facts, plaint, ""), AbortSignal.timeout(900_000)), lines = parseDraft(r.text, facts, plaint); tokensIn += r.tokensIn; tokensOut += r.tokensOut; return { lines, wrong: [...draftFaults(lines, papers), ...(r.cut ? ["cut short"] : [])] }; }
    catch (e: any) { return { lines: [], wrong: [e.message as string] }; }
  })();
  await Promise.all([1, 2, 3].map(async () => { for (let x; (x = left.shift()); ) {
    let wrong: string[], said = "";
    try { const r = await ai.write(askPrompt(matter, papers, x.a.q, false), AbortSignal.timeout(300_000)), lines = parseAnswer(r.text, papers); tokensIn += r.tokensIn; tokensOut += r.tokensOut; said = lines.map((l) => `     ${l.kind}: ${l.text}`).join("\n"); wrong = faults(x.a, lines, papers); }
    catch (e: any) { wrong = [e.message]; }
    if (wrong.length) bad++;
    out[x.i] = `${wrong.length ? "FAIL" : "ok  "} ${x.a.q}\n${said}${wrong.map((w) => `\n   ! ${w}`).join("")}`;
  } }));
  const orders = await Promise.all(ORDERS.map(async (c) => {
    const paper: Paper = { id: "D1", title: c.title, restricted: false, pages: c.pages.map((text, i) => ({ n: i + 1, text })) };
    let wrong: string[], said = "";
    try { const r = await ai.write(orderPrompt(paper), AbortSignal.timeout(300_000)), lines = parseOrder(r.text, paper); tokensIn += r.tokensIn; tokensOut += r.tokensOut; said = lines.map((l) => `     ${l.k}: ${[l.date, l.purpose, l.who, l.text].filter(Boolean).join(" | ")}`).join("\n"); wrong = orderFaults(c, lines, paper); }
    catch (e: any) { wrong = [e.message]; }
    if (wrong.length) bad++;
    return `${wrong.length ? "FAIL" : "ok  "} Order: ${c.title}\n${said}${wrong.map((w) => `\n   ! ${w}`).join("")}`;
  }));
  const updates = await Promise.all((["en", "ml"] as const).map(async (lang) => {
    let wrong: string[], said = "";
    try { const r = await ai.write(updatePrompt({ matter, ...UPDATE, lang }), AbortSignal.timeout(300_000)); tokensIn += r.tokensIn; tokensOut += r.tokensOut; said = parseUpdate(r.text); wrong = updateFaults(said, lang); }
    catch (e: any) { wrong = [e.message]; }
    if (wrong.length) bad++;
    return `${wrong.length ? "FAIL" : "ok  "} Message to a client, ${lang === "ml" ? "Malayalam" : "English"}\n     ${said.replace(/\n+/g, "\n     ")}${wrong.map((w) => `\n   ! ${w}`).join("")}`;
  }));
  const reviews = await Promise.all(PAPERS.map(async (c) => {
    const paper = { ...papers.find((p) => p.id === c.doc)! }; let wrong: string[], said = "";
    try { const r = await ai.write(reviewPrompt(c.kind, matter, paper, 1, 1), AbortSignal.timeout(300_000)), lines = parseReview(c.kind, r.text, paper); tokensIn += r.tokensIn; tokensOut += r.tokensOut; said = lines.map((l) => `     ${l.k}: ${[l.level, l.title, l.text, l.ask].filter(Boolean).join(" | ")}`).join("\n"); wrong = paperFaults(c, lines, paper); }
    catch (e: any) { wrong = [e.message]; }
    if (wrong.length) bad++;
    return `${wrong.length ? "FAIL" : "ok  "} ${c.kind === "summary" ? "Summary" : "Clause review"}: ${paper.title}\n${said}${wrong.map((w) => `\n   ! ${w}`).join("")}`;
  }));
  const strategy = await (async () => { let wrong: string[], said = "";
    try { const r = await ai.write(strategyPrompt(matter, papers, [], []), AbortSignal.timeout(600_000)), found = parseStrategy(r.text, papers); tokensIn += r.tokensIn; tokensOut += r.tokensOut; said = found.map((f) => `     ${f.body.type}: ${[f.body.role, f.body.title, f.body.text, f.body.reply].filter(Boolean).join(" | ")}`).join("\n"); wrong = [...strategyFaults(found, papers), ...(r.cut ? ["cut short"] : [])]; }
    catch (e: any) { wrong = [e.message]; }
    if (wrong.length) bad++; return `${wrong.length ? "FAIL" : "ok  "} Strategy\n${said}${wrong.map((w) => `\n   ! ${w}`).join("")}`; })();
  const law = await Promise.all(LAW_QUESTIONS.map(async (x) => { let wrong: string[], said = "";
    try { const r = await ai.write(lawPrompt(BOOKS, x.q, false), AbortSignal.timeout(300_000)), lines = parseLaw(r.text, BOOKS); tokensIn += r.tokensIn; tokensOut += r.tokensOut; said = lines.map((l) => `     ${l.kind}: ${l.text}${l.sources.length ? ` [${l.sources.map((s) => `${s.doc} p.${s.page}`).join(", ")}]` : ""}`).join("\n"); wrong = [...lawFaults(x, lines), ...(r.cut ? ["cut short"] : [])]; }
    catch (e: any) { wrong = [e.message]; }
    if (wrong.length) bad++; return `${wrong.length ? "FAIL" : "ok  "} Law: ${x.q}\n${said}${wrong.map((w) => `\n   ! ${w}`).join("")}`; }));
  const check = await (async () => { let wrong: string[], said = ""; const answers = [{ ...papers[0]!, id: "D2" }], facts = sampleFacts(sample);
    try { const r = await ai.write(checkPrompt(matter, LABEL[BAD_DRAFT.as], OUTLINE[BAD_DRAFT.as], BAD_DRAFT.paper, facts, answers), AbortSignal.timeout(600_000)), lines = parseCheck(r.text, BAD_DRAFT.paper, facts, answers); tokensIn += r.tokensIn; tokensOut += r.tokensOut; said = lines.map((l) => `     ${l.k}: ${[l.type, l.level, l.title, l.text, l.ask].filter(Boolean).join(" | ")}`).join("\n"); wrong = [...checkFaults(lines), ...(r.cut ? ["cut short"] : [])]; }
    catch (e: any) { wrong = [e.message]; }
    if (wrong.length) bad++; return `${wrong.length ? "FAIL" : "ok  "} Check of a draft\n${said}${wrong.map((w) => `\n   ! ${w}`).join("")}`; })();
  const others = await Promise.all(OTHER_DRAFTS.map(async (x) => { let wrong: string[], said = ""; const facts = x.kind === "agreement" ? [] : sampleFacts(sample);
    try { const r = await ai.write(draftPrompt(x.kind === "agreement" ? { ...matter, title: "Suma Devi K.R.", case_number: "", court: "", side: "The owner", about: "" } : matter, LABEL[x.kind], OUTLINE[x.kind], facts, [], x.note, ASIDE[x.kind]), AbortSignal.timeout(600_000)), lines = parseDraft(r.text, facts, []); tokensIn += r.tokensIn; tokensOut += r.tokensOut; said = lines.map((l) => `     ${l.k}: ${l.text}`).join("\n"); wrong = [...otherFaults(x, lines), ...(r.cut ? ["cut short"] : [])]; }
    catch (e: any) { wrong = [e.message]; }
    if (wrong.length) bad++; return `${wrong.length ? "FAIL" : "ok  "} ${LABEL[x.kind]}\n${said}${wrong.map((w) => `\n   ! ${w}`).join("")}`; }));
  const talk = await (async () => { let wrong: string[], said = "";
    try { const r = await ai.write(notesPrompt({ matter: { title: "Raghavan v. Anil", case_number: "", court: "", side: "The landlord", about: "" }, ...TALK }), AbortSignal.timeout(300_000)), lines = parseNotes(r.text); tokensIn += r.tokensIn; tokensOut += r.tokensOut; said = lines.map((l) => `     ${l.k}: ${l.text} [${l.quote}]`).join("\n"); wrong = [...notesFaults(lines), ...(r.cut ? ["cut short"] : [])]; }
    catch (e: any) { wrong = [e.message]; }
    if (wrong.length) bad++; return `${wrong.length ? "FAIL" : "ok  "} Notes of a talk with a client\n${said}${wrong.map((w) => `\n   ! ${w}`).join("")}`; })();
  const turned = await Promise.all(TO_TRANSLATE.map(async (x) => { let wrong: string[], said = "";
    try { const r = await ai.write(translatePrompt(x), AbortSignal.timeout(300_000)), made = parseTranslation(r.text); tokensIn += r.tokensIn; tokensOut += r.tokensOut; said = made ?? r.text; wrong = [...translateFaults(x, made), ...(r.cut ? ["cut short"] : [])]; }
    catch (e: any) { wrong = [e.message]; }
    if (wrong.length) bad++; return `${wrong.length ? "FAIL" : "ok  "} Translation into ${TONGUE[x.to]}\n${said.replace(/^/gm, "     ")}${wrong.map((w) => `\n   ! ${w}`).join("")}`; }));
  const d = await draft, total = QUESTIONS.length + ORDERS.length + PAPERS.length + LAW_QUESTIONS.length + OTHER_DRAFTS.length + TO_TRANSLATE.length + 6;
  console.log([...out, ...orders, ...updates, ...reviews, strategy, ...law, check, talk, ...turned, ...others].join("\n") + `\n\n${d.wrong.length ? "FAIL" : "ok  "} Written statement\n${d.lines.map((l) => `     ${l.k}: ${l.text}${l.sources.length ? ` [${l.sources.map((s) => `${s.doc} p.${s.page}`).join(", ")}]` : ""}`).join("\n")}${d.wrong.map((w) => `\n   ! ${w}`).join("")}`);
  if (d.wrong.length) bad++;
  console.log(`\n${total - bad} of ${total} passed. ${tokensIn} tokens in, ${tokensOut} out. Read the answers too: these checks cannot see every mistake.`);
  process.exitCode = bad ? 1 : 0;
})();
