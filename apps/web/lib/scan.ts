/** Photos of paper pages, joined into one PDF on the phone itself. Nothing leaves it until the finished file is added to the case. */
export interface Shot { id: number; jpeg: Blob; small: string; w: number; h: number; turn: 0 | 90 | 180 | 270 }
/** A little more than the AI is given of a page, so that small print stays readable when a person looks closer. */
const LONG = 2400, SMALL = 360;
export const FULL = 24e6; // the server takes a little more

const draw = (from: CanvasImageSource, w: number, h: number) => { const c = document.createElement("canvas"); c.width = w; c.height = h; const g = c.getContext("2d")!; g.fillStyle = "#fff"; g.fillRect(0, 0, w, h); g.imageSmoothingQuality = "high"; g.drawImage(from, 0, 0, w, h); return c; };
let last = 0;
/** Drawn again, so the place, time and phone that a camera writes into its pictures are not kept. */
export async function shot(file: Blob): Promise<Shot> {
  const img = await createImageBitmap(file, { imageOrientation: "from-image" });
  try {
    const s = Math.min(1, LONG / Math.max(img.width, img.height)), w = Math.max(1, Math.round(img.width * s)), h = Math.max(1, Math.round(img.height * s)), c = draw(img, w, h), t = Math.min(1, SMALL / Math.max(w, h));
    const jpeg = await new Promise<Blob>((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error("no picture"))), "image/jpeg", 0.8));
    const small = draw(c, Math.max(1, Math.round(w * t)), Math.max(1, Math.round(h * t))).toDataURL("image/jpeg", 0.7); c.width = 0; // phones have little memory for pictures
    return { id: ++last, jpeg, small, w, h, turn: 0 };
  } finally { img.close(); }
}

/** One page for each photo, with its long side as long as A4. */
export async function toPdf(shots: Shot[], name: string): Promise<File> {
  const text = new TextEncoder(), parts: BlobPart[] = [], at: number[] = []; let size = 0;
  const put = (p: string | Blob) => { const b = typeof p === "string" ? text.encode(p) : p; parts.push(b); size += b instanceof Blob ? b.size : b.length; };
  const object = (n: number, body: string) => { at[n] = size; put(`${n} 0 obj\n${body}\nendobj\n`); };
  put("%PDF-1.4\n");
  object(1, "<< /Type /Catalog /Pages 2 0 R >>");
  object(2, `<< /Type /Pages /Count ${shots.length} /Kids [${shots.map((_, i) => `${3 + i * 3} 0 R`).join(" ")}] >>`);
  shots.forEach((s, i) => {
    const n = 3 + i * 3, k = 842 / Math.max(s.w, s.h), w = (s.w * k).toFixed(2), h = (s.h * k).toFixed(2), paint = `q ${w} 0 0 ${h} 0 0 cm /P Do Q`;
    object(n, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Rotate ${s.turn} /Resources << /XObject << /P ${n + 1} 0 R >> >> /Contents ${n + 2} 0 R >>`);
    at[n + 1] = size; put(`${n + 1} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${s.w} /Height ${s.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${s.jpeg.size} >>\nstream\n`); put(s.jpeg); put("\nendstream\nendobj\n");
    object(n + 2, `<< /Length ${paint.length} >>\nstream\n${paint}\nendstream`);
  });
  const start = size, count = 3 + shots.length * 3;
  put(`xref\n0 ${count}\n0000000000 65535 f \n${at.slice(1).map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size ${count} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`);
  return new File(parts, `${name}.pdf`, { type: "application/pdf" });
}
