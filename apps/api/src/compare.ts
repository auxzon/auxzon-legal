import { flat } from "./quotes";

/** Finds what differs between two papers, word for word and without AI. */
export interface Change { before: string; after: string; from: number; to: number; near: string }
interface Unit { text: string; key: string; page: number; words: number }
type Page = { n: number; text: string };

const NUMBER = /^[\s\-–—]*(page|പേജ്)?\s*\d{1,4}(\s*(of|\/)\s*\d{1,4})?[\s\-–—]*$/iu;
/** A full stop after these does not end a sentence: Rs., No., an initial, or the number of a clause. */
const SHORT = /^\W*(rs|nos?|dt|smt|sri|shri|adv|dr|mrs?|ms|st|vs?|re|sl|sd|[a-z](\.[a-z])*|\d+)\.$/i;
/** The text as sentences, each with the page it begins on. Line breaks do not count, nor does a page number at the top or bottom of a page. "1." may be the number of a clause, so it counts. */
export function sentences(pages: Page[]): Unit[] {
  const out: Unit[] = []; let now: string[] = [], page = 0;
  const end = () => { if (now.length) { const text = now.join(" "); out.push({ text, key: flat(text).out, page, words: now.length }); } now = []; };
  for (const p of pages) { const ls = p.text.split("\n"), first = ls.findIndex((l) => l.trim()), foot = ls.reduce((at, l, i) => (l.trim() ? i : at), -1); for (const [n, l] of ls.entries()) {
    if (!l.trim()) { if (now.length > 3) end(); continue; }
    const ws = l.trim().split(/\s+/); if ((n === first || n === foot) && NUMBER.test(l)) continue;
    for (const w of ws) { if (!now.length) page = p.n; now.push(w); if (now.length > 3 && /[.;:?!]["'”’)\]]*$/.test(w) && !SHORT.test(w)) end(); }
  } }
  end(); return out;
}

/** The longest run of pairs whose places rise on both sides. */
function rising(pairs: [number, number][]) {
  const last: number[] = [], prev: number[] = [];
  pairs.forEach(([, b], i) => { let lo = 0, hi = last.length; while (lo < hi) { const m = (lo + hi) >> 1; if (pairs[last[m]!]![1] < b) lo = m + 1; else hi = m; } prev[i] = lo ? last[lo - 1]! : -1; last[lo] = i; });
  const out: [number, number][] = []; for (let i = last.at(-1) ?? -1; i >= 0; i = prev[i]!) out.unshift(pairs[i]!); return out;
}

/** `same`: how much of both papers matches, from 0 to 1. A passage that was moved shows as taken out and added. */
export function differences(a: Page[], b: Page[]): { same: number; changes: Change[] } {
  const x = sentences(a), y = sentences(b), changes: Change[] = []; let kept = 0;
  const work: [number, number, number, number][] = [[0, x.length, 0, y.length]]; // a list and not recursion, so that no paper is too deep
  for (let r; (r = work.pop());) {
    let [i, I, j, J] = r;
    while (i < I && j < J && x[i]!.key === y[j]!.key) { kept += x[i]!.words + y[j]!.words; i++; j++; }
    while (i < I && j < J && x[I - 1]!.key === y[J - 1]!.key) { I--; J--; kept += x[I]!.words + y[J]!.words; }
    if (i === I && j === J) continue;
    const seen = (u: Unit[], s: number, e: number) => { const m = new Map<string, number>(); for (let n = s; n < e; n++) m.set(u[n]!.key, m.has(u[n]!.key) ? -1 : n); return m; };
    const p = seen(x, i, I), q = seen(y, j, J), both = rising([...p].flatMap(([k, n]) => { const o = q.get(k); return n >= 0 && o !== undefined && o >= 0 ? [[n, o] as [number, number]] : []; }));
    if (both.length) { const next: typeof work = []; let s = i, t = j; for (const [n, o] of both) { next.push([s, n + 1, t, o + 1]); s = n + 1; t = o + 1; } next.push([s, I, t, J]); work.push(...next.reverse()); continue; }
    const say = (u: Unit[], s: number, e: number) => u.slice(s, e).map((v) => v.text).join(" "), before = say(x, i, I), after = say(y, j, J);
    if (flat(before).out === flat(after).out) { kept += x.slice(i, I).reduce((n, u) => n + u.words, 0) + y.slice(j, J).reduce((n, u) => n + u.words, 0); continue; } // only split differently
    changes.push({ before, after, from: (x[i] && i < I ? x[i] : x[i - 1] ?? x[i])?.page ?? 1, to: (y[j] && j < J ? y[j] : y[j - 1] ?? y[j])?.page ?? 1, near: (y[j - 1] ?? x[i - 1])?.text.slice(-160) ?? "" });
  }
  const all = [...x, ...y].reduce((n, u) => n + u.words, 0);
  return { same: all ? kept / all : 1, changes };
}
