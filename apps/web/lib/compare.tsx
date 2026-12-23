"use client";
export interface Row { id: string; k: string; text: string }
type Bit = [-1 | 0 | 1, string];
/** The words taken out (-1), kept (0) and added (1). */
export function words(a: string, b: string): Bit[] {
  const x = a.match(/\S+\s*|\s+/g) ?? [], y = b.match(/\S+\s*|\s+/g) ?? [], out: Bit[] = [], put = (t: Bit[0], s: string) => { if (s) { const l = out.at(-1); if (l && l[0] === t) l[1] += s; else out.push([t, s]); } };
  if (x.length * y.length > 4e6) return [[-1, a], [1, b]]; // too long to line up word by word
  const w = y.length + 1, t = new Uint16Array((x.length + 1) * w);
  for (let i = x.length - 1; i >= 0; i--) for (let j = y.length - 1; j >= 0; j--) t[i * w + j] = x[i] === y[j] ? t[(i + 1) * w + j + 1]! + 1 : Math.max(t[(i + 1) * w + j]!, t[i * w + j + 1]!);
  let i = 0, j = 0;
  while (i < x.length && j < y.length) if (x[i] === y[j]) { put(0, x[i++]!); j++; } else if (t[(i + 1) * w + j]! >= t[i * w + j + 1]!) put(-1, x[i++]!); else put(1, y[j++]!);
  put(-1, x.slice(i).join("")); put(1, y.slice(j).join(""));
  const kept = out.reduce((n, [t, s]) => n + (t ? 0 : s.length), 0);
  return a !== b && kept < 0.4 * Math.max(a.length, b.length) ? [[-1, a + " "], [1, b]] : out; // mostly rewritten: easier to read whole
}
/** Two versions side by side as one text. Paragraphs are matched by their id, so moving one does not make it look new. */
export function Compare({ from, to }: { from: Row[]; to: Row[] }) {
  const old = new Map(from.map((l) => [l.id, l])), now = new Set(to.map((l) => l.id)), out: { l: Row; bits: Bit[] }[] = [], gone = (l: Row) => out.push({ l, bits: [[-1, l.text]] });
  let at = 0; const flush = () => { while (at < from.length && !now.has(from[at]!.id)) gone(from[at++]!); };
  for (const l of to) { flush(); const o = old.get(l.id); out.push({ l, bits: o ? words(o.text, l.text) : [[1, l.text]] }); if (o) { const i = from.indexOf(o); if (i >= at) { for (; at < i; at++) if (!now.has(from[at]!.id)) gone(from[at]!); at = i + 1; } } }
  for (; at < from.length; at++) if (!now.has(from[at]!.id)) gone(from[at]!);
  const same = out.every((o) => o.bits.every(([t]) => !t));
  return <div className="sheetish">{same && <p className="note plain">The words are the same in both. Only the order, kinds of line or sources differ, if anything.</p>}{out.map(({ l, bits }, i) => <p key={i} className={`ln k-${l.k}`}>{bits.map(([t, s], j) => (t ? (t > 0 ? <ins key={j}>{s}</ins> : <del key={j}>{s}</del>) : <span key={j}>{s}</span>))}</p>)}</div>;
}
