# Auxzon Legal: full product plan

Written 23 December 2026. Change it when advocates prove it wrong.

## Why we are building this

An advocate explains the same case again and again: to juniors, to interns, to a general AI chat that forgets it. Then someone reads hundreds of pages by hand to build a list of dates, and types a draft from an old file.

Auxzon Legal should **know the case**. The advocate uploads the bundle once. After that the software can answer from it, list its dates, find its contradictions and write a first draft in the firm's own format, and it shows the exact page behind every statement.

**What makes it different from research tools and AI chat:**

1. It works from the client's own papers, including scanned Malayalam ones.
2. Every quote is checked by the program against the page. The AI does not mark its own work.
3. It drafts in the firm's format, and an advocate approves.
4. One firm's data cannot reach another firm. The database enforces this.

**First customer:** single advocates and small litigation firms in Kerala, civil and property work first.

**What it is not:** a law firm, a source of legal advice to the public, or a predictor of judgments.

## Where we are

| | State |
| --- | --- |
| Sign-up, two-step sign-in, team, five roles | Built and tested |
| Cases, people on a case, restricted cases, encrypted storage, activity log | Built and tested |
| Reading documents, with AI for scans | Built. Accuracy not measured |
| Chronology, questions, drafting | Built. Tested only with a stand-in AI |
| Clients, consultation notes, fees, hearings, orders, tasks, knowledge base, client updates | Built and tested. The AI parts only with a stand-in |
| Export, deletion, backups, alerts | Built and tested on test data. Not running on real servers |
| Sample case, AI usage and allowance, plans and trial | Built and tested |
| Our own security and AI code audit | Done. It does not replace the outside security test |
| Real AI test, advocates' ratings | Not done |
| Hosting, lawyer's review, outside security test | Not done |
| Payments and GST invoices | Built. Tested only with a stand-in payment company |
| Legal research | The firm's own library, research answers and citation check are built and tested with a stand-in. No licensed judgment source |
| Real users | Not started |

## The whole product

| Part | What it includes | Step |
| --- | --- | --- |
| Document reading | PDF, Word, photos, Malayalam and English scans, correction beside the page image, document type, search | 1 |
| Case intelligence | Chronology, people and roles, facts in dispute, contradictions, weaknesses, missing papers, summary | 2 |
| Ask the case | Questions answered from this case only, with page links | 3 |
| Drafting | Firm templates, first draft, sources, comments, versions, comparison, approval, Word and PDF | 4 |
| Safety and hosting | Everything needed before real client papers | 5 |
| Practice management | Clients, hearings, deadlines, tasks, intern review, reminders, firm knowledge base | 6 |
| Legal research | Acts, Supreme Court and High Court judgments, checked citations | 7 |
| Business | Plans, payments, GST invoices, usage limits, support, our own admin panel | 8 |
| Growth | Translation, dictation, mobile, court-status alerts, private deployment, other states | 9 |

## Modules: what is built and what is next

Checked against the code on 25 December 2026. The order below comes before hosting and the real AI service, as Auxzon decided. Until then every module is built and tested with a stand-in for the AI.

| Module | Built | Missing |
| --- | --- | --- |
| Case intelligence | Upload, chronology, parties, disputes, points to check, questions with sources, type of case | |
| Drafting | 14 kinds, own formats, versions, comments, approval, list of all drafts, check of a draft made elsewhere | Outlines read by advocates of each field |
| Legal research | Library of judgments and Acts, search, research answers with three labels, citation check, list of judgments a draft names | A licensed source of judgments, search by meaning, old and new criminal laws side by side |
| Document intelligence | Reading scans, text beside the page, search, summary and type of each paper, comparing two papers, clause review of agreements | |
| Case strategy | Points to check, contradictions, missing papers, strengths and weaknesses, evidence gaps, likely arguments against, questions for witnesses, points of law to check | |
| Clients | Contacts, conflict check, updates, notes of calls and meetings with an AI summary, time, expenses, fee notes, payments | Tax on fee notes, after an accountant has said what is needed |
| Courts and hearings | Calendar, results, reminders, reading orders, filing deadlines confirmed by an advocate | Usual periods checked by an advocate, cause list from a permitted source |
| Juniors and interns | Tasks, handing in, review | Case brief and judgment summary as a starting point |
| Knowledge base | Paragraphs, checklists, research, judgments, approval | |
| Malayalam and English | Reads both, writes to clients in both, translates papers for reading, dictation without a service behind it | A speech service, translations judged by advocates, Malayalam help and interface |
| Platform | Roles, activity log, export, deletion, plans, health page, notifications, signed-in devices, profile, download permission | Passkeys |

**Build order**

- [x] New design, notifications, AI workspace, list of all drafts, progress of each case
- [x] Summary and type of each paper, comparing two papers, clause review
- [x] Case strategy
- [x] Legal research library and citation check
- [x] More kinds of draft, and analysis of an existing draft
- [x] Consultation notes, record of contact, fee notes and time
- [x] Translation and dictation (a speech service still has to be chosen)
- [x] Signed-in devices, profile, download permission

## Steps

Each step ends with a test. We do not start selling a step that has not passed its test.

### Step 1. Read documents

- [x] Extract text page by page from PDF, Word and text files, in a separate locked-down process
- [x] Detect scans, and old Malayalam fonts that come out as wrong letters
- [x] AI transcription of those pages in the original language, with `[unclear]` where unreadable
- [x] Page image beside the text, so a person can correct it. Record who corrected what
- [x] Encrypt page text with the document's own key
- [x] AI off by default for each case. A senior or partner turns it on. Any paper can be kept from the AI
- [x] Log every sending of pages to the AI
- [x] Background jobs with progress and retry
- [x] Record the AI cost of every job

The building is done. The measuring below is not.

**Done when:** on at least 100 real-looking pages (clean scan, poor scan, handwriting, Malayalam, English, mixed) we have measured the reading errors for each kind, and advocates say which kinds are good enough to use.

### Step 2. Chronology and points to check

- [x] Events with date, short text, who asserts it, and quoted sources
- [x] Automatic check of each quote against its page: found, found only in an AI reading of a scan, or not found
- [x] Click a source, see the page with the words marked
- [x] Accept, edit, reject or add events. A new run never overwrites reviewed ones
- [x] Contradictions, weaknesses, missing papers, possible deadlines (always "to be confirmed")
- [x] Parties, facts in dispute, one-page case summary
- [x] Export to Word

The building is done, and tested only with a stand-in AI. The measuring below is not.

**Done when:** advocates have made a chronology by hand for 10 test bundles, and we have measured what the AI missed and what it got wrong against theirs. No false quote is ever shown as found.

### Step 3. Ask the case

- [x] Questions in English or Malayalam, answered from this case's papers only
- [x] Page source after each fact. "The papers do not say" when they do not
- [x] Search across the case. Large bundles are searched before answering. The search runs in memory over the decrypted pages instead of pgvector: pgvector would need a second AI company to receive the papers, and a readable copy of encrypted text in the database
- [x] Saved questions, visible only to people on the case

The building is done, and tested only with a stand-in AI. `npm run eval` asks the real one the fixed questions, and has not been run yet.

**Done when:** a fixed set of questions, including ones with no answer in the papers, is run after every change, and attempts to reach another case or obey instructions hidden in a document all fail.

### Step 4. Drafting

- [x] Firm templates, uploaded as Word files and approved by a partner
- [x] First set: written statement, plaint, legal notice, reply notice, affidavit, interim application
- [x] Draft uses accepted events. Each factual paragraph has its source. Gaps are marked, not guessed
- [x] "Do not quote" papers never cited
- [x] Editor, versions (AI, junior, senior, final), comparison, approval by a named advocate
- [x] Word export in Indian court layout. Original files never changed
- [x] Comments, PDF export, adding a source by hand, and the firm's own letterhead and fonts
- [ ] Advocates rate drafts from the test bundles, and the time is measured

Tested only with a stand-in AI so far.

**Done when:** advocates rate drafts from the test bundles, and we have measured the time from bundle to a draft fit for review, with and without the product.

Next, add bail applications, family petitions, agreements and written submissions, in the order pilot firms ask.

### Step 5. Ready for real client papers

No real client paper goes in before this is complete.

- [x] Test server setup: one command to install, update, back up and restore, tested in containers. See `DEPLOY.md`
- [ ] Test server running in India, with a real name, mail service and bucket
- [ ] Production hosting in India, separate from the test system
- [ ] AI processing under a business contract, with no training on our data (see decision 2)
- [x] Changing the master key, while the app is in use
- [ ] Master key in a managed key service (needs the hosting choice)
- [x] Malware scan of uploads
- [x] Encrypted database backups, with restore and a check of the result, tested on test data
- [ ] Backups running daily on the real servers, stored files copied too, and one real restore done there
- [x] Case and firm export, deletion after a waiting time, retention periods
- [x] Alerts by email, and an address for an outside uptime monitor
- [x] Uploaded files are opened in a container with no network, keys or storage, each as a different user
- [x] First version of the incident plan, [INCIDENT.md](INCIDENT.md)
- [ ] Uptime monitor running, server logs kept in India, incident plan checked by the lawyer, filled in and practised
- [x] Support staff cannot open customer cases in the app without the firm's permission, for one case, time-limited and logged
- [ ] Same for people who run the servers: no standing access to the database and master key together (needs the hosting choice)
- [ ] Outside penetration test, including attacks on the AI through documents. Serious findings fixed
- [ ] Terms, privacy notice and data-processing agreement written by a lawyer

**Done when:** the list is complete and a lawyer has signed off the documents.

**Then the pilot:** 3 to 5 advocates and 1 or 2 small firms, free or at a token price, using real cases with their clients' interests protected. Talk to each one weekly. **Go on only if most use it every week without being reminded and say they would pay.** If not, fix the first four steps instead of adding features.

### Step 6. Run the practice

- [x] Client records linked to cases, conflict-of-interest check when adding a client or an opponent
- [x] Hearing calendar and daily list, reminders by email (no case details in the message)
- [ ] Reminders by WhatsApp (needs a Meta business account and approved message texts)
- [x] Next date and directions read from an uploaded order, confirmed by a person before it becomes a reminder
- [x] Tasks for juniors and interns, submit, review, return with comments
- [x] Firm knowledge base: approved drafts, clauses, research notes
- [x] Client update drafted by AI, sent only after approval
- [x] Fee notes and time records

**Done when:** a pilot firm runs its week from the calendar and task list.

### Step 7. Legal research

- [ ] Acts and rules, with the date each version applied. Old and new criminal laws side by side
- [ ] Supreme Court and Kerala High Court judgments first, then other High Courts
- [ ] Search by words and by meaning, paragraph links to the source
- [x] Three labels that never mix: **verified authority**, **AI analysis**, **unverified lead**
- [x] List of the judgments a draft names, each unverified until an advocate confirms it
- [x] Citation check for any draft, against the firm's own library: does the judgment exist, and does the quoted paragraph say that?
- [x] "No binding authority found" as a normal answer
- [x] The firm's own note on later treatment, shown wherever the judgment is used
- [ ] Later-treatment warnings (overruled, distinguished) only with a reliable source

**Done when:** advocates have scored a fixed set of research questions, and no invented judgment is ever shown as verified.

**Sources to settle first:** public judgment collections exist under a CC-BY-4.0 licence, and Indian Kanoon sells an API. Get the terms checked before building on either. Do not copy headnotes from commercial reports.

### Step 8. Sell it

- [x] Monthly AI allowance for each firm, with a warning before the limit
- [x] Plans, trial and seats, set by our support team
- [x] Choosing a plan, monthly payment, renewals, failed payments, cancellation with full export and GST invoices, against a stand-in for the payment company
- [ ] A real Indian payment company: UPI Autopay and cards. Needs a contract, prices and our GST registration
- [ ] Accountant checks the invoice, tax rate, service code and reporting
- [x] Refunds and credit notes, yearly plans, extra places
- [ ] Bank transfer for firms
- [x] For us: each firm's AI use and cost, without case content
- [x] System health page for our own team: each part, background work and the last backup
- [x] Sample case that a new firm can add in one click
- [x] English help inside the app
- [x] Product website, in English. Prices come after the pilot
- [ ] Terms and privacy notice on the website, once the lawyer has written them
- [ ] Malayalam help, support desk
- [ ] Malayalam interface

**Done when:** a new advocate can sign up, pay and finish a first chronology without our help.

### Step 9. Grow

- [x] Malayalam and English translation, marked as unofficial
- [ ] Malayalam dictation: the app is ready for it, and a speech service has to be chosen and connected
- [x] Scanning paper with a phone camera, and the app on the phone's home screen
- [ ] Test on real phones, find the edges of the page, work without a connection
- [ ] Case-status and cause-list alerts, only through a permitted source
- [ ] Single sign-on, dedicated hosting, on-premises option for large firms
- [ ] Tamil, Kannada and Hindi, then other states

## Who does what

| Work | Who | From |
| --- | --- | --- |
| Building the product | Claude with a developer who reviews every change | Now |
| Interviews and test bundles | Auxzon, with your advocate friend first, then 5 to 10 advocates | Now |
| Judging AI output | 2 practising advocates, paid for their time | Step 1 |
| Privacy, terms, licences | A technology lawyer | Step 1 |
| Hosting, backups, alerts | A developer with cloud experience | Step 5 |
| Penetration test | An outside firm | Step 5 |
| Sales and support | Auxzon | Pilot |

There are no calendar dates here because the pace depends mostly on people: advocates' time, the lawyer, the penetration test and the pilot. Set dates once those people are named.

## Plans to sell

Set prices after the pilot, from measured cost and what advocates say.

| Plan | For | Limits by |
| --- | --- | --- |
| Solo | Single advocate | Pages read and drafts a month |
| Professional | Busy advocate with a clerk or junior | More pages, 3 people |
| Firm | Small and medium firms | Seats, with a shared page allowance |
| Private | Large firms | Contract, own hosting |

Main costs to measure from step 1: AI cost per page read, per chronology and per draft. RBI's 2026 e-mandate rules let recurring payments up to ₹15,000 go through without a fresh approval each time, so keep monthly plans below that and invoice larger firms.

## How we judge it

| Measure | Target |
| --- | --- |
| False quote shown as found | 0 |
| Invented judgment shown as verified | 0 |
| Data seen by the wrong firm or person | 0 |
| Important events missed in a chronology | Set after the first 10 bundles |
| Time from bundle to draft fit for review | Set after measuring the manual time |
| Pilot users active each week | More than half |
| AI cost as a share of the plan price | Set after the pilot |

## Main risks

| Risk | What we do |
| --- | --- |
| Poor reading of old or handwritten Malayalam papers | Measure early in step 1. Show the page image. Let people correct. Say plainly what does not work |
| Advocates trust the AI too much | Sources beside every fact, unchecked items marked, approval by a named advocate |
| A data leak | Database-enforced separation, tests on every change, outside penetration test before real papers |
| Clients object to AI | AI off by default for each case, papers can be kept from the AI, clear wording for client consent |
| Large research companies add the same features | Win on Malayalam papers, the firm's own formats and Kerala practice |
| Building too much before anyone pays | Pilot decision after step 5 |
| Law changes: most data-protection duties are scheduled for 13 May 2027 | Build to them now, have the lawyer confirm dates |

## Decisions needed

1. **First practice area.** Recommended: civil and property suits.
2. **Where the AI runs.** Recommended for production: Claude through Amazon Bedrock's India option, which AWS says routes only between Mumbai and Hyderabad. Confirm the model and terms at that time. Development can use the direct API with invented papers only.
3. **Who are the first five advocates?** Your friend plus four.
4. **Who is the developer reviewing the code, and the lawyer?**

## Technology

Kept: Next.js, NestJS, PostgreSQL with row-level security, encrypted S3 storage. Added when a step needs it: pgvector (step 3), a separate search engine (step 7, only if PostgreSQL is not enough). Not planned: training a model on client papers, running our own AI models before a customer needs it, many small services.

## References

- [AWS: Claude through India cross-region inference](https://aws.amazon.com/blogs/machine-learning/amazon-bedrock-expands-claude-model-availability-to-india-cross-region-inference/)
- [Supreme Court judgments, open data](https://registry.opendata.aws/indian-supreme-court-judgments/) and [High Court judgments, open data](https://registry.opendata.aws/indian-high-court-judgments/)
- [Indian Kanoon API terms](https://api.indiankanoon.org/terms/)
- [RBI e-mandate framework, 2026](https://www.rbi.org.in/Scripts/FS_Notification.aspx?Id=13374)
- The CERT-In and data-protection points come from the original strategy note and still need the lawyer's confirmation.
