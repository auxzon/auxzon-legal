import type { Metadata } from "next";
import { Shot, Start } from "@/lib/site";

export const metadata: Metadata = { title: "How it works | Auxzon Legal", description: "Add the papers, check the chronology, approve the draft. What the software does at each step and what stays with the advocate." };

const STEPS = [
  ["Add the papers", "PDF, Word, photos and scans, up to 25 MB each. Text is taken out page by page. Pages that are scans or use an old Malayalam font are marked, and AI can read them if you allow it.", "Compare what was read with the picture of the page, and correct it."],
  ["Build the chronology", "It lists dated events, parties, facts in dispute, contradictions, weak points and missing papers. For each one it gives the paper, the page and the words.", "Accept, edit or reject each entry. Only accepted entries go further."],
  ["Ask questions", "It answers from that case’s papers alone and shows the page for each line.", "Open the page and read it before you rely on it."],
  ["Prepare the draft", "Choose the kind of document and your firm’s format. It writes from accepted entries, shows the source of each paragraph and marks what is missing.", "Edit, compare versions, comment, and approve under your own name."],
] as const;

export default function How() {
  return <>
    <section className="lead-in"><div className="in"><h1>How it works</h1><p>Four steps. In each one the software prepares, and an advocate decides.</p></div></section>
    <section className="band first"><div className="in"><ol className="stages">{STEPS.map(([t, does, you]) => <li key={t}><h2>{t}</h2><dl><div><dt>The software</dt><dd>{does}</dd></div><div><dt>You</dt><dd>{you}</dd></div></dl></li>)}</ol></div></section>
    <section className="band"><div className="in duo"><div><h2>Quotes are checked by the program, not by AI</h2><p>When AI gives a quote, the program looks for those words on that page. Found quotes are marked “Quote found”. If the words are not there, the entry says so.</p><p>Click any source to open the page with the words marked.</p></div>
      <Shot name="page" w={732} h={540} phone={560} alt="A page of an invented agreement beside its text, with the quoted words marked." /></div></section>
    <section className="band"><div className="in"><h2>What it does not do</h2><ul className="points"><li>It does not give legal advice or predict a judgment.</li><li>It does not come with a law report. It searches the judgments and Acts your firm adds, and a judgment that a text names stays “Not verified” until an advocate checks it.</li><li>It does not file anything in court or send anything to a client on its own.</li><li>It does not change your original papers.</li></ul></div></section>
    <Start title="Try it on the sample case">It is invented, complete and free to look through.</Start>
  </>;
}
