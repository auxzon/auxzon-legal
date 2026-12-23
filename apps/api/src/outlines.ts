export const KINDS = ["written_statement", "plaint", "legal_notice", "reply_notice", "affidavit", "application"] as const;
export type DraftKind = (typeof KINDS)[number];
export const LABEL: Record<DraftKind, string> = { written_statement: "Written statement", plaint: "Plaint", legal_notice: "Legal notice", reply_notice: "Reply notice", affidavit: "Affidavit", application: "Interim application" };
/** These answer another paper, which is given to the AI in full. */
export const ANSWERS: Partial<Record<DraftKind, string>> = { written_statement: "plaint", reply_notice: "notice" };

const STYLE = `House style: call the parties by their role, such as "the plaintiff" and "the defendant". Dates as DD.MM.YYYY. Amounts as Rs. 10,00,000/-. Short paragraphs, one matter in each.`;
/** Plain outlines to start from. They are general and no court has settled them. A firm's own approved format is better. */
export const OUTLINE: Record<DraftKind, string> = {
  written_statement: `BEFORE THE [COURT]
[Suit number and year]
[Plaintiff] : Plaintiff
[Defendant] : Defendant
WRITTEN STATEMENT FILED BY THE DEFENDANT
1. Opening: the suit is not maintainable in law or on facts. All averments not specifically admitted are denied.
2. Heading: REPLY TO THE PLAINT. Answer each paragraph of the plaint in its order. Say what is admitted, what is denied, and why.
3. Heading: TRUE FACTS. The defendant's case in date order.
4. Heading: ADDITIONAL CONTENTIONS. Other defences that the facts support.
5. Prayer: dismiss the suit with costs.
Place, date, signature of the defendant and of counsel.
Heading: VERIFICATION. Verification by the defendant, with paragraph numbers left for the advocate.
${STYLE}`,
  plaint: `BEFORE THE [COURT]
[Suit number and year]
[Plaintiff, with age, parentage and address] : Plaintiff
[Defendant, with age, parentage and address] : Defendant
PLAINT
1. Description of the parties.
2. The facts that make up the cause of action, in date order.
3. The defendant's breach or wrong, and the demands made.
4. Cause of action: when and where it arose.
5. Jurisdiction of the court. Limitation. That no other suit is pending on the same matter.
6. Valuation and court fee, left for the advocate.
7. Reliefs, each on its own line.
Place, date, signature of the plaintiff and of counsel.
Heading: VERIFICATION.
Heading: SCHEDULE OF PROPERTY, if there is one.
Heading: LIST OF DOCUMENTS.
${STYLE}`,
  legal_notice: `[Date]
By registered post with acknowledgement due
To: [Name and address of the person receiving the notice]
LEGAL NOTICE
Opening: under instructions from my client [name and address], I give you this notice.
1. The facts in date order, in numbered paragraphs.
2. What the receiver did or failed to do.
3. The demand, stated exactly.
4. The time given to comply, and what will follow if they do not.
Signature of the advocate.
${STYLE}`,
  reply_notice: `[Date]
By registered post with acknowledgement due
To: [Name and address of the advocate who sent the notice]
REPLY NOTICE
Opening: under instructions from my client [name], I reply to your notice dated [date].
1. Answer each paragraph of the notice in its order. Say what is admitted and what is denied.
2. The true facts, in date order.
3. Answer to the demand.
4. That any proceedings will be defended at your client's cost and risk.
Signature of the advocate.
${STYLE}`,
  affidavit: `BEFORE THE [COURT]
[Case number and year]
[Party] : [Role]
[Party] : [Role]
AFFIDAVIT
I, [name], aged [age], [son or daughter of], residing at [address], do hereby solemnly affirm and state as follows:
1. Who the deponent is, and that they know the facts.
2. The facts, in date order, in the first person.
3. Why the order is sought, if the affidavit supports an application.
Closing: what is stated above is true to the best of my knowledge, information and belief.
Place, date and signature of the deponent.
Solemnly affirmed and signed before me: [left for the attesting officer].
${STYLE}`,
  application: `BEFORE THE [COURT]
I.A. No. [number and year] in [Case number and year]
[Party] : Petitioner
[Party] : Respondent
INTERLOCUTORY APPLICATION FILED UNDER [provision, left for the advocate]
1. The main case in one or two sentences, and its stage.
2. The facts that make the order necessary, in date order.
3. Why the order is urgent, and the harm if it is refused.
Prayer: the exact order sought, with interim relief if asked for.
Place, date, signature of the petitioner and of counsel.
${STYLE}`,
};
