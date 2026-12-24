import type { Metadata } from "next";
import { open, Site } from "@/lib/site";
import "./site.css";

export function generateMetadata(): Metadata { return { robots: { index: open(), follow: open() } }; }
export default function Layout({ children }: { children: React.ReactNode }) { return <Site>{children}</Site>; }
