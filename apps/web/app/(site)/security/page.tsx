import type { Metadata } from "next";
import { Start } from "@/lib/site";

export const metadata: Metadata = { title: "Security | Auxzon Legal", description: "How client papers are kept apart, encrypted and recorded, what goes to the AI service, and what we have not done yet." };

const PARTS = [
  ["Who can open a case", [
    ["Firms are kept apart by the database", "The rule sits in the database, below the app, so a mistake in a page does not open another firm’s files."],
    ["People see their own cases", "Juniors, interns and assistants see only the cases they are added to. A partner can restrict a case further."],
    ["Two steps to sign in", "Everyone needs a password and a code from their phone. Making a partner or downloading everything needs a fresh code."],
    ["Our staff cannot look", "Support has no access to your cases. A partner can let them view one case for up to 3 days, and can end it at any time."],
  ]],
  ["How papers are kept", [
    ["Encrypted before storage", "Each paper is locked before it reaches the storage service, and each file is checked for malware first."],
    ["A record of who did what", "Opening, changing, downloading and approving are recorded. A check shows if any entry was altered."],
    ["Yours to take or delete", "A partner can download a case or the whole firm, or delete it. Deletion waits some days, so that a mistake can be stopped."],
  ]],
  ["What goes to AI", [
    ["Nothing, until you allow it", "AI is off for each case until a partner or senior turns it on. Any paper can be kept from AI even then."],
    ["Only what the work needs", "When it is on, the pages or entries needed for that request go to an outside AI service, Claude by Anthropic."],
    ["No training on your papers", "We do not use your papers to train AI."],
    ["AI decides nothing about access", "It gets text and returns text. It cannot open files, change permissions or send messages."],
  ]],
] as const;

export default function Security() {
  return <>
    <section className="lead-in"><div className="in"><h1>How client papers are protected</h1><p>What the software does today, in plain words, and what is still to be done.</p></div></section>
    {PARTS.map(([t, list], i) => <section key={t} className={i ? "band" : "band first"}><div className="in rows"><h2>{t}</h2><dl>{list.map(([h, d]) => <div key={h}><dt>{h}</dt><dd>{d}</dd></div>)}</dl></div></section>)}
    <section className="band"><div className="in rows"><h2>What is not done yet</h2><div><p>No software is free of risk, and we would rather you knew this before you decide.</p><ul className="points"><li>An outside company has not tested our security yet.</li><li>A lawyer has not yet reviewed our terms, privacy notice and data agreement.</li><li>We have not yet measured how accurate the AI is on real cases, scans or handwriting.</li></ul><p>Until the first two are done, use the sample case or invented papers only.</p></div></div></section>
    <Start title="See it for yourself">The sample case shows roles, sources and the activity log without any real papers.</Start>
  </>;
}
