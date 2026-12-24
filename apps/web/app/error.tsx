"use client";
import { Card } from "@/lib/ui";
export default function Broken({ reset }: { reset: () => void }) { return <Card title="Something went wrong"><p>This page could not be shown. Nothing you saved is lost.</p><p><button className="primary block" onClick={reset}>Try again</button></p><p><a href="/">Go to the dashboard</a></p></Card>; }
