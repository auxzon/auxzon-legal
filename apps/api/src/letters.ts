import type { Q } from "./db";

export type Lang = "en" | "ml";
export const TODO = "[Write what happened here]";
const subject = (l: Lang, firm: string) => (l === "ml" ? `നിങ്ങളുടെ കേസിനെക്കുറിച്ച് - ${firm}` : `An update on your case from ${firm}`);
/** The greeting and the end are added here, so that the client's name is not given to AI. */
export const letter = (l: Lang, name: string, body: string, firm: string) => ({ subject: subject(l, firm), text: l === "ml" ? `പ്രിയപ്പെട്ട ${name},\n\n${body}\n\nനന്ദിയോടെ,\n${firm}` : `Dear ${name},\n\n${body}\n\nRegards,\n${firm}` });
/** Added under every email, and shown to whoever approves it. */
export const foot = (firm: string, by: string) => `\n\n--\nSent for ${firm} through Auxzon Legal. Reply to this email to write to ${by}.`;
/** What people have entered about the case's dates: the hearing it is about, and the dates ahead. */
export async function hearingFacts(q: Q, m: string, hearing: string | null) {
  const [h] = hearing ? await q("select id, on_date::text as date, purpose, result from hearings where id = $1 and matter_id = $2", [hearing, m]) : [];
  return { hearing: (h ?? null) as { id: string; date: string; purpose: string; result: string } | null, next: await q("select on_date::text as date, to_char(at, 'HH24:MI') as time, purpose, place from hearings where matter_id = $1 and on_date >= today_india() and result = '' order by on_date, at nulls last limit 3", [m]) as { date: string; time: string | null; purpose: string; place: string }[] };
}
