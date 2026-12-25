import { flat, smooth } from "./quotes";

/** Search over pages held in memory. There is no index on disk, since one would be a readable copy of encrypted papers. */
export interface Page { doc: string; n: number; text: string }
const WORDS = /[\p{L}\p{M}\p{N}]+(?:[.,/-]\p{N}+)*/gu, LETTER = /[\p{L}\p{M}\p{N}]/u;
const COMMON = new Set("a an and are as at be by did do does for from had has have he her his how i in is it me my of on or our she so that the their them they this to us was we were what when where which who whom why will with you your".split(" "));

export const words = (s: string) => [...new Set(flat(s).out.match(WORDS) ?? [])];
/** Places where a word begins. Malayalam joins words together, so there a longer word may also stand inside another. */
function places(t: string, w: string, most = 50) {
  const inside = w.length >= 4 && /[^\x00-\x7f]/.test(w), out: number[] = [];
  for (let i = t.indexOf(w); i >= 0 && out.length < most; i = t.indexOf(w, i + w.length)) if (inside || !LETTER.test(t[i - 1] ?? "")) out.push(i);
  return out;
}

/** Counts words page by page, and keeps the counts and not the text, so that a large library can be ranked a few files at a time. */
export class Tally<P> {
  private use: string[]; private rows: { page: P; size: number; hits: number[] }[] = [];
  constructor(terms: string[]) { const all = words(terms.join(" ")), list = all.filter((w) => !COMMON.has(w) && (w.length > 1 || LETTER.test(w))); this.use = list.length ? list : all; }
  add(page: P, text: string) { const t = smooth(text); this.rows.push({ page, size: t.length, hits: this.use.map((w) => places(t, w).length) }); }
  /** Best first. Rare words count for more, and long pages for less. */
  ranked(): { page: P; score: number }[] {
    const all = this.rows.length, mean = this.rows.reduce((n, r) => n + r.size, 0) / (all || 1) || 1;
    const rare = this.use.map((_, w) => { const df = this.rows.reduce((n, r) => n + Number(r.hits[w]! > 0), 0); return Math.log(1 + (all - df + 0.5) / (df + 0.5)); });
    return this.rows.map(({ page, size, hits }) => ({ page, score: hits.reduce((n, h, w) => (h ? n + (rare[w]! * h * 2.2) / (h + 1.2 * (0.25 + (0.75 * size) / mean)) : n), 0) })).filter((r) => r.score > 0).sort((a, b) => b.score - a.score);
  }
}
export function rank<P extends Page>(pages: P[], terms: string[]): { page: P; score: number }[] { const t = new Tally<P>(terms); for (const p of pages) t.add(p, p.text); return t.ranked(); }

export interface Hit { doc: string; n: number; before: string; hit: string; after: string }
/** For a person searching: pages holding every word, with a little of the text around the first match. */
export function search(pages: Page[], query: string, most = 50): { hits: Hit[]; total: number } {
  const need = words(query); if (!need.length) return { hits: [], total: 0 };
  const phrase = flat(query).out.trim();
  const found = pages.flatMap((page) => {
    const quick = smooth(page.text); if (need.some((w) => !places(quick, w, 1).length)) return [];
    const f = flat(page.text), at = need.map((w) => [places(f.out, w, 1)[0] ?? -1, w.length] as const);
    if (at.some(([i]) => i < 0)) return [];
    const whole = places(f.out, phrase, 1)[0], [i, len] = whole !== undefined ? [whole, phrase.length] : at.reduce((a, b) => (b[1] > a[1] ? b : a));
    return [{ page, exact: whole !== undefined, from: f.at[i]!, to: f.at[i + len - 1]! + 1 }];
  });
  found.sort((a, b) => Number(b.exact) - Number(a.exact)); // a stable sort, so papers otherwise stay in their own order
  const tidy = (s: string) => s.replace(/\s+/g, " ");
  return { total: found.length, hits: found.slice(0, most).map(({ page: { doc, n, text }, from, to }) => {
    const a = Math.max(0, from - 90), b = Math.min(text.length, to + 130);
    return { doc, n, before: (a ? "…" : "") + tidy(text.slice(a, from)).replace(a ? /^\S*\s/ : /^/, ""), hit: tidy(text.slice(from, to)), after: tidy(text.slice(to, b)).replace(b < text.length ? /\s\S*$/ : /$/, "") + (b < text.length ? "…" : "") };
  }) };
}
