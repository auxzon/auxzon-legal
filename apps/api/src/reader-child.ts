// Opens files that people upload. They may be damaged or hostile, so this runs as a separate process with no settings,
// no keys, no database and no read access outside its own code. See reader.ts.
import { createCanvas, loadImage } from "@napi-rs/canvas";
import { strFromU8, unzipSync } from "fflate";
import { writeSync } from "node:fs";
import { dirname } from "node:path";

export type How = "file" | "scan" | "font";
export interface PageText { text: string; how: How }
export type Task = { op: "text" | "picture" | "look"; mime: string; page: number };
/** A message that is safe and useful to show the person who added the file. */
class Tell extends Error {}

const MAX_PAGES = 1500, MAX_PIXELS = 64e6, LONG_EDGE = 2200;
const WORD = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

/**
 * Old Malayalam fonts (ML-TT and similar) keep Malayalam shapes in the places of English letters and accents, so the file's
 * text looks like "tIcf sslt¡mSXn". Broken PDF fonts give private or control characters. Neither can be used as text.
 */
export function wrongLetters(t: string) {
  const all = t.replace(/\s/g, "");
  const odd = all.match(/[\u0000-\u001f\u0080-\u00a6\u00a8\u00aa\u00ac\u00ad\u00af\u00b4-\u00b6\u00b8\u00b9\u00bf-\u00ff\ue000-\uf8ff\ufffd]/g);
  return all.length > 0 && (odd?.length ?? 0) / all.length > 0.02;
}

async function openPdf(data: Uint8Array) {
  const pdfjs: typeof import("pdfjs-dist") = require("pdfjs-dist/legacy/build/pdf.mjs");
  const at = dirname(require.resolve("pdfjs-dist/package.json")).replaceAll("\\", "/"); // it takes only forward slashes, on Windows too
  try {
    const doc = await pdfjs.getDocument({ data: new Uint8Array(data), maxImageSize: MAX_PIXELS, stopAtErrors: false, verbosity: 0, useSystemFonts: true, standardFontDataUrl: `${at}/standard_fonts/`, cMapUrl: `${at}/cmaps/`, wasmUrl: `${at}/wasm/` }).promise;
    if (doc.numPages > MAX_PAGES) throw new Tell(`This file has ${doc.numPages} pages. The limit is ${MAX_PAGES}. Split it and add the parts.`);
    return { doc, pdfjs };
  } catch (e: any) {
    if (e instanceof Tell) throw e;
    if (e?.name === "PasswordException") throw new Tell("This PDF has a password. Save a copy without it and add that instead.");
    throw Object.assign(new Tell("This PDF is damaged and could not be opened."), { cause: e });
  }
}

async function pdfText(data: Uint8Array): Promise<PageText[]> {
  const { doc, pdfjs } = await openPdf(data), out: PageText[] = [], O = pdfjs.OPS;
  const picture = new Set<number>([O.paintImageXObject, O.paintInlineImageXObject, O.paintImageMaskXObject, O.paintImageXObjectRepeat, O.paintInlineImageXObjectGroup]);
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i), c = await page.getTextContent();
    const text = c.items.map((x) => ("str" in x ? x.str + (x.hasEOL ? "\n" : "") : "")).join("").trim();
    let how: How = wrongLetters(text) ? "font" : "file";
    // A scan often carries a line of real text on top, such as a digital signature stamp or a page number.
    // Many separate drawing steps and no text means letters drawn as shapes.
    if (text.replace(/\s/g, "").length < 200) {
      const { fnArray } = await page.getOperatorList();
      if (fnArray.some((f) => picture.has(f)) || (!text && fnArray.length > 100)) how = "scan";
    }
    out.push({ text: how === "file" ? text : "", how });
    page.cleanup();
  }
  return out;
}

const ENTITY: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
export function wordText(data: Uint8Array): PageText[] {
  let xml: string;
  try {
    const f = unzipSync(data, { filter: (f) => { if (f.name !== "word/document.xml") return false; if (f.originalSize > 60e6) throw new Tell("This Word file is too large to read."); return true; } });
    xml = strFromU8(f["word/document.xml"]!);
  } catch (e) { throw e instanceof Tell ? e : new Tell("This Word file is damaged and could not be opened."); }
  let out = "";
  for (const m of xml.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>|<w:(tab|br|cr|lastRenderedPageBreak)\b([^>]*)\/?>|<\/w:(p|tc)>/g)) {
    if (m[1] !== undefined) out += m[1].replace(/&(?:#x([\da-f]+)|#(\d+)|(\w+));/gi, (_, h, d, n) => { if (n) return ENTITY[n] ?? ""; const c = h ? parseInt(h, 16) : Number(d); return c <= 0x10ffff ? String.fromCodePoint(c) : ""; });
    else if (m[2] === "tab" && !/w:val|w:pos/.test(m[3]!)) out += "\t";       // the others are tab settings, not tabs
    else if (m[2] === "lastRenderedPageBreak" || (m[2] === "br" && /w:type="page"/.test(m[3]!))) out += "\f";
    else if (m[2] === "br" || m[2] === "cr") out += "\n";
    else if (m[4] === "p") out += "\n";
    else if (m[4] === "tc") out += "\t";
  }
  return split(out);
}
function split(t: string): PageText[] {
  const p = t.split("\f").map((x) => x.replace(/^\n+|\s+$/g, "")), kept = p.filter(Boolean);
  if (kept.length > MAX_PAGES) throw new Tell(`This file has more than ${MAX_PAGES} pages. Split it and add the parts.`);
  return (kept.length ? kept : [""]).map((text) => ({ text, how: wrongLetters(text) ? "font" : "file" }));
}

/** Width and height from the file's first bytes, so a tiny file that unpacks to a huge picture is refused before it is unpacked. */
export function pixels(b: Buffer): number {
  if (b.readUInt32BE(0) === 0x89504e47) return b.readUInt32BE(16) * b.readUInt32BE(20);
  if (b.toString("latin1", 0, 4) === "RIFF") {
    const k = b.toString("latin1", 12, 16);
    if (k === "VP8X") return (b.readUIntLE(24, 3) + 1) * (b.readUIntLE(27, 3) + 1);
    if (k === "VP8L") { const v = b.readUInt32LE(21); return ((v & 0x3fff) + 1) * (((v >>> 14) & 0x3fff) + 1); }
    return (b.readUInt16LE(26) & 0x3fff) * (b.readUInt16LE(28) & 0x3fff);
  }
  for (let i = 2; i + 9 < b.length;) {
    if (b[i] !== 0xff) { i++; continue; }
    const m = b[i + 1]!;
    if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) return b.readUInt16BE(i + 5) * b.readUInt16BE(i + 7);
    i += m === 0xff ? 1 : m === 1 || (m >= 0xd0 && m <= 0xd8) ? 2 : 2 + b.readUInt16BE(i + 2);
  }
  throw new Tell("This picture is damaged and could not be opened.");
}

async function picture(t: Task, data: Uint8Array) {
  if (t.mime === "application/pdf") {
    const page = await (await openPdf(data)).doc.getPage(t.page), one = page.getViewport({ scale: 1 });
    const v = page.getViewport({ scale: Math.min(4, LONG_EDGE / Math.max(one.width, one.height)) }), c = createCanvas(Math.ceil(v.width), Math.ceil(v.height));
    await page.render({ canvas: c as any, canvasContext: c.getContext("2d") as any, viewport: v }).promise;
    return c.encode("jpeg", 85);
  }
  const b = Buffer.from(data);
  if (pixels(b) > MAX_PIXELS) throw new Tell("This picture is too large. Save it at a smaller size and add it again.");
  const img = await loadImage(b), s = Math.min(1, LONG_EDGE / Math.max(img.width, img.height)), c = createCanvas(Math.ceil(img.width * s), Math.ceil(img.height * s)), g = c.getContext("2d");
  g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
  return c.encode("jpeg", 85);
}

const attr = (tag: string, name: string) => new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1] ?? "";
const chars = (s: string) => s.replace(/&(?:#x([\da-f]+)|#(\d+)|(\w+));/gi, (_, h, d, n) => { if (n) return ENTITY[n] ?? ""; const c = h ? parseInt(h, 16) : Number(d); return c <= 0x10ffff ? String.fromCodePoint(c) : ""; }).replace(/[\u0000-\u0008\u000b-\u001f\ue000\ue001]/g, "");
/** Font, margins, letterhead and footer of a Word file, as plain values. The reader checks them again. See look.ts. */
export async function wordLook(data: Uint8Array) {
  let total = 0;
  const f = unzipSync(data, { filter: (f) => { if (!/^word\/(document|styles|header\d*|footer\d*)\.xml$|^word\/_rels\/(document|header\d*|footer\d*)\.xml\.rels$|^word\/media\/[^/]+\.(png|jpe?g)$/i.test(f.name)) return false; total += f.originalSize; if (total > 60e6) throw new Tell("This Word file is too large to read."); return true; } });
  const read = (n: string) => (f[n] ? strFromU8(f[n]!).replace(/<mc:Fallback>[\s\S]*?<\/mc:Fallback>/g, "") : ""), rels = (n: string) => new Map([...read(`word/_rels/${n}.rels`).matchAll(/<Relationship\s[^>]*>/g)].map((m) => [attr(m[0], "Id"), attr(m[0], "Target").replace(/^\/?word\//, "")]));
  const doc = read("word/document.xml"), sect = doc.slice(Math.max(0, doc.lastIndexOf("<w:sectPr"))), tag = (s: string, n: string) => new RegExp(`<w:${n}(?:\\s[^>]*)?/?>`).exec(s)?.[0] ?? "", pt = (t: string, n: string, or: number, lo: number, hi: number) => { const v = parseFloat(attr(t, `w:${n}`)) / 20; return Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : or; };

  const block = async (type: string, kind: string) => {
    const ref = [...sect.matchAll(new RegExp(`<w:${kind}Reference\\s[^>]*>`, "g"))].find((m) => attr(m[0], "w:type") === type), name = ref && rels("document.xml").get(attr(ref[0], "r:id")), xml = name ? read(`word/${name}`) : "";
    if (!xml) return null;
    const lines: { text: string; align: string; bold: boolean; size: number | null }[] = []; let logo = null, at = { text: "", align: "left", bold: false, size: null as number | null }, bold = false, size: number | null = null, extent = "", field = "", state = 0; // 1: the field's code, 2: its old result
    const code = () => (/\bNUMPAGES\b/.test(field) ? "\ue001" : /\bPAGE\b/.test(field) ? "\ue000" : "");
    for (const m of xml.matchAll(/<(w:t|w:instrText)(?:\s[^>]*)?>([^<]*)<\/\1>|<(\/?)(w:p|w:r|w:jc|w:b|w:sz|w:tab|w:br|w:fldChar|w:fldSimple|wp:extent|a:blip|v:imagedata)(\s[^>]*?)?\/?>/g)) {
      const [all, , words, close, t] = m;
      if (words !== undefined) { if (m[1] === "w:instrText") field += words; else if (state !== 2) { at.text += chars(words); if (words.trim()) { at.bold ||= bold; at.size ??= size; } } }
      else if (close) { if (t === "w:p") { lines.push(at); at = { text: "", align: "left", bold: false, size: null }; } else if (t === "w:fldSimple") state = 0; }
      else if (t === "w:r") { bold = false; size = null; }
      else if (t === "w:jc") at.align = { center: "center", right: "right", end: "right" }[attr(all, "w:val")] ?? "left";
      else if (t === "w:b") bold = !/^(0|false|none)$/.test(attr(all, "w:val"));
      else if (t === "w:sz") size = Math.min(36, Math.max(5, Number(attr(all, "w:val")) / 2)) || null;
      else if (t === "w:tab" && !/w:val|w:pos/.test(all)) at.text += "\t"; else if (t === "w:br") at.text += " ";
      else if (t === "w:fldSimple") { field = attr(all, "w:instr"); if (code()) { at.text += code(); state = 2; } }
      else if (t === "w:fldChar") { const k = attr(all, "w:fldCharType"); if (k === "begin") { field = ""; state = 1; } else if (k === "separate") { at.text += code(); state = code() ? 2 : 0; } else { if (state === 1) at.text += code(); state = 0; } }
      else if (t === "wp:extent") extent = all;
      else if ((t === "a:blip" || t === "v:imagedata") && !logo) {
        const img = f[`word/${rels(name!).get(attr(all, t === "a:blip" ? "r:embed" : "r:id"))}`]; if (!img) continue;
        try {
          const b = Buffer.from(img); if (pixels(b) > MAX_PIXELS) continue;
          const i = await loadImage(b); let s = Math.min(1, 1000 / Math.max(i.width, i.height)), png: Buffer;
          do { const c = createCanvas(Math.max(1, Math.round(i.width * s)), Math.max(1, Math.round(i.height * s))); c.getContext("2d").drawImage(i, 0, 0, c.width, c.height); png = await c.encode("png"); s *= 0.7; } while (png.length > 1e6);
          const w = Number(attr(extent, "cx")) / 12700 || i.width * 0.75, h = Number(attr(extent, "cy")) / 12700 || i.height * 0.75, k = Math.min(1, 600 / w, 250 / h);
          logo = { png: png.toString("base64"), w: Math.max(1, w * k), h: Math.max(1, h * k), at }; // its place is known once the paragraph is read
        } catch { /* a picture that cannot be opened is left out */ }
      }
    }
    const text = lines.map((l) => ({ ...l, text: l.text.replace(/[^\S\t]+/g, " ").replace(/^ | $/g, "").slice(0, 300) }));
    while (text.length && !text[0]!.text.trim()) text.shift(); while (text.length && !text.at(-1)!.text.trim()) text.pop();
    return text.length || logo ? { lines: text.slice(0, 14), logo: logo && { png: logo.png, w: logo.w, h: logo.h, align: logo.at.align } } : null;
  };

  // The font and size most of the text is in. Failing that, the Normal style, then the file's defaults.
  const styles = read("word/styles.xml"), normal = [...styles.matchAll(/<w:style\s[^>]*>[\s\S]*?<\/w:style>/g)].map((m) => m[0]).find((s) => /w:default="1"/.test(s.slice(0, s.indexOf(">"))) && /w:type="paragraph"/.test(s.slice(0, s.indexOf(">")))) ?? "", base = /<w:docDefaults>[\s\S]*?<\/w:docDefaults>/.exec(styles)?.[0] ?? "";
  const most = (get: (run: string) => string) => { const n = new Map<string, number>(); for (const r of doc.matchAll(/<w:r[\s>][\s\S]*?<\/w:r>/g)) { const v = get(r[0]); n.set(v, (n.get(v) ?? 0) + r[0].replace(/<[^>]*>/g, "").length); } return [...n].sort((a, b) => b[1] - a[1])[0]?.[0] ?? ""; };
  const face = (s: string) => attr(tag(s, "rFonts"), "w:ascii"), points = (s: string) => attr(tag(s, "sz"), "w:val"), font = chars(most(face) || face(normal) || face(base)), size = Number(most(points) || points(normal) || points(base)) / 2;
  const gaps = [...doc.matchAll(/<w:p[\s>][\s\S]*?<\/w:p>/g)].filter((p) => /<w:t[\s>]/.test(p[0])).map((p) => tag(p[0], "spacing")).map((s) => (attr(s, "w:line") && attr(s, "w:lineRule") !== "exact" && attr(s, "w:lineRule") !== "atLeast" ? attr(s, "w:line") : "")), count = new Map<string, number>(); for (const g of gaps) count.set(g, (count.get(g) ?? 0) + 1);
  const line = Number([...count].sort((a, b) => b[1] - a[1])[0]?.[0] || attr(tag(normal, "spacing"), "w:line") || attr(tag(base, "spacing"), "w:line")) / 240;
  const own = tag(sect, "titlePg"), sz = tag(sect, "pgSz"), mar = tag(sect, "pgMar"), first = own && !/^(0|false)$/.test(attr(own, "w:val")) ? await block("first", "header") : null;
  return { font: /^[A-Za-z0-9][A-Za-z0-9 .-]{0,39}$/.test(font) ? font : null, size: size >= 8 && size <= 20 ? size : null, line: line >= 1 && line <= 3 ? line : null, page: { w: pt(sz, "w", 595.3, 300, 1300), h: pt(sz, "h", 841.9, 400, 1700) },
    margin: { t: pt(mar, "top", 72, 18, 300), r: pt(mar, "right", 72, 18, 250), b: pt(mar, "bottom", 72, 18, 300), l: pt(mar, "left", 72, 18, 250) }, first, header: await block("default", "header"), footer: await block("default", "footer") };
}

async function run(t: Task, data: Uint8Array): Promise<unknown> {
  if (t.op === "look") return wordLook(data);
  if (t.op === "picture") return picture(t, data);
  if (t.mime === "application/pdf") return pdfText(data);
  if (t.mime === WORD) return wordText(data);
  if (t.mime.startsWith("image/")) return [{ text: "", how: "scan" }];
  return split(new TextDecoder().decode(data).replace(/\r\n?/g, "\n"));
}

/** The task comes in on standard input, with the file after it. The answer goes out on a pipe of its own, so that a library that prints something cannot spoil it. */
async function main() {
  const parts: Buffer[] = []; for await (const d of process.stdin) parts.push(d as Buffer);
  const all = Buffer.concat(parts), n = all.readUInt32BE(1), say = (kind: string, body: Buffer) => { const b = Buffer.alloc(5 + body.length); b.write(kind, 0, "latin1"); b.writeUInt32BE(body.length, 1); body.copy(b, 5); for (let i = 0; i < b.length;) try { i += writeSync(3, b, i); } catch (e: any) { if (e.code !== "EAGAIN") throw e; } };
  try { const r = await run(JSON.parse(all.toString("utf8", 5, 5 + n)), all.subarray(5 + n)); if (r instanceof Uint8Array) say("b", Buffer.from(r)); else say("j", Buffer.from(JSON.stringify(r))); }
  catch (e: any) { say("e", Buffer.from(JSON.stringify({ error: e instanceof Tell ? e.message : "", detail: String((e?.cause ?? e)?.stack ?? e).slice(0, 2000) }))); }
  process.exit(0);
}
if (require.main === module) void main();
