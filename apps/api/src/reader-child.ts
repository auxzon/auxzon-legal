// Opens files that people upload. They may be damaged or hostile, so this runs as a separate process with no settings,
// no keys, no database and no read access outside its own code. See reader.ts.
import { createCanvas, loadImage } from "@napi-rs/canvas";
import { strFromU8, unzipSync } from "fflate";
import { dirname, join } from "node:path";

export type How = "file" | "scan" | "font";
export interface PageText { text: string; how: How }
export type Task = { op: "text" | "picture"; mime: string; data: Uint8Array; page: number };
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
  const at = dirname(require.resolve("pdfjs-dist/package.json"));
  try {
    const doc = await pdfjs.getDocument({ data: new Uint8Array(data), maxImageSize: MAX_PIXELS, stopAtErrors: false, verbosity: 0, useSystemFonts: true, standardFontDataUrl: join(at, "standard_fonts/"), cMapUrl: join(at, "cmaps/"), wasmUrl: join(at, "wasm/") }).promise;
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

async function picture(t: Task) {
  if (t.mime === "application/pdf") {
    const page = await (await openPdf(t.data)).doc.getPage(t.page), one = page.getViewport({ scale: 1 });
    const v = page.getViewport({ scale: Math.min(4, LONG_EDGE / Math.max(one.width, one.height)) }), c = createCanvas(Math.ceil(v.width), Math.ceil(v.height));
    await page.render({ canvas: c as any, canvasContext: c.getContext("2d") as any, viewport: v }).promise;
    return c.encode("jpeg", 85);
  }
  const b = Buffer.from(t.data);
  if (pixels(b) > MAX_PIXELS) throw new Tell("This picture is too large. Save it at a smaller size and add it again.");
  const img = await loadImage(b), s = Math.min(1, LONG_EDGE / Math.max(img.width, img.height)), c = createCanvas(Math.ceil(img.width * s), Math.ceil(img.height * s)), g = c.getContext("2d");
  g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
  return c.encode("jpeg", 85);
}

async function run(t: Task): Promise<PageText[] | Uint8Array> {
  if (t.op === "picture") return picture(t);
  if (t.mime === "application/pdf") return pdfText(t.data);
  if (t.mime === WORD) return wordText(t.data);
  if (t.mime.startsWith("image/")) return [{ text: "", how: "scan" }];
  return split(new TextDecoder().decode(t.data).replace(/\r\n?/g, "\n"));
}

if (require.main === module) process.once("message", (t: Task) => {
  run(t).then((ok) => ({ ok }), (e) => ({ error: e instanceof Tell ? e.message : "", detail: String((e?.cause ?? e)?.stack ?? e) })).then((m) => process.send!(m, () => process.exit(0)));
});
