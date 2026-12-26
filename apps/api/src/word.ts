import { strToU8, zipSync } from "fflate";
import type { Item } from "./findings";
import { Block, COURT, Look, PAGE, PAGES } from "./look";

export const BASIS_LABEL: Record<string, string> = { record: "On record", ours: "Our side", theirs: "Other side", both: "Both sides", unclear: "Not clear" };
const x = (s: string) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const run = (t: string, p = "") => `<w:r><w:rPr>${p}</w:rPr>${x(t).split("\n").map((l) => `<w:t xml:space="preserve">${l}</w:t>`).join("<w:br/>")}</w:r>`;
const par = (r: string, p = "") => `<w:p><w:pPr>${p}</w:pPr>${r}</w:p>`, B = "<w:b/>", GREY = '<w:color w:val="566070"/><w:sz w:val="18"/>';
const head = (t: string) => par(run(t, B + '<w:sz w:val="26"/>'), '<w:keepNext/><w:spacing w:before="320" w:after="120"/>');
const show = (d?: string) => (d ? d.split("-").reverse().join("-") : "Undated");
/** Quotes from papers marked “do not quote” are never written out. */
const src = (i: Item) => i.sources.map((s) => `${s.title}, p. ${s.page}${s.doNotQuote ? " (do not quote)" : s.check === "missing" ? " (QUOTE NOT FOUND ON THIS PAGE)" : `: “${s.quote}”${s.check === "ai" ? " (page read by AI, not checked)" : ""}`}`).join("\n") || (i.held ? "Rested on a confidential paper that has been deleted" : "No source");
const unread = (i: Item) => (i.state === "new" ? run("NOT REVIEWED. ", B + '<w:color w:val="B3261E"/>') : "");

export function word(m: { title: string; case_number: string; court: string }, items: Item[], full: boolean) {
  const of = (k: string) => items.filter((i) => i.kind === k), W = [1300, 4700, 1500, 3000];
  const row = (cells: string[], h = false) => `<w:tr><w:trPr><w:cantSplit/>${h ? "<w:tblHeader/>" : ""}</w:trPr>${cells.map((c, i) => `<w:tc><w:tcPr><w:tcW w:w="${W[i]}" w:type="dxa"/>${h ? '<w:shd w:val="clear" w:color="auto" w:fill="E8EDF4"/>' : ""}</w:tcPr>${par(c, '<w:spacing w:before="40" w:after="40"/>')}</w:tc>`).join("")}</w:tr>`;
  const body = [
    par(run(m.title, B + '<w:sz w:val="32"/>')), par(run([m.case_number, m.court].filter(Boolean).join(", "), GREY)),
    par(run(full ? "Internal case note. Confidential, for the advocate's use. Not for filing." : "List of dates. Working copy, to be checked before use.", '<w:i/><w:color w:val="B3261E"/>')),
    ...(full && of("summary").length ? [head("Summary"), ...of("summary").map((i) => par(unread(i) + run(i.body.text)))] : []),
    ...(full && of("party").length ? [head("Parties"), ...of("party").map((i) => par(unread(i) + run(i.body.text, B) + run(i.body.role ? ", " + i.body.role : "")))] : []),
    head("Chronology"),
    `<w:tbl><w:tblPr><w:tblW w:w="10500" w:type="dxa"/><w:tblLayout w:type="fixed"/><w:tblBorders>${["top", "left", "bottom", "right", "insideH", "insideV"].map((b) => `<w:${b} w:val="single" w:sz="4" w:space="0" w:color="B9C0CB"/>`).join("")}</w:tblBorders></w:tblPr><w:tblGrid>${W.map((w) => `<w:gridCol w:w="${w}"/>`).join("")}</w:tblGrid>${row(["Date", "Event", "Asserted by", "Source"].map((t) => run(t, B)), true)}${of("event").map((i) => row([run(show(i.body.date)), unread(i) + run(i.body.text), run(BASIS_LABEL[i.body.basis ?? "unclear"]!), run(src(i), GREY)])).join("")}</w:tbl>`, par(""),
    ...(full && of("dispute").length ? [head("Facts in dispute"), ...of("dispute").flatMap((i) => [par(unread(i) + run(i.body.text, B), "<w:keepNext/>"), par(run(`Our side: ${i.body.ours || "Not stated"}\nOther side: ${i.body.theirs || "Not stated"}`)), par(run(src(i), GREY))])] : []),
    ...(full && of("point").length ? [head("Points to check"), ...of("point").flatMap((i) => [par(unread(i) + run(`${i.body.type}${i.body.type === "Deadline" ? " (to be confirmed)" : ""}: ${i.body.title}`, B), "<w:keepNext/>"), par(run(i.body.text)), par(run(src(i), GREY))])] : []),
  ].join("");
  return pack(`${body}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="900" w:right="700" w:bottom="900" w:left="700" w:header="500" w:footer="500" w:gutter="0"/></w:sectPr>`, `<w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Nirmala UI"/><w:sz w:val="22"/><w:szCs w:val="22"/>`);
}

const PLAN: [string, string, string][] = [["Strength", "What helps us", ""], ["Weakness", "What hurts us", "How to meet it"], ["Argument", "What the other side may argue", "Possible answer"], ["Gap", "What is not proved yet", "What could prove it"], ["Law", "Points of law to check", ""]];
export function strategyNote(m: { title: string; case_number: string; court: string; side: string }, items: Item[]) {
  const of = (k: string) => items.filter((i) => i.body.type === k), ask = of("Question"), who = [...new Set(ask.map((i) => `${i.body.basis}/${i.body.role || "Not named"}`))];
  const body = [par(run(m.title, B + '<w:sz w:val="32"/>')), par(run([m.case_number, m.court, m.side && `For: ${m.side}`].filter(Boolean).join(", "), GREY)),
    par(run("Case strategy. Confidential, for the office only. It helps the advocate to think the case through. It does not predict the result.", '<w:i/><w:color w:val="B3261E"/>')),
    ...PLAN.flatMap(([k, title, reply]) => of(k).length ? [head(title), ...of(k).flatMap((i) => [par(unread(i) + run(i.body.title ?? "", B), "<w:keepNext/>"), ...(i.body.text ? [par(run(i.body.text))] : []), ...(reply && i.body.reply ? [par(run(`${reply}: `, B) + run(i.body.reply))] : []), par(run(src(i), GREY))])] : []),
    ...who.flatMap((w) => { const list = ask.filter((i) => `${i.body.basis}/${i.body.role || "Not named"}` === w), [side, ...name] = w.split("/"); return [head(`Questions for ${name.join("/")} (${side === "ours" ? "our witness" : "cross-examination"})`), ...list.flatMap((i, n) => [par(unread(i) + run(`${n + 1}. ${i.body.title}`, B), "<w:keepNext/>"), ...(i.body.text ? [par(run(i.body.text))] : []), par(run(src(i), GREY))])]; }),
  ].join("");
  return pack(`${body}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1000" w:right="1100" w:bottom="1000" w:left="1100" w:header="500" w:footer="500" w:gutter="0"/></w:sectPr>`, `<w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Nirmala UI"/><w:sz w:val="22"/><w:szCs w:val="22"/>`);
}

/** A Word file from its parts. `more` adds files that the text refers to, by name. */
function pack(body: string, font: string, more: { name: string; type: string; xml: string; png?: string }[] = []) {
  const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"', H = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>', T = "application/vnd.openxmlformats-officedocument.wordprocessingml", R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships", P = "http://schemas.openxmlformats.org/package/2006";
  return Buffer.from(zipSync({
    "[Content_Types].xml": strToU8(`${H}<Types xmlns="${P}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Override PartName="/word/document.xml" ContentType="${T}.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="${T}.styles+xml"/>${more.map((m) => `<Override PartName="/word/${m.name}.xml" ContentType="${T}.${m.type}+xml"/>`).join("")}</Types>`),
    "_rels/.rels": strToU8(`${H}<Relationships xmlns="${P}/relationships"><Relationship Id="rId1" Type="${R}/officeDocument" Target="word/document.xml"/></Relationships>`),
    "word/_rels/document.xml.rels": strToU8(`${H}<Relationships xmlns="${P}/relationships"><Relationship Id="rId1" Type="${R}/styles" Target="styles.xml"/>${more.map((m) => `<Relationship Id="${m.name}" Type="${R}/${m.type}" Target="${m.name}.xml"/>`).join("")}</Relationships>`),
    "word/styles.xml": strToU8(`${H}<w:styles ${NS}><w:docDefaults><w:rPrDefault><w:rPr>${font}</w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="120"/></w:pPr></w:pPrDefault></w:docDefaults></w:styles>`),
    "word/document.xml": strToU8(`${H}<w:document ${NS}><w:body>${body}</w:body></w:document>`),
    ...Object.fromEntries(more.map((m) => [`word/${m.name}.xml`, strToU8(H + m.xml.replace("NS", NS))])),
    ...Object.fromEntries(more.flatMap((m) => (m.png ? [[`word/media/${m.name}.png`, new Uint8Array(Buffer.from(m.png, "base64"))], [`word/_rels/${m.name}.xml.rels`, strToU8(`${H}<Relationships xmlns="${P}/relationships"><Relationship Id="logo" Type="${R}/image" Target="media/${m.name}.png"/></Relationships>`)]] : []))),
  }));
}

/** What stands at the top of every page. Nothing, for the approved text without sources. */
export const mark = (approved: string, notes: boolean) => (approved ? (notes ? `${approved}. With sources, for the office only.` : "") : `DRAFT. Not approved. Not for filing.${notes ? " With sources, for the office only." : ""}`);
export const sourceText = (sources: Item["sources"]) => (sources.length ? src({ sources } as Item) : "No source");

/** A letterhead or footer, built again from its plain values. */
function letterhead(b: Block | null, room: number) {
  if (!b) return "";
  const twips = (pt: number) => Math.round(pt * 20), emu = (pt: number) => Math.round(pt * 12700), field = (t: string, p: string) => `<w:fldSimple w:instr=" ${t} ">${run("1", p)}</w:fldSimple>`;
  const logo = b.logo && (([w, h]) => par(`<w:r><w:drawing><wp:inline xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${w}" cy="${h}"/><wp:docPr id="1" name="Logo"/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="1" name="Logo"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="logo"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${w}" cy="${h}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`, `<w:spacing w:after="80"/><w:jc w:val="${b.logo!.align}"/>`))([emu(Math.min(b.logo.w, room)), emu((b.logo.h * Math.min(b.logo.w, room)) / b.logo.w)]);
  return (logo ?? "") + b.lines.map((l, i) => {
    const p = `${l.bold ? B : ""}<w:sz w:val="${Math.round((l.size ?? 11) * 2)}"/>`, cells = l.text.split("\t").slice(0, 3);
    const text = (t: string) => t.split(new RegExp(`(${PAGE}|${PAGES})`)).filter(Boolean).map((s) => (s === PAGE ? field("PAGE", p) : s === PAGES ? field("NUMPAGES", p) : run(s, p))).join("");
    return par(cells.map(text).join("<w:r><w:tab/></w:r>"), `${cells.length > 1 ? `<w:tabs><w:tab w:val="center" w:pos="${twips(room / 2)}"/><w:tab w:val="right" w:pos="${twips(room)}"/></w:tabs>` : ""}<w:spacing w:after="${i === b.lines.length - 1 ? 200 : 0}"/><w:jc w:val="${cells.length > 1 ? "left" : l.align}"/>`);
  }).join("");
}

/** A draft in the firm's own layout, or the usual one for an Indian court. Paragraph numbers are Word's own, so they stay right when it is edited there. */
export function court(lines: { k: string; text: string; sources: Item["sources"]; cites?: string[] }[], approved: string, notes: boolean, look: Look | null, say?: string) {
  const L = look ?? COURT, wide = `<w:spacing w:after="160" w:line="${Math.round((L.line ?? 1.5) * 240)}" w:lineRule="auto"/>`, body = lines.flatMap((l) => {
    const p = l.k === "title" ? par(run(l.text, B), `<w:keepNext/>${wide}<w:jc w:val="center"/>`) : l.k === "head" ? par(run(l.text, B + '<w:u w:val="single"/>'), `<w:keepNext/>${wide}<w:jc w:val="center"/>`)
      : l.k === "right" ? par(run(l.text), `${wide}<w:jc w:val="right"/>`) : l.k === "para" ? par(run(l.text), `<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>${wide}<w:jc w:val="both"/>`)
      : l.k === "left" ? par(run(l.text), wide) : l.k === "gap" ? par(run(say ? `[${l.text}]` : `[TO COMPLETE: ${l.text}]`, B + '<w:highlight w:val="yellow"/>'), wide) : par(run(l.text), `${wide}<w:jc w:val="both"/>`);
    return [p, ...(notes && l.k === "para" ? [par(run(sourceText(l.sources), GREY), '<w:ind w:left="720"/>')] : []), ...(l.cites ?? []).map((c) => par(run(c, GREY), '<w:ind w:left="720"/>'))];
  }).join("");
  const top = say ?? mark(approved, notes), t = (pt: number) => Math.round(pt * 20), room = L.page.w - L.margin.l - L.margin.r, half = Math.round((L.size ?? 13) * 2), face = L.font ?? "Times New Roman";
  const head = (name: string, b: Block | null) => ({ name, type: "header", png: b?.logo?.png, xml: `<w:hdr NS>${(top ? par(run(top, B + '<w:color w:val="B3261E"/><w:sz w:val="18"/>'), '<w:jc w:val="right"/>') : "") + letterhead(b, room) || par("")}</w:hdr>` });
  const heads = [...(top || L.header || L.first ? [head("header1", L.header)] : []), ...(L.first ? [head("header2", L.first)] : [])];
  return pack(`${body}<w:sectPr>${heads.map((h, i) => `<w:headerReference w:type="${i ? "first" : "default"}" r:id="${h.name}"/>`).join("")}<w:footerReference w:type="default" r:id="footer1"/>${L.first ? '<w:footerReference w:type="first" r:id="footer1"/>' : ""}<w:pgSz w:w="${t(L.page.w)}" w:h="${t(L.page.h)}"/><w:pgMar w:top="${t(L.margin.t)}" w:right="${t(L.margin.r)}" w:bottom="${t(L.margin.b)}" w:left="${t(L.margin.l)}" w:header="620" w:footer="620" w:gutter="0"/>${L.first ? "<w:titlePg/>" : ""}</w:sectPr>`,
    `<w:rFonts w:ascii="${x(face)}" w:hAnsi="${x(face)}" w:cs="Nirmala UI"/><w:sz w:val="${half}"/><w:szCs w:val="${half}"/>`, [
      { name: "numbering", type: "numbering", xml: `<w:numbering NS><w:abstractNum w:abstractNumId="0"><w:multiLevelType w:val="singleLevel"/><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%1."/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="720" w:hanging="720"/></w:pPr></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num></w:numbering>` },
      ...heads, { name: "footer1", type: "footer", png: L.footer?.logo?.png, xml: `<w:ftr NS>${letterhead(L.footer, room).replace(/w:after="200"/g, 'w:after="0"') || par("")}</w:ftr>` },
    ]);
}
