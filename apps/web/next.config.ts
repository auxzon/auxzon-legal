import type { NextConfig } from "next";

const config: NextConfig = {
  poweredByHeader: false,
  // Next cuts forwarded uploads at 10 MB by default. The API's own limit is 25 MB per file; this only has to be above it.
  experimental: { proxyClientMaxBodySize: "40mb" },
  // The browser only ever talks to this site, so the sign-in cookie never crosses to another address.
  rewrites: async () => [{ source: "/api/:path*", destination: `${process.env.API_URL ?? "http://localhost:4000"}/api/:path*` }],
  headers: async () => [{
    source: "/:path*",
    headers: [
      { key: "Content-Security-Policy", value: "frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'" },
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "Referrer-Policy", value: "no-referrer" },
      { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" },
      { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
    ],
  }],
};
export default config;
