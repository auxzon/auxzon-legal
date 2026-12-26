import type { Metadata } from "next";
import Link from "next/link";
import { contact, Start } from "@/lib/site";

export const metadata: Metadata = { title: "Plans | Auxzon Legal", description: "Free for 30 days for up to 5 people. What each plan includes and what happens when it ends." };

// The same figures as USUAL on the All firms page and storage_most() in the database.
const PLANS = [["Free trial", "30 days", "5", "5 GB"], ["Solo", "An advocate working alone", "1", "50 GB"], ["Professional", "A small office", "3", "200 GB"], ["Firm", "A larger office", "10, or more on request", "1,000 GB"]] as const;

export default function Plans() {
  const mail = contact();
  return <>
    <section className="lead-in"><div className="in"><h1>Plans</h1><p>Start free for 30 days with up to 5 people. No payment details are needed.</p><p className="acts"><Link className="button primary" href="/signup">Start a free trial</Link></p></div></section>
    <section className="band first"><div className="in"><div className="panel flush"><div className="grid"><table><thead><tr><th>Plan</th><th>For</th><th>People</th><th>Storage</th></tr></thead><tbody>{PLANS.map(([n, f, p, s]) => <tr key={n}><td><b>{n}</b></td><td data-l="For">{f}</td><td data-l="People">{p}</td><td data-l="Storage">{s}</td></tr>)}</tbody></table></div></div>
      <p className="under">Every plan has every feature. The amount of AI work each month differs by plan.</p></div></section>
    <section className="band"><div className="in rows"><h2>What it costs</h2><div><p>We have not set prices yet. We will set them after advocates have used it, and tell you before your trial ends. Nothing is charged by itself.</p>{mail && <p>Questions? Write to <a href={`mailto:${mail}`}>{mail}</a>.</p>}</div></div></section>
    <section className="band"><div className="in rows"><h2>When a trial or plan ends</h2><ul className="points"><li>Nothing is deleted.</li><li>You can still open, search, download and delete everything, and keep hearing and filing dates up to date.</li><li>New cases, papers, drafts, tasks and AI work stop until a plan is chosen.</li></ul></div></section>
    <Start title="Not sure yet?">Open an account and look through the sample case first.</Start>
  </>;
}
