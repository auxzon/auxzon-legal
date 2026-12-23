import { z } from "zod";

/** Stand for the page number and the number of pages inside header and footer text. */
export const PAGE = "\ue000", PAGES = "\ue001";
const num = (lo: number, hi: number) => z.number().min(lo).max(hi), ALIGN = z.enum(["left", "center", "right"]);
const PNG = /^iVBORw0KGgo[A-Za-z0-9+/=]*$/;
const BLOCK = z.object({
  lines: z.array(z.object({ text: z.string().max(300), align: ALIGN, bold: z.boolean(), size: num(5, 36).nullable() })).max(14),
  logo: z.object({ png: z.string().max(1_400_000).regex(PNG), w: num(1, 600), h: num(1, 250), align: ALIGN }).nullable(),
}).nullable();
/**
 * How a firm's pages look, in points. A Word file may be hostile, so nothing in it is copied across. These few plain values
 * are read out by the separate reader process, checked here, and used to build new files.
 */
export const LOOK = z.object({
  font: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9 .-]{0,39}$/).nullable(), size: num(8, 20).nullable(), line: num(1, 3).nullable(),
  page: z.object({ w: num(300, 1300), h: num(400, 1700) }), margin: z.object({ t: num(18, 300), r: num(18, 250), b: num(18, 300), l: num(18, 250) }),
  first: BLOCK, header: BLOCK, footer: BLOCK, // `first` is set only if the first page has a header of its own
});
export type Look = z.output<typeof LOOK>;
export type Block = NonNullable<Look["header"]>;
/** A4, with the wide left margin that Indian courts expect. */
export const COURT: Look = { font: null, size: null, line: null, page: { w: 595.3, h: 841.9 }, margin: { t: 72, r: 54, b: 65, l: 108 }, first: null, header: null, footer: { lines: [{ text: PAGE, align: "center", bold: false, size: null }], logo: null } };
