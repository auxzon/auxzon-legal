export const KINDS = ["written_statement", "plaint", "affidavit", "application", "objection", "bail", "maintenance", "divorce", "submissions", "legal_notice", "reply_notice", "agreement", "opinion", "case_brief"] as const;
export type DraftKind = (typeof KINDS)[number];
export const LABEL: Record<DraftKind, string> = { written_statement: "Written statement", plaint: "Plaint", legal_notice: "Legal notice", reply_notice: "Reply notice", affidavit: "Affidavit", application: "Interim application",
  objection: "Reply or objection", bail: "Bail application", maintenance: "Maintenance petition", divorce: "Divorce petition", submissions: "Argument notes", agreement: "Agreement", opinion: "Legal opinion", case_brief: "Case brief" };
/** Papers that do not go to a court. */
export const OUTSIDE: readonly DraftKind[] = ["legal_notice", "reply_notice", "agreement", "opinion", "case_brief"];
/** These can rest on the advocate's instructions alone, before there is any dispute to put in a chronology. */
export const ALONE: readonly DraftKind[] = ["agreement"];
/** These answer another paper, which is given to the AI in full. */
export const ANSWERS: Partial<Record<DraftKind, string>> = { written_statement: "plaint", reply_notice: "notice", objection: "petition or application" };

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
  objection: `BEFORE THE [COURT]
[Case or application number and year]
[Party] : Petitioner
[Party] : Respondent
OBJECTION FILED BY THE RESPONDENT
1. Opening: the petition is not maintainable in law or on facts. All averments not specifically admitted are denied.
2. Answer each paragraph of the petition in its order. Say what is admitted, what is denied, and why.
3. The true facts, in date order.
4. Why the order asked for should not be made, and the harm to the respondent if it is.
Prayer: dismiss the petition with costs.
Place, date, signature of the respondent and of counsel.
${STYLE}`,
  bail: `BEFORE THE [COURT]
[Bail application number and year]
[Crime number and year, and police station]
[Name, age, parentage and address] : Petitioner / Accused No. [number]
State of [State], represented by the Public Prosecutor : Respondent
APPLICATION FOR BAIL FILED UNDER [provision, left for the advocate]
1. The crime registered, the offences alleged and the stage of the investigation. The offences and sections are left for the advocate if the facts do not give them.
2. The prosecution's case in short, stated as an allegation.
3. Whether the petitioner was arrested, when, and the time in custody. If not arrested, why arrest is feared.
4. The petitioner's answer to the allegation, as far as the facts go.
5. Grounds, one in each paragraph: roots in the place, family and work, health, cooperation with the investigation, recoveries already made, no need for further custody, no risk of absconding or of influencing witnesses. Use only those that the facts support.
6. Earlier bail applications and their result, and any earlier cases. Left for the advocate if the facts do not say.
7. That the petitioner will keep the conditions the court sets.
Prayer: release on bail on such conditions as the court thinks fit.
Place, date and signature of counsel.
${STYLE}`,
  maintenance: `BEFORE THE [COURT]
[Petition number and year]
[Name, age, parentage and address] : Petitioner
[Name, age, parentage, work and address] : Respondent
PETITION FOR MAINTENANCE FILED UNDER [provision, left for the advocate]
1. The relationship of the parties, the marriage and the children, with dates.
2. Where they lived together, and how and when they came to live apart.
3. How the respondent neglected or refused to maintain the petitioner.
4. That the petitioner cannot maintain themselves: income, property and work.
5. The respondent's work, income and property, and the source for each.
6. The monthly needs of the petitioner and of each child, item by item.
7. Any other case between the parties, and any maintenance already ordered or paid.
8. Jurisdiction of the court.
Prayer: the monthly sum for each person and from which date, interim maintenance and costs, each on its own line. The sums are left for the advocate if the instructions do not give them.
Place, date, signature of the petitioner and of counsel.
Heading: VERIFICATION.
Left for the advocate: the affidavit of assets and liabilities.
${STYLE}`,
  divorce: `BEFORE THE FAMILY COURT, [PLACE]
[O.P. number and year]
[Name, age, parentage and address] : Petitioner
[Name, age, parentage and address] : Respondent
PETITION FOR DISSOLUTION OF MARRIAGE FILED UNDER [provision, left for the advocate]
1. The marriage: date, place, the rites followed and any registration.
2. The status and address of each party before the marriage and now.
3. Where the parties last lived together, and the children with their dates of birth.
4. The facts that make up each ground, in date order, with time and place. The ground itself is left for the advocate.
5. When the parties came to live apart, and what was done to bring them together.
6. That the petition is not presented in collusion, and that there was no unnecessary delay.
7. Any earlier case between the parties and its result.
8. Jurisdiction of the court.
Prayer: dissolve the marriage, with any other relief asked for, each on its own line.
Place, date, signature of the petitioner and of counsel.
Heading: VERIFICATION.
${STYLE}`,
  submissions: `BEFORE THE [COURT]
[Case number and year]
[Party] : [Role]
[Party] : [Role]
ARGUMENT NOTES SUBMITTED ON BEHALF OF THE [ROLE]
1. The case in three or four sentences, and the stage it is at.
2. Heading: DATES THAT MATTER. The main dates in order, one in each paragraph.
3. Heading: POINTS FOR DECISION. The questions the court has to decide.
4. For each point, a heading, then the argument: what we say, the document and page that shows it, the other side's answer and why it fails.
5. The provision of law and the authority for each point, left for the advocate.
6. Heading: CONCLUSION. The order the court is asked to make.
Place, date and signature of counsel.
${STYLE}`,
  agreement: `[NAME OF THE AGREEMENT]
This agreement is made at [place] on [date] between
[Name, age or registration, and address], called the [First Party's role], and
[Name, age or registration, and address], called the [Second Party's role].
1. Heading: BACKGROUND. Why the parties are making this agreement, in short paragraphs.
2. Heading: TERMS. One matter in each clause: what each party will do or give, the price or fee and how it is paid, and the dates.
3. What each party confirms, such as title, authority, or freedom from debts and claims.
4. What happens on delay or breach, and how the agreement can be ended.
5. Tax, stamp duty, registration and other costs, and who bears them.
6. Notices, how disputes are settled, and which courts, left for the advocate.
7. That changes must be in writing and signed by the parties.
Heading: SCHEDULE. The property, goods or work, described fully.
Signatures of the parties, and of two witnesses with names and addresses.
House style: call the parties by the role the agreement gives them. Dates as DD.MM.YYYY. Amounts as Rs. 10,00,000/-, with the words after them. One matter in each clause.`,
  opinion: `[Date]
To: [Name and address of the client]
LEGAL OPINION
Subject: [the matter in one line]
1. Heading: WHAT WE WERE ASKED. The questions put to us.
2. Heading: PAPERS SEEN. The papers this opinion rests on.
3. Heading: FACTS. The facts in date order. Say where the parties differ.
4. Heading: WHAT THE PAPERS SHOW. For each question, what supports the client and what goes against, each with its paper.
5. Heading: THE LAW. Left for the advocate, question by question.
6. Heading: OPINION. Left for the advocate.
7. Heading: WHAT TO DO NEXT. Papers to collect, facts to confirm and steps to consider.
8. That the opinion rests only on the papers and facts named above.
Signature of the advocate.
House style: write to the client in plain words. Dates as DD.MM.YYYY. Amounts as Rs. 10,00,000/-. Short paragraphs.`,
  case_brief: `CASE BRIEF
[Name of the case, number and court]
For the office only. Not for the client or the court.
1. Heading: THE CASE IN SHORT. Three or four sentences: who the parties are, what is asked for, and which side is ours.
2. Heading: DATES THAT MATTER. The main dates in order, one in each paragraph.
3. Heading: OUR CASE. What our client says, and the document that shows each point.
4. Heading: THE OTHER SIDE'S CASE. What they say, and the document they rest on.
5. Heading: WHAT IS IN DISPUTE. Each disputed fact, with both versions.
6. Heading: WHAT THE PAPERS SHOW. What is on record for us and against us, plainly.
7. Heading: WHAT IS MISSING. Papers, dates and facts that still have to be found.
8. Heading: QUESTIONS OF LAW. Left for the advocate, one line for each question that the facts raise.
9. Heading: NEXT STEPS. Left for the advocate.
Prepared by and date.
House style: call the parties by their role. Dates as DD.MM.YYYY. Amounts as Rs. 10,00,000/-. Short paragraphs, plain words.`,
};
/** What is different about these when they are written. The rest are pleadings. */
export const ASIDE: Partial<Record<DraftKind, string>> = {
  bail: `Never write anything that admits the offence, that the petitioner was present, or that a thing was recovered from the petitioner. If the facts show any of these, write a gap line telling the advocate and leave it out of the document. Do not argue on the guilt of anyone else.`,
  maintenance: `These are private matters of a family. State an allegation only as the facts give it, without adding to it or making it stronger. Say no more about a child than the relief needs.`,
  divorce: `These are private matters of a family. State an allegation only as the facts give it, without adding to it or making it stronger. Say no more about a child than the relief needs.`,
  submissions: `This is argument on what is already on record. Name in the text the document and page that shows each fact. Meet the other side's best point openly. Where the argument needs a rule of law or an authority, write a gap line saying which one is needed.`,
  agreement: `This is not a court paper. Take the terms only from the instructions and the facts. Do not make up a price, a date, a period, a penalty or any other term. Where the outline needs a term that is not given, write a gap line. Each clause is a "para" line. Write it fair and clear for both parties, and write a gap line where a term may hurt our client.`,
  opinion: `This is advice to our client, not a court paper. Set out both sides, and say who says what. Facts from the "theirs" side belong in it, as what the other side says. If "record" facts go against our client, say so plainly in the document. State no rule of law, no view on who will win and no chance of success. Where the law or the opinion itself belongs, write a gap line saying which question the advocate must answer.`,
  case_brief: `This is a note for the office, not a court paper. Set out both sides, and say who says what. If "record" facts go against our client, say so plainly in the document. State no rule of law, no view on who will win and no advice. Where the law or a next step belongs, write a gap line saying which question the advocate must answer.`,
};
