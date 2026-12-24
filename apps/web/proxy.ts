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
  // A visitor who has not signed in sees the website at the front door. This only picks a page: the API decides who may read anything.
  const at = req.nextUrl.pathname, known = req.cookies.getAll().some((c) => c.name.endsWith("auxzon_session"));
  if (at === "/welcome" && !known) return NextResponse.redirect(new URL("/", req.url), 308);
  const res = at === "/" && !known ? NextResponse.rewrite(new URL("/welcome", req.url), { request: { headers } }) : NextResponse.next({ request: { headers } }); res.headers.set("Content-Security-Policy", rules); return res;
}
export const config = { matcher: "/((?!api/|_next/static|_next/image|icon.svg|icons/|site/|robots.txt|apple-icon|manifest.webmanifest).*)" };
