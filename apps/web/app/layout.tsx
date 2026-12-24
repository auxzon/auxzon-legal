import "@fontsource-variable/ibm-plex-sans";
import "@fontsource-variable/anek-malayalam";
import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = { title: "Auxzon Legal", robots: { index: false } };
export const viewport: Viewport = { themeColor: "#ffffff", colorScheme: "light" };
// The security rules in proxy.ts need a new mark for each visit, so no page is built ahead of time.
export const dynamic = "force-dynamic";
export default function Layout({ children }: { children: React.ReactNode }) { return <html lang="en"><body>{children}</body></html>; }
