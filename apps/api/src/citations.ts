import { sha256 } from "./crypto";

/** Finds the judgments a text names. It knows how Indian reports are usually cited, and can miss one written another way. */
const YEAR = "[(\\[]?(?:1[89]|20)\\d\\d[)\\]]?", SUPP = "(?:Supp\\.?\\s*)?", VOLUME = "(?:\\(?\\d{1,3}\\)?\\s*)?", COURT = "(?:\\(?[A-Z][A-Za-z.&]{0,14}(?:\\)\\s*|\\s+)){0,4}";
const dotted = (s: string) => [...s].join("\\.?\\s?") + "\\.?";
const REPORTER = `(?:SCC\\s?On\\s?Line|LiveLaw|INSC|Cri\\.?\\s?L\\.?\\s?J\\.?|Crl\\.?\\s?L\\.?\\s?J\\.?|SCALE|Scale|Comp\\.?\\s?Cas\\.?|${["AIR", "SCC", "SCR", "SCJ", "KLT", "KHC", "KLJ", "KLW", "ILR", "MLJ", "CTC", "DLT", "SLT", "ALD", "ALT", "ACJ", "RCR", "ITR", "JT"].map(dotted).join("|")})`;
const REPORTED = new RegExp([
  `(?<![A-Za-z])${REPORTER}\\s*${YEAR}[\\s,]*${VOLUME}${SUPP}${COURT}\\d{1,6}`,                       // AIR 1973 SC 1461, ILR 2005 (1) Kerala 23
  `(?<!\\d)${YEAR}[\\s,]*${SUPP}${VOLUME}${SUPP}${REPORTER}\\s*${COURT}\\d{1,6}`,                      // (1973) 4 SCC 225, 2019 (3) KLT 456, 2020 SCC OnLine Ker 123
  "(?<!\\d)(?:19|20)\\d\\d:[A-Z]{2,5}(?:-[A-Z]{2,5})?:\\d{1,6}(?:-[A-Z]{1,3})?",                        // 2022:KER:12345
  "MANU/[A-Z]{2,4}/\\d{1,5}/\\d{4}",
].join("|"), "g");
export const reported = (text: string) => text.search(REPORTED) >= 0;

const NAMED = /^[A-Z][\p{L}\p{M}\d.'’&/-]*$/u, JOIN = /^(of|and|the|for|&|@|alias)$/i, OPENING = /^(in|see|also|as|the|per|and|but|vide|cf\.?|following|relying|on|under|while|since|because|hence|thus|therefore|moreover|further|for|of|&|@)$/i, SHORT = /^(?:\p{L}\.?){1,3}$|^(?:Ltd|Pvt|Smt|Shri|Sri|Dr|Mrs|Mr|Ms|M\/s|Co|Corpn|Corp|Govt|Anr|Ors|Bros|Asst|Commr|Dist|No|St)\.$/u;
/** "Kesavananda Bharati v. State of Kerala": the capitalised words on both sides of the v. */
function names(text: string) {
  const words = [...text.matchAll(/\S+/g)].map((m) => ({ w: m[0], at: m.index })), out: [number, number][] = [];
  words.forEach((v, i) => {
    if (!/^(v|vs|V|VS|Vs)\.?$|^versus$/i.test(v.w)) return;
    let a = i, b = i;
    for (let n = i - 1; n >= Math.max(0, i - 10); n--) { const w = words[n]!.w, bare = w.replace(/^["“‘([]+/, ""); if (/[;:)\]”"]$/.test(w) || (/[.]$/.test(w) && !SHORT.test(bare)) || !(NAMED.test(bare.replace(/,$/, "")) || JOIN.test(bare))) break; a = n; if (bare !== w) break; }
    while (a < i && OPENING.test(words[a]!.w)) a++;
    for (let n = i + 1; n <= Math.min(words.length - 1, i + 10); n++) { const w = words[n]!.w, bare = w.replace(/["”’)\],;:]+$/, ""); if (!NAMED.test(bare) && !JOIN.test(bare)) break; b = n; if (bare !== w || (/\.$/.test(bare) && !SHORT.test(bare))) break; }
    while (b > i && JOIN.test(words[b]!.w)) b--;
    if (a === i || b === i) return;
    const end = words[b]!, lead = words[a]!.w.length - words[a]!.w.replace(/^["“‘([]+/, "").length; let last = end.w.replace(/["”’)\],;:]+$/, ""); if (!SHORT.test(last)) last = last.replace(/\.$/, "");
    out.push([words[a]!.at + lead, end.at + last.length]);
  });
  return out;
}
export const plain = (s: string) => s.toLowerCase().replace(/\b(versus|vs)\b/g, "v").replace(/[^\p{L}\p{M}\p{N}]/gu, "");

/** `own` is the title of the case itself, which is not a citation. */
export function cited(line: { k: string; text: string }, own: string): string[] {
  if (line.k === "gap") return [];
  const t = line.text, self = names(own).map(([a, b]) => plain(own.slice(a, b))), found: [number, number][] = [];
  const people = line.k === "para" || line.k === "plain" ? names(t).filter(([a, b]) => { const n = plain(t.slice(a, b)); return !self.some((x) => x.includes(n) || n.includes(x)); }) : [];
  let after = false;
  for (const [a, b, isName] of [...people.map(([a, b]) => [a, b, true] as const), ...[...t.matchAll(REPORTED)].map((m) => [m.index, m.index + m[0].length, false] as const)].sort((x, y) => x[0] - y[0])) {
    const last = found.at(-1), gap = last ? t.slice(last[1], a) : "";
    // The report belongs to the name before it, and "=" or ":" joins two reports of one judgment.
    if (last && !isName && (a < last[1] || (after ? /^[\s,;:]*(?:reported\s+(?:in|at|as)\s+)?[(\[]?$/ : /^\s*[:=]\s*$/).test(gap))) last[1] = Math.max(last[1], b); else found.push([a, b]);
    after = isName;
  }
  const seen = new Set<string>();
  return found.map(([a, b]) => { const s = t.slice(a, b).replace(/\s+/g, " "); return /^[)\]]/.test(t.slice(b)) && s.split(/[(\[]/).length > s.split(/[)\]]/).length ? s + t[b] : s; }).filter((s) => { const k = plain(s); return !seen.has(k) && !!seen.add(k); });
}

export interface Verified { cite: string; on: string; source: string; by: string; at: Date }
export interface Cited { line: string; text: string; state: "none" | "changed" | "verified"; by?: string; at?: Date; source?: string }
/** A check covers the paragraph as the advocate read it. Any change to it makes the judgment unverified again. */
export const print = (text: string) => sha256(text);
export const same = (a: string, b: string) => plain(a) === plain(b);
/** `checks` has the oldest first. */
export function standing(lines: { id: string; k: string; text: string }[], own: string, checks: Verified[]): Cited[] {
  return lines.flatMap((l) => cited(l, own).map((text): Cited => {
    const mine = checks.filter((c) => same(c.cite, text)), c = mine.filter((c) => c.on === print(l.text)).at(-1);
    return c ? { line: l.id, text, state: "verified", by: c.by, at: c.at, source: c.source } : { line: l.id, text, state: mine.length ? "changed" : "none" };
  }));
}
export const cites = (list: Cited[], line: string) => list.filter((c) => c.line === line).map((c) => (c.state === "verified" ? `Judgment: ${c.text}. Verified by ${c.by}, read in: ${c.source}` : `Judgment: ${c.text}. NOT VERIFIED`));

/** Does the firm's library hold this judgment? It says only that. Whether the judgment supports the point is for an advocate to read.
    `same`: the same report. `name`: the same names, and no report to compare. `differs`: the same names, another report. `other`: the same report, under other names. */
export type Match = "same" | "name" | "differs" | "other";
const reports = (text: string) => [...text.matchAll(REPORTED)].map((m) => plain(m[0]));
function sides(text: string) { const [n] = names(text); if (!n) return null; const [a, b] = text.slice(...n).split(/\s(?:v|vs|versus)\.?\s/i).map((s) => plain(s.replace(/\b(and|&)\s+(others?|another|ors|anr)\b\.?/gi, ""))); return a && b ? [a, b] as const : null; }
const near = (a: string, b: string) => Math.min(a.length, b.length) >= 4 ? a.includes(b) || b.includes(a) : a === b;
export function inLibrary<T extends { title: string; citation: string }>(cite: string, items: T[]): { state: Match; item: T } | null {
  const mine = reports(cite), who = sides(cite); let best: { state: Match; item: T } | null = null; const order: Match[] = ["same", "other", "name", "differs"];
  for (const item of items) {
    const has = reports(item.citation), its = sides(item.title), hit = mine.some((r) => has.includes(r)), named = !!who && !!its && near(who[0], its[0]) && near(who[1], its[1]);
    const state: Match | null = hit ? (!who || !its || named ? "same" : "other") : named ? (mine.length && has.length ? "differs" : "name") : null;
    if (state && (!best || order.indexOf(state) < order.indexOf(best.state))) best = { state, item };
  }
  return best;
}
/** Words that a paragraph gives as a quotation. Short ones are usually a name or a term. */
export const quoted = (text: string) => [...text.matchAll(/[“"]([^“”"]{20,1000})[”"]/g)].map((m) => m[1]!.trim());
