import { GlobalFonts, loadImage, PDFDocument } from "@napi-rs/canvas";
import { dirname, join } from "node:path";
import type { Item } from "./findings";
import { Block, COURT, Look, PAGE, PAGES } from "./look";
import { mark, sourceText } from "./word";

type Line = { k: string; text: string; sources: Item["sources"]; cites?: string[] };
type Ctx = Omit<CanvasRenderingContext2D, "drawImage"> & { drawImage(i: unknown, x: number, y: number, w: number, h: number): void };
type Put = (c: Ctx, page: number, of: number) => void;
let ready = false;
/** The fonts ship with the product, so a PDF looks the same wherever it is made. */
function fonts() {
  if (ready) return; ready = true;
  for (const [pkg, file, name] of [["tinos", "400Regular/Tinos_400Regular", "AxSerif"], ["tinos", "700Bold/Tinos_700Bold", "AxSerifBold"], ["noto-serif-malayalam", "400Regular/NotoSerifMalayalam_400Regular", "AxMal"], ["noto-serif-malayalam", "700Bold/NotoSerifMalayalam_700Bold", "AxMalBold"]] as const)
    if (!GlobalFonts.registerFromPath(join(dirname(require.resolve(`@expo-google-fonts/${pkg}/package.json`)), file + ".ttf"), name)) throw new Error("Font missing: " + file);
}
const font = (size: number, bold = false) => `${size}px ${bold ? "AxSerifBold, AxMalBold" : "AxSerif, AxMal"}`;
const letters = new Intl.Segmenter("ml");

/** Plain pages of an invented paper, one PDF page for each. Columns set out with spaces stay in line. */
export async function paperPdf(title: string, texts: string[]) {
  fonts(); const doc = new PDFDocument({ title, creator: "Auxzon Legal" }), left = 64, wide = 595 - 2 * left;
  for (const text of texts) {
    const c = doc.beginPage(595, 842) as unknown as Ctx; c.fillStyle = "#000"; let y = 72;
    const table = /\S {3,}\S.*\n.*\S {3,}\S/.test(text), long = Math.max(...text.split("\n").map((l) => l.length)); c.font = font(table ? 9.5 : 12);
    for (const line of text.split("\n")) {
      if (/\S {3,}\S/.test(line) && table) { for (const m of line.matchAll(/\S+(?: \S+)*/g)) c.fillText(m[0], left + (m.index * wide) / long, y); y += 16; continue; }
      let now = ""; for (const w of line.split(" ")) { const next = now ? now + " " + w : w; if (now && c.measureText(next).width > wide) { c.fillText(now, left, y); y += 18; now = w; } else now = next; }
      if (now) c.fillText(now, left, y); y += now ? 18 : 10;
    }
    doc.endPage();
  }
  return doc.close();
}

/** The same draft and layout as the Word file, as a PDF with real text in it. */
export async function pdf(lines: Line[], approved: string, notes: boolean, title: string, look: Look | null, say?: string) {
  fonts();
  const L = look ?? COURT, size = L.size ?? 13, step = size * 1.15 * (L.line ?? 1.5), left = L.margin.l, wide = L.page.w - left - L.margin.r, doc = new PDFDocument({ title, creator: "Auxzon Legal" });
  // Measuring needs a page. This one is thrown away with its document.
  const ruler = new PDFDocument().beginPage(10, 10), widths = new Map<string, number>();
  const measure = (s: string, f: string) => { const k = f + s; let w = widths.get(k); if (w === undefined) { ruler.font = f; w = ruler.measureText(s).width; widths.set(k, w); } return w; };
  const wrap = (text: string, f: string, room: number) => text.split("\n").flatMap((part) => {
    const out: { words: string[]; w: number; last: boolean }[] = [], gap = measure(" ", f); let words: string[] = [], w = 0;
    const end = (last: boolean) => { out.push({ words, w, last }); words = []; w = 0; };
    const put = (s: string) => { const n = measure(s, f); if (words.length && w + gap + n > room) end(false); w += (words.length ? gap : 0) + n; words.push(s); };
    for (const word of part.split(/\s+/).filter(Boolean)) {
      if (measure(word, f) <= room) { put(word); continue; }
      let bit = ""; for (const { segment } of letters.segment(word)) { if (bit && measure(bit + segment, f) > room) { put(bit); bit = ""; } bit += segment; } put(bit);
    }
    end(true); return out;
  });

  const logos = new Map<Block, Awaited<ReturnType<typeof loadImage>>>();
  for (const b of [L.first, L.header, L.footer]) if (b?.logo) logos.set(b, await loadImage(Buffer.from(b.logo.png, "base64")));
  const tall = (b: Block | null) => (b ? (b.logo ? b.logo.h + 4 : 0) + b.lines.reduce((n, l) => n + (l.size ?? 11) * 1.25, 0) : 0);
  const block = (b: Block | null, top: number): Put => (c, page, of) => {
    if (!b) return; let y = top;
    const at = (align: string, w: number) => (align === "center" ? left + (wide - w) / 2 : align === "right" ? left + wide - w : left);
    if (b.logo) { const w = Math.min(b.logo.w, wide); c.drawImage(logos.get(b)!, at(b.logo.align, w), y, w, (b.logo.h * w) / b.logo.w); y += b.logo.h + 4; }
    for (const l of b.lines) {
      const s = l.size ?? 11; y += s * 1.25; c.font = font(s, l.bold); c.fillStyle = "#000";
      // Tabs in a header mean left, middle, right.
      const cells = l.text.replaceAll(PAGE, String(page)).replaceAll(PAGES, String(of)).split("\t");
      cells.slice(0, 3).forEach((t, i) => { if (t) c.fillText(t, at(cells.length === 1 ? l.align : ["left", "center", "right"][i]!, c.measureText(t).width), y - s * 0.25); });
    }
  };
  const top = say ?? mark(approved, notes), above = 31, room = (n: number) => { const h = tall(n === 1 && L.first ? L.first : L.header) + (top ? 12 : 0); return Math.max(L.margin.t, h ? above + h + 10 : 0); };
  const floor = L.page.h - Math.max(L.margin.b, tall(L.footer) + 40), pages: Put[][] = [[]]; let y = room(1);
  const fresh = () => { pages.push([]); y = room(pages.length); };
  const write = (text: string, o: { bold?: boolean; align?: "left" | "center" | "right" | "both"; indent?: number; n?: string; back?: string; color?: string; size?: number; under?: boolean; keep?: boolean; after?: number }) => {
    const s = o.size ?? size, h = o.size ? s * 1.3 : step, f = font(s, o.bold), x = left + (o.indent ?? 0), w = wide - (o.indent ?? 0);
    if (o.keep && y + h * 3 > floor && pages.at(-1)!.length) fresh(); // a heading does not stay behind alone
    wrap(text, f, w).forEach((l, i) => {
      if (y + h > floor && pages.at(-1)!.length) fresh();
      const base = y + h * 0.75, start = y, at = o.align === "center" ? x + (w - l.w) / 2 : o.align === "right" ? x + w - l.w : x, spread = o.align === "both" && !l.last && l.words.length > 1 ? (w - l.w) / (l.words.length - 1) : 0;
      pages.at(-1)!.push((c) => {
        if (o.back) { c.fillStyle = o.back; c.fillRect(at - 2, start, l.w + 4, h); }
        c.font = f; c.fillStyle = o.color ?? "#000"; if (o.n && !i) c.fillText(o.n, left, base);
        c.wordSpacing = `${spread}px`; c.fillText(l.words.join(" "), at, base); c.wordSpacing = "0px";
        if (o.under) c.fillRect(at, base + 2, l.w, 0.7);
      });
      y += h;
    });
    y += o.after ?? 8;
  };
  let n = 0;
  for (const l of lines) {
    if (l.k === "title") write(l.text, { bold: true, align: "center", keep: true });
    else if (l.k === "head") write(l.text, { bold: true, align: "center", under: true, keep: true });
    else if (l.k === "right") write(l.text, { align: "right" });
    else if (l.k === "left") write(l.text, {});
    else if (l.k === "gap") write(say ? `[${l.text}]` : `[TO COMPLETE: ${l.text}]`, { bold: true, back: "#ffff00" });
    else if (l.k === "para") { write(l.text, { align: "both", indent: 36, n: `${++n}.`, after: notes ? 2 : 8 }); if (notes) write(sourceText(l.sources), { indent: 36, size: 9, color: "#566070" }); }
    else write(l.text, { align: "both" });
    for (const c of l.cites ?? []) write(c, { indent: 36, size: 9, color: "#566070" });
  }
  pages.forEach((ops, i) => {
    const c = doc.beginPage(L.page.w, L.page.h) as unknown as Ctx, p = i + 1;
    if (top) { c.font = font(9, true); c.fillStyle = "#b3261e"; c.fillText(top, left + wide - c.measureText(top).width, above); }
    block(p === 1 && L.first ? L.first : L.header, above + (top ? 6 : -6))(c, p, pages.length);
    for (const op of ops) op(c, p, pages.length);
    block(L.footer, L.page.h - 31 - tall(L.footer))(c, p, pages.length);
    doc.endPage();
  });
  return doc.close();
}

type Party = { name: string; address: string; state: string; gstin: string; sac?: string };
export interface Invoice { number: string; on_date: string; period_from?: string; period_to?: string; plan?: string; months?: number; /** A credit note: the invoice it belongs to, and why. */ against?: string; against_on?: string; why?: string; base: number; cgst: number; sgst: number; igst: number; total: number; seller: Party; buyer: Party; payment: string; rate: number; place: (state: string) => string }
/** A GST invoice or a credit note on one page. It is drawn from what was stored on the day, so it never changes. */
export async function invoicePdf(v: Invoice) {
  fonts(); const doc = new PDFDocument({ title: `${v.against ? "Credit note" : "Invoice"} ${v.number}`, creator: "Auxzon Legal" }), c = doc.beginPage(595, 842) as unknown as Ctx, L = 56, R = 539;
  const day = (d: string) => new Date(d + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }), rs = (n: number) => (n / 100).toLocaleString("en-IN", { minimumFractionDigits: 2 });
  const put = (s: string, x: number, y: number, o: { size?: number; bold?: boolean; soft?: boolean; right?: boolean } = {}) => { c.font = font(o.size ?? 10.5, o.bold); c.fillStyle = o.soft ? "#566070" : "#000"; c.fillText(s, o.right ? x - c.measureText(s).width : x, y); };
  const rule = (y: number) => { c.fillStyle = "#c3c9d4"; c.fillRect(L, y, R - L, 0.7); };
  const fold = (s: string, x: number, y: number, room: number, bold = false) => {
    c.font = font(10.5, bold); let now = "";
    const out = () => { put(now, x, y, { bold }); y += 14; now = ""; };
    for (const part of s.split("\n")) { for (const w of part.split(/\s+/).filter(Boolean)) for (const bit of c.measureText(w).width > room ? [...w].reduce<string[]>((a, ch) => { if (c.measureText(a.at(-1)! + ch).width > room) a.push(""); a[a.length - 1] += ch; return a; }, [""]) : [w]) { if (now && c.measureText(`${now} ${bit}`).width > room) { out(); c.font = font(10.5, bold); } now = now ? `${now} ${bit}` : bit; } if (now) { out(); c.font = font(10.5, bold); } }
    return y;
  };
  put(v.against ? "CREDIT NOTE" : "TAX INVOICE", L, 74, { size: 18, bold: true }); put(v.number, R, 66, { bold: true, right: true }); put(day(v.on_date), R, 81, { right: true });
  if (v.payment.startsWith("test_")) { c.font = font(11, true); c.fillStyle = "#b3261e"; c.fillText(v.against ? "TEST. No money was given back. This is not a real credit note." : "TEST. No money was paid. This is not a real invoice.", L, 96); }
  const party = (title: string, p: Party, x: number) => { put(title, x, 120, { size: 9, soft: true }); let y = fold(p.name, x, 137, 225, true); y = fold(p.address, x, y, 225); y = fold(`State: ${v.place(p.state)}`, x, y, 225); return fold(p.gstin ? `GSTIN: ${p.gstin}` : "GSTIN: not registered", x, y, 225); };
  let y = Math.max(party("From", v.seller, L), party("To", v.buyer, 312)) + 14;
  put(`Place of supply: ${v.place(v.buyer.state)}`, L, y); y += 14; put(v.against ? `Against invoice ${v.against} of ${day(v.against_on!)}` : "Tax payable on reverse charge: No", L, y); y += 20; rule(y); y += 17;
  put("Service", L, y, { size: 9, soft: true }); put("SAC", 390, y, { size: 9, soft: true }); put("Amount (Rs.)", R, y, { size: 9, soft: true, right: true }); y += 9; rule(y); y += 19;
  put(v.against ? "Auxzon Legal software, money given back" : `Auxzon Legal software, ${v.plan}, ${v.months === 12 ? "one year" : "one month"}`, L, y); put(v.seller.sac ?? "", 390, y); put(rs(v.base), R, y, { right: true }); y += 15; put(v.against ? v.why!.slice(0, 90) : `${day(v.period_from!)} to ${day(v.period_to!)}`, L, y, { size: 9.5, soft: true }); y += 14; rule(y); y += 20;
  const sum = (name: string, n: number, bold = false) => { put(name, 330, y, { bold }); put(rs(n), R, y, { bold, right: true }); y += 17; };
  sum("Taxable value", v.base); if (v.igst) sum(`IGST ${v.rate}%`, v.igst); else { sum(`CGST ${v.rate / 2}%`, v.cgst); sum(`SGST ${v.rate / 2}%`, v.sgst); }
  c.fillStyle = "#c3c9d4"; c.fillRect(330, y - 9, R - 330, 0.7); y += 7; sum("Total (Rs.)", v.total, true);
  y += 14; put(`${v.against ? "Given back to what was paid with" : v.payment.startsWith("test_") ? "Not paid" : "Paid"}. Payment reference: ${v.payment}`, L, y, { size: 9.5, soft: true }); put("Made by computer, so it is not signed.", L, y + 14, { size: 9.5, soft: true });
  doc.endPage(); return doc.close();
}

const ONES = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"], TENS = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];
const said = (n: number): string => n < 20 ? ONES[n]! : n < 100 ? [TENS[Math.floor(n / 10)], ONES[n % 10]].filter(Boolean).join(" ") : ([[10_000_000, "Crore"], [100_000, "Lakh"], [1000, "Thousand"], [100, "Hundred"]] as const).flatMap(([v, w]) => { const k = Math.floor(n / v); n %= v; return k ? [`${said(k)} ${w}`] : []; }).concat(n ? [said(n)] : []).join(" ");
/** An amount in paise, in words, the Indian way. */
export const inWords = (paise: number) => { const r = Math.floor(paise / 100), p = paise % 100; return [r && `Rupees ${said(r)}`, p && `${said(p)} Paise`].filter(Boolean).join(" and ") + " Only"; };

export interface FeePage { number: string | null; status: string; date: string | null; due: string | null; total: number; matter: string; note: string; lines: { text: string; amount: number }[]; to: { name: string; address: string }; from: { name: string; text: string; pay: string; foot: string } }
/** A firm's fee note to its client, on as many pages as it needs. */
export async function feePdf(v: FeePage) {
  fonts(); const doc = new PDFDocument({ title: v.number ? `Fee note ${v.number}` : "Fee note, draft", creator: "Auxzon Legal" }), L = 56, R = 539, FLOOR = 780;
  const day = (d: string) => new Date(d + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }), rs = (n: number) => (n / 100).toLocaleString("en-IN", { minimumFractionDigits: 2 });
  const mark = v.status === "draft" ? "DRAFT. Not issued." : v.status === "cancelled" ? "CANCELLED. Nothing is to be paid on this fee note." : ""; let c!: Ctx, y = 0, page = 0;
  const put = (s: string, x: number, o: { size?: number; bold?: boolean; soft?: boolean; right?: boolean; red?: boolean } = {}) => { c.font = font(o.size ?? 11, o.bold); c.fillStyle = o.red ? "#b3261e" : o.soft ? "#566070" : "#000"; c.fillText(s, o.right ? x - c.measureText(s).width : x, y); };
  const rule = () => { c.fillStyle = "#c3c9d4"; c.fillRect(L, y, R - L, 0.7); };
  const start = () => { if (page) doc.endPage(); c = doc.beginPage(595, 842) as unknown as Ctx; page++; y = 48; if (mark) put(mark, L, { bold: true, red: true, size: 10 }); if (page > 1) put(`${v.number ?? "Draft"}, page ${page}`, R, { soft: true, size: 9, right: true }); y = 78; };
  const room = (h: number) => { if (y + h > FLOOR) start(); };
  const wrap = (s: string, w: number, o: { size?: number; bold?: boolean } = {}) => s.split("\n").flatMap((part) => {
    c.font = font(o.size ?? 11, o.bold); const out: string[] = []; let now = "";
    for (const word of part.split(/\s+/).filter(Boolean)) {
      const bits = c.measureText(word).width <= w ? [word] : [...letters.segment(word)].reduce<string[]>((a, { segment }) => { if (c.measureText(a.at(-1)! + segment).width > w) a.push(""); a[a.length - 1] += segment; return a; }, [""]);
      for (const bit of bits) { if (now && c.measureText(`${now} ${bit}`).width > w) { out.push(now); now = bit; } else now = now ? `${now} ${bit}` : bit; }
    }
    return [...out, now];
  });
  const write = (s: string, x: number, w: number, o: { size?: number; bold?: boolean; soft?: boolean } = {}) => { for (const l of wrap(s, w, o)) { room(0); put(l, x, o); y += (o.size ?? 11) * 1.4; } };
  start();
  write(v.from.name, L, 300, { size: 16, bold: true }); if (v.from.text) write(v.from.text, L, 300, { size: 10, soft: true }); const left = y;
  y = 78; put("FEE NOTE", R, { bold: true, size: 13, right: true }); y += 18; put(v.number ?? "No number yet", R, { bold: true, right: true }); if (v.date) { y += 16; put(day(v.date), R, { right: true }); } if (v.due) { y += 16; put(`Pay by ${day(v.due)}`, R, { right: true }); }
  y = Math.max(left, y) + 14; rule(); y += 22; put("To", L, { size: 9, soft: true }); y += 15; write(v.to.name, L, 300, { bold: true }); if (v.to.address) write(v.to.address, L, 300); y += 8; write(`Case: ${v.matter}`, L, R - L); y += 10;
  const head = () => { rule(); y += 16; put("For", L, { size: 9, soft: true }); put("Amount (Rs.)", R, { size: 9, soft: true, right: true }); y += 8; rule(); y += 19; };
  room(60); head();
  for (const l of v.lines) { const t = wrap(l.text, 370), h = t.length * 15.4; if (y + Math.min(h, 600) > FLOOR) { start(); head(); } put(rs(l.amount), R, { right: true }); for (const s of t) { if (y > FLOOR) { start(); head(); } put(s, L); y += 15.4; } y += 5; }
  room(70); rule(); y += 20; put("Total (Rs.)", 330, { bold: true }); put(rs(v.total), R, { bold: true, right: true }); y += 20; write(inWords(v.total), L, R - L, { size: 10, soft: true });
  for (const [title, s] of [["", v.note], ["How to pay", v.from.pay], ["", v.from.foot]] as const) if (s) { y += 12; room(40); if (title) { put(title, L, { size: 9, soft: true }); y += 15; } write(s, L, R - L); }
  room(70); y += 40; put(`For ${v.from.name}`, R, { right: true }); doc.endPage(); return doc.close();
}
