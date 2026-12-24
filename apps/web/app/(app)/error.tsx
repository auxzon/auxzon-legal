"use client";
import { TriangleAlert } from "lucide-react";
import { Empty, Head, Panel } from "@/lib/ui";
/** Shown in place of one page. The menu keeps working. */
export default function Broken({ reset }: { reset: () => void }) { return <><Head title="Something went wrong" /><Panel><Empty icon={TriangleAlert} title="This page could not be shown"><p>Nothing you saved is lost. Try again, or open another page.</p><button className="primary" onClick={reset}>Try again</button></Empty></Panel></>; }
