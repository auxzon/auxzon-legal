import type { Metadata } from "next";
import Link from "next/link";
import { Shot, Start } from "@/lib/site";

export const metadata: Metadata = { title: "Auxzon Legal: from the case bundle to the first draft", description: "Case software for advocates in Kerala. Upload the bundle, get a chronology with the page behind every date, and a first draft in your firm’s own format." };

const ALSO = [
  ["Malayalam and English", "Reads typed papers in both. Scans and old Malayalam fonts are read by AI and shown beside the page, so you can correct them. Papers can be translated either way for reading, with the original beside each page."],
  ["Hearings and dates", "A calendar for the firm, results with the next date, and an email the evening before."],
  ["Work for juniors and interns", "Give a task on a case, see it handed in, then approve it or send it back with comments."],
  ["Clients", "A conflict check across the firm, notes of every call and meeting, and updates that go out only after an advocate approves them."],
  ["Time and fee notes", "Each person’s time and expenses, numbered fee notes as PDFs, and what is still to be paid."],
  ["Your own knowledge", "Standard paragraphs, checklists and research, open to the firm once a partner approves them."],
  ["Papers from your phone", "Photograph the pages in court. They become one PDF in the case."],
] as const;
const ASKED = [
  ["Does it replace the advocate?", "No. It prepares the reading and the first draft. An advocate checks every entry and approves every draft."],
  ["Can AI make mistakes?", "Yes. It can miss a fact or read one wrongly. That is why each statement carries its page, and why nothing is used in a draft until a person accepts it."],
  ["Does it find judgments for me?", "Not yet. If a text names a judgment, it is marked “Not verified” until an advocate records where they read it."],
  ["Can I use it without AI?", "Yes. AI is off for each case until a partner or senior allows it. Documents, search, chronology, drafts, hearings and tasks work by hand too."],
  ["Is it only for firms?", "No. An advocate who works alone can use all of it."],
] as const;

export default function Welcome() {
  return <>
    <section className="hero"><div className="in"><h1>From the case bundle to the first draft, with the page behind every fact</h1>
      <p>Auxzon Legal is case software for advocates in Kerala. Upload the papers once. It lists the dates, answers questions from the file and prepares a first draft in your firm’s own format. You check and approve.</p>
      <p className="acts"><Link className="button primary" href="/signup">Start a free trial</Link><Link className="button" href="/how">See how it works</Link></p><p className="fine">Free for 30 days. No payment details.</p>
      <Shot name="chronology" w={1280} h={760} phone={620} first alt="The chronology of an invented case. Each event shows its date, its source paper and page, the exact quote, and whether an advocate has accepted it." /></div></section>
    <section className="band"><div className="in duo"><div><h2>Ask the file, not your memory</h2><p>Ask in English or Malayalam. The answer comes only from that case’s papers, and each line names its page with the exact words.</p><p>If the papers do not say, it tells you so.</p></div>
      <Shot name="ask" w={732} h={430} phone={560} alt="A question about an invented case, answered in separate lines. Each line links to a paper and page and shows the quoted words, some in Malayalam." /></div></section>
    <section className="band"><div className="in duo flip"><div><h2>A first draft in your own format</h2><p>Written statements, plaints, notices, affidavits and applications, from the facts you have accepted and the Word format your firm already uses.</p><p>Gaps are marked, not filled with guesses. Every version is kept, and it goes to Word or PDF.</p></div>
      <Shot name="draft" w={736} h={540} phone={560} alt="Part of a written statement in an invented case, with numbered paragraphs and the sources of each." /></div></section>
    <section className="band"><div className="in"><h2>The rest of the day’s work, in the same place</h2><dl className="also">{ALSO.map(([t, d]) => <div key={t}><dt>{t}</dt><dd>{d}</dd></div>)}</dl></div></section>
    <section className="band"><div className="in duo even"><div><h2>Your clients’ papers stay your clients’ papers</h2><p>The database itself keeps firms apart, so one firm cannot open another’s files. Papers are encrypted before they are stored, and each person sees only their own cases.</p><p>We do not train AI on your papers.</p><p><Link href="/security">Read how it is protected, and what is not done yet</Link></p></div>
      <div><h2>Questions advocates ask</h2><div className="asked">{ASKED.map(([q, a]) => <details key={q}><summary>{q}</summary><p>{a}</p></details>)}</div></div></div></section>
    <Start title="Look around with a sample case">Add an invented case in one click. It has papers, a chronology, answers and a draft, and uses no AI.</Start>
  </>;
}
