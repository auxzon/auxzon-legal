import "@fontsource-variable/ibm-plex-sans";
import "@fontsource-variable/anek-malayalam";
import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = { title: "Auxzon Legal", robots: { index: false } };
export const viewport: Viewport = { themeColor: "#171d4b" };
export default function Layout({ children }: { children: React.ReactNode }) { return <html lang="en"><body>{children}</body></html>; }
