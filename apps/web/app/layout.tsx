import "@fontsource-variable/anek-malayalam";
import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = { title: "Auxzon Legal", robots: { index: false } };
export default function Layout({ children }: { children: React.ReactNode }) { return <html lang="en"><body>{children}</body></html>; }
