import type { MetadataRoute } from "next";
import { open, PAGES } from "@/lib/site";
export const dynamic = "force-dynamic";
/** The app itself is never for search engines. */
export default function robots(): MetadataRoute.Robots { return { rules: { userAgent: "*", ...(open() ? { allow: ["/$", "/site/", "/_next/static/", ...PAGES.map(([p]) => p)] } : {}), disallow: "/" } }; }
