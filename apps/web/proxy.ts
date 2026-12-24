import { NextRequest, NextResponse } from "next/server";

/** Only scripts that carry this page's own random mark may run, so text that slips into a page as code does nothing. */
export function proxy(req: NextRequest) {
  const mark = Buffer.from(crypto.randomUUID()).toString("base64"), dev = process.env.NODE_ENV === "development";
  const rules = [
    "default-src 'self'", `script-src 'self' 'nonce-${mark}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'", // widths and alignments are set in the page
    "img-src 'self' data:", "font-src 'self' data:", `connect-src 'self'${dev ? " ws:" : ""}`, "object-src 'none'", "base-uri 'self'", "form-action 'self'", "frame-ancestors 'none'",
  ].join("; ");
  const headers = new Headers(req.headers); headers.set("Content-Security-Policy", rules); // Next reads the mark from here
  const res = NextResponse.next({ request: { headers } }); res.headers.set("Content-Security-Policy", rules); return res;
}
export const config = { matcher: "/((?!api/|_next/static|_next/image|icon.svg|icons/|apple-icon|manifest.webmanifest).*)" };
