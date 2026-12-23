import { strToU8, zipSync } from "fflate";
import type { Item } from "./findings";

export const BASIS_LABEL: Record<string, string> = { record: "On record", ours: "Our side", theirs: "Other side", both: "Both sides", unclear: "Not clear" };
const x = (s: string) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const run = (t: string, p = "") => `<w:r><w:rPr>${p}</w:rPr>${x(t).split("\n").map((l) => `<w:t xml:space="preserve">${l}</w:t>`).join("<w:br/>")}</w:r>`;
const par = (r: string, p = "") => `<w:p><w:pPr>${p}</w:pPr>${r}</w:p>`, B = "<w:b/>", GREY = '<w:color w:val="566070"/><w:sz w:val="18"/>';
const head = (t: string) => par(run(t, B + '<w:sz w:val="26"/>'), '<w:keepNext/><w:spacing w:before="320" w:after="120"/>');
const show = (d?: string) => (d ? d.split("-").reverse().join("-") : "Undated");
/** Quotes from papers marked “do not quote” are never written out. */
const src = (i: Item) => i.sources.map((s) => `${s.title}, p. ${s.page}${s.doNotQuote ? " (do not quote)" : s.check === "missing" ? " (QUOTE NOT FOUND ON THIS PAGE)" : `: “${s.quote}”${s.check === "ai" ? " (page read by AI, not checked)" : ""}`}`).join("\n") || "No source";
const mark = (i: Item) => (i.state === "new" ? run("NOT REVIEWED. ", B + '<w:color w:val="B3261E"/>') : "");

export function word(m: { title: string; case_number: string; court: string }, items: Item[], full: boolean) {
  const of = (k: string) => items.filter((i) => i.kind === k), W = [1300, 4700, 1500, 3000];
  const row = (cells: string[], h = false) => `<w:tr><w:trPr><w:cantSplit/>${h ? "<w:tblHeader/>" : ""}</w:trPr>${cells.map((c, i) => `<w:tc><w:tcPr><w:tcW w:w="${W[i]}" w:type="dxa"/>${h ? '<w:shd w:val="clear" w:color="auto" w:fill="E8EDF4"/>' : ""}</w:tcPr>${par(c, '<w:spacing w:before="40" w:after="40"/>')}</w:tc>`).join("")}</w:tr>`;
  const body = [
    par(run(m.title, B + '<w:sz w:val="32"/>')), par(run([m.case_number, m.court].filter(Boolean).join(", "), GREY)),
    par(run(full ? "Internal case note. Confidential, for the advocate's use. Not for filing." : "List of dates. Working copy, to be checked before use.", '<w:i/><w:color w:val="B3261E"/>')),
    ...(full && of("summary").length ? [head("Summary"), ...of("summary").map((i) => par(mark(i) + run(i.body.text)))] : []),
    ...(full && of("party").length ? [head("Parties"), ...of("party").map((i) => par(mark(i) + run(i.body.text, B) + run(i.body.role ? ", " + i.body.role : "")))] : []),
    head("Chronology"),
    `<w:tbl><w:tblPr><w:tblW w:w="10500" w:type="dxa"/><w:tblLayout w:type="fixed"/><w:tblBorders>${["top", "left", "bottom", "right", "insideH", "insideV"].map((b) => `<w:${b} w:val="single" w:sz="4" w:space="0" w:color="B9C0CB"/>`).join("")}</w:tblBorders></w:tblPr><w:tblGrid>${W.map((w) => `<w:gridCol w:w="${w}"/>`).join("")}</w:tblGrid>${row(["Date", "Event", "Asserted by", "Source"].map((t) => run(t, B)), true)}${of("event").map((i) => row([run(show(i.body.date)), mark(i) + run(i.body.text), run(BASIS_LABEL[i.body.basis ?? "unclear"]!), run(src(i), GREY)])).join("")}</w:tbl>`, par(""),
    ...(full && of("dispute").length ? [head("Facts in dispute"), ...of("dispute").flatMap((i) => [par(mark(i) + run(i.body.text, B), "<w:keepNext/>"), par(run(`Our side: ${i.body.ours || "Not stated"}\nOther side: ${i.body.theirs || "Not stated"}`)), par(run(src(i), GREY))])] : []),
    ...(full && of("point").length ? [head("Points to check"), ...of("point").flatMap((i) => [par(mark(i) + run(`${i.body.type}${i.body.type === "Deadline" ? " (to be confirmed)" : ""}: ${i.body.title}`, B), "<w:keepNext/>"), par(run(i.body.text)), par(run(src(i), GREY))])] : []),
  ].join("");
  const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"', H = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>', T = "application/vnd.openxmlformats-officedocument.wordprocessingml", R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships", P = "http://schemas.openxmlformats.org/package/2006";
  return Buffer.from(zipSync({
    "[Content_Types].xml": strToU8(`${H}<Types xmlns="${P}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="${T}.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="${T}.styles+xml"/></Types>`),
    "_rels/.rels": strToU8(`${H}<Relationships xmlns="${P}/relationships"><Relationship Id="rId1" Type="${R}/officeDocument" Target="word/document.xml"/></Relationships>`),
    "word/_rels/document.xml.rels": strToU8(`${H}<Relationships xmlns="${P}/relationships"><Relationship Id="rId1" Type="${R}/styles" Target="styles.xml"/></Relationships>`),
    "word/styles.xml": strToU8(`${H}<w:styles ${NS}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Nirmala UI"/><w:sz w:val="22"/><w:szCs w:val="22"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="120"/></w:pPr></w:pPrDefault></w:docDefaults></w:styles>`),
    "word/document.xml": strToU8(`${H}<w:document ${NS}><w:body>${body}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="900" w:right="700" w:bottom="900" w:left="700" w:header="500" w:footer="500" w:gutter="0"/></w:sectPr></w:body></w:document>`),
  }));
}
