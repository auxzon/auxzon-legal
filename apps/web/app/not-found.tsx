import Link from "next/link";
import { Card } from "@/lib/ui";
export default function Missing() { return <Card title="Page not found"><p>There is no page at this address. It may have been typed wrongly, or the page has moved.</p><p><Link className="button primary block" href="/">Go to the dashboard</Link></p></Card>; }
