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

const ODD = new RegExp(`[${Object.keys(SAME).join("")}]`, "g"), GONE = new RegExp(DROP.source, "g");
/** The same text without the places, many times faster. For counting words on a great many pages. */
export const smooth = (s: string) => s.replace(GONE, "").replace(ODD, (c) => SAME[c]!).normalize("NFD").toLowerCase().replace(/\s+/g, " ").trim();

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

const MONTHS = [["jan", "ജനുവരി"], ["feb", "ഫെബ്രുവരി"], ["mar", "മാർച്ച്"], ["apr", "ഏപ്രിൽ"], ["may", "മെയ്", "മേയ്"], ["jun", "ജൂൺ"], ["jul", "ജൂലൈ", "ജൂലായ്"], ["aug", "ഓഗസ്റ്റ്", "ആഗസ്റ്റ്", "ആഗസ്ത്"], ["sep", "സെപ്റ്റംബർ", "സെപ്തംബർ"], ["oct", "ഒക്ടോബർ"], ["nov", "നവംബർ"], ["dec", "ഡിസംബർ"]].map((l) => l.map((s) => flat(s).out));
/** Every full date written in figures, or with the month by name. Day first, as Indian courts write: 03.04.2027 is 3 April. */
export function datesIn(text: string) {
  const t = flat(text).out, out = new Set<string>(), put = (y: string, m: number, d: string) => {
    const s = `${y.length === 2 ? "20" + y : y}-${String(m).padStart(2, "0")}-${d.padStart(2, "0")}`, x = new Date(s + "T00:00:00Z"); if (!isNaN(+x) && x.toISOString().startsWith(s)) out.add(s);
  }, month = (w: string) => MONTHS.findIndex((l) => l.some((n) => w.startsWith(n))) + 1;
  for (const [, d, m, y] of t.matchAll(/(?<![\d./-])(\d{1,2}) ?[./-] ?(\d{1,2}) ?[./-] ?(\d{4}|\d{2})(?!\d)/g)) put(y!, Number(m), d!);
  for (const [, y, m, d] of t.matchAll(/(?<!\d)(\d{4})-(\d{2})-(\d{2})(?!\d)/g)) put(y!, Number(m), d!);
  for (const [, d, w, y] of t.matchAll(/(?<!\d)(\d{1,2})(?:st|nd|rd|th)?(?: day)?(?: of)?[ ,.-]*([\p{L}\p{M}]{3,})[ ,.'-]*(\d{4}|\d{2})(?!\d)/gu)) if (month(w!)) put(y!, month(w!), d!);
  for (const [, w, d, y] of t.matchAll(/(?<![\p{L}\p{M}])([\p{L}\p{M}]{3,})\.? ?(\d{1,2})(?:st|nd|rd|th)?,? (\d{4})(?!\d)/gu)) if (month(w!)) put(y!, month(w!), d!);
  // As written in Malayalam: the year, the month, then the day.
  for (const [, y, w, d] of t.matchAll(/(?<!\d)(\d{4}),? ?([\p{L}\p{M}]{3,}) ?(\d{1,2})(?!\d|[.:]\d)/gu)) if (month(w!)) put(y!, month(w!), d!);
  return out;
}
