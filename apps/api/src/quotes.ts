/** Quote checking. A source counts only if its words are really on the page it names. */

const DROP = /[\u200b-\u200d\u2060\ufeff\u00ad]/;
const SAME: Record<string, string> = { "“": '"', "”": '"', "„": '"', "‘": "'", "’": "'", "–": "-", "—": "-", "‐": "-", "‑": "-",
  // Malayalam chillu letters can be typed in two ways that look the same.
  "ൺ": "ണ്", "ൻ": "ന്", "ർ": "ര്", "ൽ": "ല്", "ൾ": "ള്", "ൿ": "ക്" };
const WORD = /[\p{L}\p{M}\p{N}]/u, DIGIT = /\d/;
const SHORTEST = 8;

/** Text without differences that do not matter (spaces, quote marks, capitals), and where each letter came from. */
export function flat(s: string) {
  let out = "", gap = false; const at: number[] = [];
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]!;
    if (DROP.test(ch)) continue;
    if (/\s/.test(ch)) { gap = out.length > 0; continue; }
    if (gap) { out += " "; at.push(i - 1); gap = false; }
    for (const c of (SAME[ch] ?? ch.normalize("NFD")).toLowerCase()) { out += c; for (let k = 0; k < c.length; k++) at.push(i); }
  }
  return { out, at };
}

/** Where the quote stands on the page, or null. Half a word or half a number does not count: “5,00,000” is not in “15,00,000”. */
export function find(page: string, quote: string): [number, number] | null {
  const q = flat(quote).out; if (q.length < SHORTEST) return null;
  const f = flat(page), t = f.out, first = q[0]!, last = q.at(-1)!;
  for (let i = t.indexOf(q); i >= 0; i = t.indexOf(q, i + 1)) {
    const e = i + q.length, before = t[i - 1] ?? "", after = t[e] ?? "";
    if (WORD.test(first) && WORD.test(before) || WORD.test(last) && WORD.test(after)) continue;
    if (DIGIT.test(first) && /[.,]/.test(before) && DIGIT.test(t[i - 2] ?? "") || DIGIT.test(last) && /[.,]/.test(after) && DIGIT.test(t[e + 1] ?? "")) continue;
    return [f.at[i]!, f.at[e - 1]! + 1];
  }
  return null;
}

/** The day and year both appear on the page in figures. Only a hint: a date written in words is not seen. */
export function dateOn(page: string, date: string) {
  const [y, , d] = date.split("-"), nums = new Set((page.match(/\d+/g) ?? []).map((n) => n.replace(/^0+(?=\d)/, "")));
  return nums.has(String(Number(d))) && (nums.has(y!) || nums.has(String(Number(y!.slice(2)))));
}
