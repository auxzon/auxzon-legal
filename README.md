# Auxzon Legal

Case workspace for Indian advocates and law firms. The aim: upload a case bundle, get a chronology with page references, then a first draft in the firm's own format, with every statement traceable to a page and every result reviewed by an advocate.

**Status: in development, up to step 6 of the plan, with parts of step 8. It has not been tested with a real AI model or real users. Do not put real client papers in it yet.** See [Before real client data](#before-real-client-data).

## What works today

| Area | Included |
| --- | --- |
| Website | Home, How it works, Security and Plans, for visitors who are not signed in. It says what is not done yet and names no prices |
| Firms | Sign-up by email link, single advocates included |
| Sign-in | Password plus compulsory two-step codes, recovery codes, password reset, a 15-minute lock after five wrong tries, and an email to the owner when the password changes, a recovery code is used or codes are guessed |
| Team | Invitations, five roles, role changes, ending access at once. Making someone a partner, or resetting their two-step codes, needs a fresh code |
| Cases | Create, edit, close, assign people, restrict to assigned people only |
| Dashboard | Hearings of the next two weeks, progress of each case, your tasks, past dates with no result, papers that need reading or checking, recent work and AI use for partners, and the first steps for a new firm |
| AI workspace | One place to ask the papers of a case or start any AI work on it |
| Drafts | Every draft in the cases you can open, and which still need approval |
| Notifications | The bell lists hearings today and tomorrow, tasks, work to review, failed files and drafts to approve. It is worked out from the cases and nothing is stored |
| Case overview | Where the papers, chronology and drafts stand and what is left to do, with the next hearing, open tasks, parties and people |
| Quick search | Ctrl K or the box at the top finds a case, client, paper or task by name, and opens any page |
| Documents | PDF, Word, text and images up to 25 MB, encrypted before storage, "do not quote" flag |
| Reading | Text page by page from PDF, Word and text files. Scans and old Malayalam fonts are spotted and can be read by AI, then checked beside the page picture |
| Chronology | Events, points to check, parties, disputes and a summary, made by AI or by hand. Every quote is checked against its page. People accept, edit or reject each entry. Export to Word |
| Strategy | Strengths and weaknesses, the other side's arguments, gaps in the evidence, questions for witnesses and points of law to check, seen from our side. An advocate accepts, edits or rejects each one. Export to Word |
| Ask | Questions in English or Malayalam, answered only from the case's own papers with a checked source for each fact. Answers are kept for the people on the case |
| Search | Finds pages by their words, in English or Malayalam, without AI |
| Drafts | Fourteen kinds in the firm's own format, from accepted entries only: written statement, plaint, affidavit, interim application, reply or objection, bail application, maintenance and divorce petitions, argument notes, notices, agreement, legal opinion and case brief. Sources for each paragraph, gaps marked, every version kept, comparison, comments, approval by a named advocate, export to Word and PDF |
| Formats | The firm's own formats from Word files, with letterhead, footer, font and margins. A partner approves each one before it is used |
| AI control | Off for each case until a partner or senior allows it. Any paper can be kept from AI |
| Clients | Contact details, the cases they are on, and a conflict check over the whole firm that also finds other spellings of a name |
| Calendar | Hearings by month and day, a list to print, results with the next date, past dates with no result, and an email the evening before. Filing deadlines, entered as a date or counted from one, that count for reminders only after an advocate confirms exactly that date. A direction in a court order can be added as one |
| Reading orders | AI suggests the next date and the court's directions from an order, each with its quote. A person confirms them before they reach the calendar |
| Paper review | A summary and a type for each paper, a review of an agreement's clauses, and a word-for-word comparison of two papers. An advocate marks the AI's work as checked |
| Storage | 5 GB on trial, 50 GB for a single advocate, 200 GB for a professional plan and 1,000 GB for a firm. Partners see how much is used |
| Plans | A new firm gets a 30-day trial for 5 people. Our support team sets the plan, last day, places and AI allowance. When a plan ends, the firm keeps everything it has and only new work stops |
| Payments | Monthly payment, GST invoices, failed payments and cancelling, tried with a stand-in only. No real payment company is connected |
| AI usage | Partners see what the firm used each month. A monthly allowance stops new AI work when it is used up, with a warning at 80%. Our support team sees the cost for each firm and can change its allowance |
| Check of a draft | A draft written elsewhere, compared with the accepted entries and the paper it answers: what differs, what nothing supports, what may hurt the client, what is left out, and the judgments it names |
| Sample case | An invented case with papers, chronology, answer, draft, dates and a task, to look around without real papers or AI. Added in one click and deleted at once |
| Judgments cited | Each draft lists the judgments it names. All are "Not verified" until an advocate says where they read them. Answers and chronology entries that name one carry the same mark. Beside each, the app says whether the firm's library has it, and on which page the quoted words are |
| Judgments and Acts | The firm's own law library: files with court, date, citation, subject and later treatment, checked against their source by a partner or senior. Search by name, court, year, citation or the words inside, in English or Malayalam. A summary of one judgment by AI, with the page for each line, marked unchecked until an advocate checks it. It starts empty |
| Legal research | Questions of law answered by AI only from that library, with the passage and page for each point and three labels: verified authority, AI analysis, unverified lead |
| Translation | A paper from Malayalam to English or back, page by page beside the original. The app points out figures that differ, and an advocate checks each page. Unofficial, and marked so |
| Dictation | Speaking into the notes of a meeting, a hearing result, a task or the instructions for a draft. **No speech service is connected yet**, so the button is hidden |
| Account and devices | Profile, change of email address, a list of devices that are signed in, and an email when a new browser is used |
| Downloads | A partner decides for each person whether they may download files |
| Knowledge base | Standard paragraphs, checklists, research, judgments and sample drafts for the whole firm. A partner approves each entry before others see it |
| Client updates | A message to the client after a hearing, in English or Malayalam, drafted by AI or by hand, and sent by email only after a partner or senior approves it |
| Calls and meetings | Notes of every call, meeting and message with a client, some for lawyers only. AI can put rough notes in order, with the words each line rests on, and an advocate checks it |
| Time and fees | Each person's time and expenses, fee notes with a number and a PDF, payments, advances and what is still to be paid |
| Tasks | Work given to someone on a case, handed in, then approved or returned with comments |
| Activity log | Who did what, with a check that detects altered entries |
| Data | Download of a whole case or firm, deletion after a waiting time that a partner can stop, a list of closed cases past the firm's own period |
| Support access | Off. A partner can let our support team look at one case, for up to 3 days, without changing anything |
| Scan pages | Photos from a phone, joined into one PDF, with turning, moving and taking again |
| Help | Short guides inside the app, opened from any page at the part that fits it |
| Alerts | Email when the scanner, storage, a backup or background work fails |

An earlier clickable prototype, on an invented case, is in [`prototype/`](prototype).

## Try it on your computer

You need [Node.js](https://nodejs.org) 22 or later and nothing else.

```bash
npm install
```

```bash
npm run local
```

On Windows you can open `Start on Windows.cmd` instead of typing the two commands.

The first start takes a few minutes. Then open http://localhost:3000/signup.

- The sign-up link is printed in the same window, because no email is sent.
- Signing in needs an authenticator app on your phone, such as Google Authenticator.
- AI is off and payments are pretended. The sample case on the Cases page shows finished AI work.
- **Use invented papers only.** This is for trying the app, and is not a safe place for client data.
- Everything stays on your computer, in `.local/` and `.data/`. Delete both to start again from nothing.

## Run it for development

You need Node 22 or later and Docker (or your own PostgreSQL 16).

```bash
npm ci
docker compose up -d
cp .env.example .env
```

Put a key in `.env` as `MASTER_KEY`:

```bash
openssl rand -base64 32
```

Create the tables, then start the API and the web app in two terminals:

```bash
npm run migrate
npm run dev:api
npm run dev:web
```

Open http://localhost:3000. Without a mail server, emails such as the sign-up link are printed in the API's terminal.

## Turn on AI

AI is off until you set `AI_PROVIDER=claude`, `ANTHROPIC_API_KEY`, `AI_MODEL`, `AI_PRICE_IN` and `AI_PRICE_OUT` in `.env`, or in `.local/settings.env` if you use `npm run local`. The two prices are the model's price in US dollars for a million tokens, in and out. **Use invented papers only for now.** Page pictures, for a chronology or a question the text of the case, and for a draft the accepted entries, the format, your instructions and the paper being answered, then go to Anthropic's API, and some models keep requests for up to 30 days, so check the terms of the model you choose. If a safety filter declines a page, Anthropic retries it on another of its own models.

## Test

The tests wipe the database they are given, and refuse one without `test` in its name. They also create and drop a second one, with `_copy` added to the name. They use a stand-in AI and scanner and send nothing outside. The backup test needs [age](https://github.com/FiloSottile/age) and the PostgreSQL 16 client tools.

```bash
docker compose exec postgres createdb -U auxzon_owner auxzon_test
TEST_DATABASE_URL=postgres://auxzon_owner:dev-owner@localhost:5432/auxzon_test npm test
```

To put the fixed questions in `apps/api/eval/questions.ts` to the real AI, have it read a few invented orders, write two messages to a client, summarise two papers, review the clauses of two, work out a strategy, answer five questions of law on invented judgments, check a draft with mistakes put into it, draft a written statement, an opinion and an agreement, and put the notes of a talk with a client in order, set it up in `.env` and run this. It uses an invented case and costs money:

```bash
npm run eval
```

## Layout

```
apps/api          NestJS API
  migrations/     SQL, applied once each in name order. This is where the access rules live.
  src/http.ts     The gate every request passes: sign-in, second step, role, same-site check
  src/db.ts       Database access on behalf of a person, and the activity log
  src/auth.ts     Sign-up, sign-in, two-step, reset
  src/team.ts     People, invitations, activity
  src/matters.ts  Cases and documents
  src/vault.ts    Encrypts files and page text
  src/reader.ts   Asks the file reader for text and pictures, and checks its answers
  src/reader-server.ts  The file reader as a service in its own container
  src/reader-run.ts, src/reader-child.ts  One process for each file, with no keys, settings or database
  src/ai.ts       The only place that talks to an AI service
  src/jobs.ts     Background work, with the rights of the person who asked
  src/reading.ts  Pages, corrections, and starting a reading
  src/analysis.ts What the AI is asked about a case, and the strict reading of its answer
  src/quotes.ts   Checks that quoted words are really on the page
  src/findings.ts Stores entries encrypted, checks their quotes, and protects what a person has reviewed
  src/search.ts   Word search over pages held in memory
  src/questions.ts  Asking, saved answers, and search
  src/drafts.ts   Formats, drafts, versions and approval
  src/scan.ts     Malware scan of every upload, through ClamAV
  src/rotate.ts   Moves everything to a new master key
  src/backup.ts   Encrypted backup, restore, and a check that everything opens
  src/clients.ts  Clients, parties and the conflict check
  src/hearings.ts Hearings, the calendar and email reminders
  src/orders.ts   Next dates and directions read from orders
  src/papers.ts   Summaries, clause reviews and comparing two papers
  src/compare.ts  Finds what differs between two papers, without AI
  src/plans.ts    What still works when a plan is over, and the reminders
  src/billing.ts  Choosing and paying for a plan, and the stand-in for the payment company
  src/gst.ts      States, the tax rate and the check of a GSTIN
  src/usage.ts    AI usage and the monthly allowance
  src/sample.ts   The sample case. Its text is in src/sample-case.ts
  src/citations.ts  Finds the judgments a draft names, and whether each is verified
  src/knowledge.ts  Knowledge base, approval and search
  src/contacts.ts Calls and meetings with clients, and their AI summary
  src/fees.ts     Time, expenses, fee notes and payments
  src/updates.ts  Messages to clients, approval and sending
  src/tasks.ts    Tasks, handing in and review
  src/keep.ts     Retention and deletion of cases and firms
  src/export.ts   Download of a whole case or firm
  src/support.ts  Support access, given by the firm
  src/watch.ts    Regular checks and the address for an uptime monitor
  src/look.ts     What is taken from a firm's Word file besides its text
  src/pdf.ts      Drafts as PDF
  src/outlines.ts The standard outlines, for firms with no format of their own yet
  src/authorities.ts, library.ts  Judgments and Acts, search, and what the library has of a cited judgment
  src/research.ts Questions of law, answered from the library
  src/strategy.ts Strengths, weaknesses, gaps, arguments, questions and points of law
  src/chronology.ts, word.ts  Running, reviewing and exporting
apps/web          Next.js web app. It passes /api to the API, so the browser sees one site.
deploy            One server: images, settings, the auxzon command and its test. See DEPLOY.md
prototype         The clickable prototype. Not part of the product build.
```

## Who can do what

| | Partner | Senior | Junior | Intern | Assistant |
| --- | --- | --- | --- | --- | --- |
| See cases | All, except restricted ones they are not on | Assigned | Assigned | Assigned | Assigned |
| Create cases | Yes | Yes | Yes | | |
| Allow AI on a case | Yes | Yes | | | |
| Start AI reading or a chronology, ask questions, correct page text, review entries, start and edit drafts, add formats and knowledge base entries | Yes | Yes | Yes | | |
| Edit cases, assign people, delete documents, approve drafts | Yes | Yes | | | |
| Approve formats and knowledge base entries | Yes | | | | |
| Add, open and search documents, read saved answers and drafts, comment on drafts | Yes | Yes | Yes | Yes | Yes |
| Record calls and meetings, enter their own time and expenses | Yes | Yes | Yes | Yes | Yes |
| See everyone's time, write and issue fee notes, enter payments | Yes | Yes | | | |
| Change what is printed on fee notes | Yes | | | | |
| Manage the team, read activity | Yes | | | | |

## Devices and downloads

- **Devices** are the sessions in the database. Ending one takes effect with its next request. The name comes from what the browser says about itself, and the address can be that of a whole office or mobile network, so both only help a person to recognise their own.
- A browser not used before by that person leads to an email. After "Sign out everywhere" or a new password, known browsers count as new.
- A change of email address needs a code, then a link sent to the new address. The old address is told twice. A new password stops an open change.
- A name already used by a colleague is refused, since approvals show names. Changes of name are in the activity log.
- **Stopping downloads** is checked by the API on every route that sends a file, and a test fails if a new route leaves that out. It is not a wall around the content: the person still sees pages and can copy the text. Partners can always download, and support never can.

## How data is kept apart

- **The database enforces it, not only the code.** Row-level security in PostgreSQL limits each request to one person's firm and the cases they may see. A forgotten check in the API returns nothing instead of another firm's case.
- **Three database roles.** The owner runs migrations only. `auxzon_app` serves requests and cannot read password hashes, two-step secrets or sessions. `auxzon_auth` handles sign-in and cannot read cases or documents. The API refuses to start on a role that skips the rules.
- **A case someone may not see looks the same as one that does not exist.**
- **Each file has its own key**, encrypted with `MASTER_KEY`. The text read from it uses the same key. Deleting a document deletes its key. Losing `MASTER_KEY` makes every document, case note, format and two-step secret unreadable.
- **AI follows the same rules.** The database refuses an AI reading unless the case allows it, the paper is not kept back, and the person asking may still see the case. This is checked again before every page, and every sending is logged.
- **A quote is never trusted.** Whether it is on the page is worked out by code each time it is shown, from the page as it is then. The AI has no say in it.
- **A new run cannot overwrite a person's work.** The database lets a run delete only AI entries nobody has reviewed. Entries use a key for each case, and quotes use the key of the document they come from.
- **A draft uses only what people accepted.** Papers marked "do not quote" or kept from AI never reach it, and neither do entries resting on them. The database also refuses them as a draft's source. A person may cite a paper kept from AI by hand, since that sends nothing out, but never one marked "do not quote". A saved version can never be changed, only followed by a new one.
- **Activity entries are chained by hash.** Editing one, or removing one from the middle, is detected. Removing the newest entries is not.

Rules for changes:

1. A new table that holds firm data needs `enable row level security`, policies and grants in the same migration.
2. Reach firm data only through `db.as(person, ...)`. `db.identity(...)` is for sign-in and tokens.
3. Never edit a migration that has been applied anywhere. Add a new one.
4. Every new route needs a test that another firm, and an unassigned person in the same firm, get nothing.

## Deploying

**[DEPLOY.md](DEPLOY.md) sets up one server for testing, step by step.** What follows is what any other setup has to do too.

In production the API requires an https `WEB_ORIGIN`, `STORAGE=s3`, `SMTP_URL`, `ALERT_EMAIL` and `CLAMAV_HOST`, and stops if one is missing.

- Set `API_URL` when **building** the web app, since the forwarding address is fixed at build time.
- Keep the API off the public internet, reachable only from the web app.
- Set `TRUST_PROXY` to the number of proxies in front of the API, or the activity log records the wrong address.
- Put a load balancer that adds the visitor's address to `X-Forwarded-For` in front of the web app. **Without one, a visitor can forge their address**, which defeats the per-address limits and the addresses in the activity log.
- In production the two database addresses need `sslmode=verify-full`, and the mail server must offer TLS.
- Limits on sign-in, codes, uploads, AI work and other routes with a limit of their own are counted in the database, so they survive a restart and are shared by several API processes. The usual limit of 300 requests a minute for each route is counted by each process alone.

## Wrong passwords

- A browser where someone has fully signed in is remembered for 180 days with a cookie. The cookie opens nothing: password and code are still needed. It only gives that browser its own count of wrong passwords.
- Five wrong passwords lock that known browser for 15 minutes, or else all unknown browsers together. So a stranger who knows an email cannot lock out the owner, and gets no extra guesses.
- Someone on a new browser while a stranger is guessing can choose a new password by email. That always lets them in, on that browser.
- Wrong two-step codes are counted apart, for the whole account. They need the password first, and the owner gets an email.
- At most ten browsers are remembered for each person. A new password, a two-step reset or signing out everywhere forgets the others.

## Uploaded files

### The file reader

A file made to attack us would aim at the libraries that open PDFs and pictures. On a server they run in a container of their own, `reader`, which has no network, no settings, no keys and nowhere to write. The API reaches it through one socket.

- Each file is opened by a new process, as a user that is not used again. It cannot see another file or use the socket. Anything it leaves running is stopped.
- The API treats the answers as untrusted: size, shape and kind are checked, and a picture has to be a JPEG.
- If the reader is away for a moment, files wait up to 20 seconds. If it stays away, an alert goes out.
- Production refuses to start without `READER_SOCKET`. On your own computer the reader runs beside the API, as the same user. **Do not open files from strangers there.**

This lowers the risk. A fault in the server's own kernel could still let an attacker out, so keep the server updated.

### Malware check

Every upload goes to [ClamAV](https://www.clamav.net) before it is opened or stored. A flagged file is refused and logged. If the scanner does not answer, no file can be added. To try it locally, set `CLAMAV_HOST=localhost` in `.env` and run:

```bash
docker compose --profile scan up -d
```

In production, set `StreamMaxLength 30M` and `AlertExceedsMax yes` in `clamd.conf`. Without the second one, ClamAV passes the parts of a file that are too large for it to check. Keep `freshclam` running, since a scanner with old signatures misses new malware. No scanner finds everything, so files are still opened in a separate locked-down process.

## Changing the master key

Do this if the key may have leaked, when someone who knew it leaves, and otherwise about once a year.

1. Make a backup.
2. Set `MASTER_KEY` to a new key and `MASTER_KEY_PREVIOUS` to the old one, then restart the API. If several API processes run, stop them all first, because one that knows only the old key cannot read what the others write.
3. Run `npm run rotate-key` until it moves nothing.
4. Run `npm run check-data`, remove `MASTER_KEY_PREVIOUS`, and restart the API.

Keep the old key, away from the servers, for as long as you keep backups made with it. The files themselves are not encrypted again, only the key each one has. If someone may have copied both the old key and the database, those files must be treated as exposed.

## Backups

You need `age`, and PostgreSQL client tools of the same main version as the server. With another version, backup and restore stop and say so. Create a key pair once, on a computer that is not the server:

```bash
age-keygen -o backup.key
```

Put only the public key it prints in the server's `BACKUP_PUBLIC_KEY`, and set `BACKUP_DIR`. Keep `backup.key` offline in two places. **Without it no backup can be opened. `MASTER_KEY` is not in the backup either, so keep that safe separately.** Then run this every day, and copy the result to another place:

```bash
npm run backup
```

Backups older than `BACKUP_KEEP_DAYS` are removed after a new one is written. To restore, point the three `DATABASE_…_URL` settings at a new, empty database, then run these two:

```bash
npm run restore -- /full/path/to/backup.dump.age /full/path/to/backup.key
```

```bash
npm run check-data
```

The check opens every file and key and verifies every activity log. After a restore:

- Everyone has to sign in again, and open invitations have to be sent again.
- Changes made after the backup are lost. **Go through people who left and access that was removed since then, because they are back.**
- Cases and firms deleted for good after the backup are back. **Delete them again.** The API's log names each one on a line that starts with `DELETED`, so keep those logs apart from the database.
- Documents deleted after the backup are listed again. The check reports their files as missing.
- Never start the API on a restored copy that uses the live bucket, except to replace the live system. It would carry out deletions that are due in the copy.
- With `STORAGE=s3` each backup is also copied to the bucket, under `backups/`, and only then counts as made.
- The backup holds the database only. The uploaded files, already encrypted, are in the bucket and need their own copies.

## Clients and the conflict check

- People see a client only through a case they may open. A client on no case is seen by partners and by whoever added it.
- Every new client is compared with the firm's clients, opponents and case names, and every opponent with its clients. If a name matches, a partner or senior has to decide and write down why there is no conflict.
- The check covers restricted cases too. It then says only that there is a match in a case the person cannot open, without naming it. So anyone who may run a check can learn that much, and each check is in the activity log.
- It finds usual spellings in English letters, such as Lakshmi and Laxmi. **It does not match an English spelling with a Malayalam one**, and it can miss a name, so it helps with the check and does not replace it.
- Deleting a case for good deletes its clients too, unless they are on another case.

## Hearings

- Dates are entered by hand. The app does not read the court's website or cause list.
- One email goes out from 18:00 India time to each person on a case that is listed the next day or a week later. It has the number of hearings and the first time, never the case. If the server was down in the evening, it is sent before 09:00.

## Summaries, clause reviews and comparing papers

- A partner, senior or junior asks for a **Summary** or a **Clause review** on the paper itself, or summarises every paper of a case from its Documents page. AI must be on for the case, and the paper must not be kept from AI. Only that paper and the case details are sent.
- A summary says what the paper is, what it says and what seems to be missing from it. AI also suggests its type. A type that a person chose is never changed by AI.
- A clause review lists clauses to look at and usual clauses that are not there. It does not check the law on any clause.
- Every quote is looked for on its page each time. If the text of the paper changes later, the screen says so.
- An advocate marks each one as checked, in their own name. A new one replaces the last and has to be checked again. None of it is used in a draft.
- **Compare** finds every change of words between two papers of one case, with its page. It uses no AI and works for everyone on the case. Capitals, spacing and page numbers are ignored. A passage that was moved shows as taken out and added. Mistakes in reading a scan show as differences, and the screen says when pages are not read or not checked.
- A very long paper is read in parts. AI is then not asked which clauses are absent.
- Summaries and clause reviews have only been tested with a stand-in AI.

## Reading orders

- A partner, senior or junior picks an order on the Hearings page, or uses **Read as an order** on the paper itself. AI must be on for the case, and the paper must not be kept from AI. Only that paper is sent.
- AI suggests the date of the order, what happened, the next date and the directions. Each has a quote that is looked for on its page.
- The app reads the dates in the quote itself, day first. A date the quote does not give is marked **Date not matched** and is not filled in for the person.
- Nothing is on the calendar until someone on the case confirms it. They can change every field first. A result that someone already entered is never written over.
- A period such as "within two weeks" is shown in the court's words. The app does not work out a last date from it.
- This has only been tested with a stand-in AI. Run `npm run eval`, and try it on real orders with client details removed, before relying on it.

## Client updates

- A partner, senior or junior starts an update on a case's Updates page, or with **Tell the client** beside a hearing. AI can write it, or a person can.
- AI is given what was entered for that hearing, the dates ahead, the case's title, number, court and side, and the advocate's note. It is given no papers, and not the client's name or contact details from the client's record. Names that people typed into the case are part of what it is given.
- A partner or senior approves exactly the text and the address they see. If either has changed since, nothing is sent. The database enforces this.
- A date in the text that nobody entered for the case is pointed out, and so is a next date that is left out.
- The email shows the firm's name, and an answer goes to the person who approved it. It is sent from the address in `MAIL_FROM`. The text is in the email itself, so do not put anything in it that others who use that mailbox should not see.
- If the mail server fails, the update can be sent again. If sending stops half way, the app says that it may have gone out. It is never sent again by itself.
- Once sent, it cannot be changed, and it goes only with the case. A firm can send 200 of these emails in a day.
- "Told another way" keeps the text as a record without sending anything.
- The app cannot tell whether an email arrived. It has only been tested with a stand-in AI and a stand-in mail server.

## Calls and meetings with a client

- Anyone on a case can record a call, meeting, message, email or letter on its Client page. It belongs to a case, so a first consultation needs a case opened for it.
- The person who wrote it, a partner or a senior can change or delete it. A lawyer can mark it "For lawyers only". The database then hides it from interns and assistants.
- A lawyer who may change the notes can ask AI to put them in order: what the client said, advice given, what the office and the client have to do, and open questions. AI must be on for the case. It gets those notes and the case's title, number, court, side and the advocate's note about the case, and no papers.
- The notes themselves are never changed by AI. Each line shows the words it rests on. They are looked for in the notes each time, and a line whose words are not there says so. So does a date that the notes do not have.
- An advocate marks the summary as checked, in their own name. If the notes change, the summary goes.
- It has only been tested with a stand-in AI.

## Translation

- A translation helps with reading. It is not certified, says so at the top of every page of its file, and is never used as a source for an answer, a chronology or a draft. The paper itself stays as it is.
- Each page goes to AI alone, with the edges of the pages around it for the sense, and those words of the firm's own list that are on it. Pages already in the wanted language are not sent.
- The app compares figures, places that could not be read, length and the firm's own words, and says what differs. **It cannot tell whether the meaning is right**, and does not compare numbers written in words. That is for the advocate who checks the page.
- When the text of the original page changes, its translation is marked, also if it was checked before.
- What a person corrects while AI is at work is kept. Translating a page again replaces the correction, after a question.
- The firm's list of words belongs to no case, so names and client details must stay out of it. The app cannot check this.
- To translate a draft, download it and add it to the case as a paper.
- This has only been tested with a stand-in AI. Run `npm run eval`, and have someone who reads both languages judge the result, before relying on it.

## Dictation

- **No speech service is connected.** The part of the app that would talk to one is `Speech` in `apps/api/src/speech-kind.ts`, given to `createApp`. Until then the button is not shown.
- The browser's own speech recognition is not used, because it can send the voice to another company without the firm's say.
- The recording goes through the server to the service and is not stored. The activity log says that speech was sent, and for which case. AI must be allowed on the case, and the cost counts against the firm's allowance.
- Before connecting a service, look at where it runs, what it keeps and how well it hears Malayalam.

## Time, expenses and fee notes

- Everyone enters their own time and expenses. Partners and seniors on the case see everyone's, others only their own. Fee notes and payments are for partners and seniors on the case.
- A fee note is a draft until it is issued. Issuing gives it the day's date and the next number, such as `FN/2026-27/0001`, starting again each April. Its text and the firm's details then stay as they were. The database enforces this.
- An issued fee note can be cancelled if no payment is on it. Its number is not used again, and its time and expenses can be billed again.
- Payments on a fee note never go over its total. Money held in advance can be put on a fee note later, as a whole entry.
- **No GST or other tax is worked out.** An accountant has to say what a firm must charge and how its fee notes must look. Tax that a client deducted is entered as a payment of its own kind.
- The app sends no fee note and takes no payment from clients. These are records, not books of account.
- Amounts and dates are not encrypted in the database, so that they can be added up. What they are for, to whom, and references are.

## Plans, trial and places

- A new firm starts on a trial of 30 days with 5 places. **Firms that already exist when `016_plans.sql` runs start the same trial that day**, with enough places for everyone they have.
- Partners see the plan under Plan and usage. Our support team changes it under All firms, with a code.
- Partners get an email a week before the end, the day before, and once it is over, between 9 am and 6 pm Indian time.
- When a plan is over, people can still sign in, open, search, download and delete everything, and keep hearing dates up to date. New cases, papers, drafts, tasks and AI work stop, in the app and in the database. Nothing is deleted.
- An open invitation takes a place. The database refuses one person too many, also when two accept at the same moment. Lowering the number of places removes nobody.

## Payments and invoices

**No real payment company is connected, and no money can move.** `PAYMENTS=none`, the default, shows no prices. `PAYMENTS=test` runs everything against a stand-in, and the server refuses to start with it in production.

- A partner chooses a plan, gives the details for the invoice, and approves a monthly payment on the payment company's page. Card and UPI details never come to us.
- Prices come from the server's settings, never from the browser. The amount is fixed when the plan is chosen, so a later change of our prices does not touch firms that already pay.
- Only a signed report from the payment company counts as paid. Each report and each payment counts once. A wrong amount changes nothing and raises an alert.
- Each payment pays for a month and makes a GST invoice: CGST and SGST for a buyer in our state, IGST for any other. Numbers run without gaps through each financial year. An invoice is stored as it was on the day and does not change.
- When a payment fails, partners get an email and have a week after the paid month before new work stops. A cancelled plan works to the end of the month that is paid for, and nothing is deleted.
- A firm has to cancel before it can delete its account. Its invoices stay, because tax law asks us to keep them. They are also in the firm's download of everything.

A real payment company goes in as one class with four methods, `Pay` in `src/billing.ts`. Before that is switched on: a contract with the company, prices, our GST registration, and an accountant's check of the tax rate, the service code, the invoice and what has to be reported. Bank transfer is not built.

Yearly plans and extra places are offered only when `YEAR_MONTHS` and `PRICE_PLACE` are set. When a firm changes its plan, the older one ends and the money for its unused days is put on the All firms page. Nothing goes back by itself: one of our own team sends or drops it, with a fresh code. A credit note is made only when the payment company reports that the money went back, and refunds can never add up to more than the invoice.

## AI usage and allowance

- Every firm starts with 10 US dollars of AI work a month. Our support team changes it for each firm on the All firms page, with a fresh code. The month begins on the 1st, Indian time.
- At 80% and at 100% the partners get one email, and everyone who can start AI work sees a notice. At 100% new AI work stops until next month or until the allowance is raised. Papers, search, dates, tasks and drafts already written keep working.
- The database refuses AI work past the allowance. A long job checks again before each request. Requests already under way are finished, so a firm can go a little over.
- Partners see counts and a percentage, not amounts of money. The support team sees amounts, and no case, paper or person.
- Usage is kept when a case is deleted, without saying which case it was. It goes when the firm is deleted.
- **The cost is worked out from the prices in `.env`**, so change them when you change the model or its price. If Anthropic answers with another of its models after a safety filter, each attempt is counted at its own model's price: put those in `AI_PRICES_OTHER`. A model with no price is counted at the highest one set, and an alert goes out.
- A declined request is counted when Anthropic charges for it. A request that breaks off is not counted, though Anthropic may charge for it. Check against Anthropic's own bill each month, and set a spending limit there too.

## Sample case

- A partner or senior adds it from the Cases page. A firm can have one at a time. Everything in it is invented and written by hand, and adding it sends nothing to AI.
- Most of the chronology is shown as accepted by the person who added it. A few entries are left to review, so that people can try it.
- AI is allowed on it, because the papers are invented. Asking a question or running a chronology there uses the AI service and costs the same as in any case.
- It is left out of conflict checks and hearing reminders. So that nobody real is missed, it takes no papers and no parties, and its names cannot be changed. The database enforces this.
- It is deleted at once, with anything added to it. Every other case still waits seven days.
- The papers' dates are fixed: the summons names 4 January 2027. After that day, a new sample case shows the first hearing as done and the next one two weeks ahead.
- Its papers are PDFs made by the app. If you download the Malayalam ones and upload them to another case, they need reading with AI (see the note on Malayalam in PDFs).

## Knowledge base

- Partners, seniors and juniors add entries. Until a partner approves one, only the person who added it and the partners can see it. Any change takes the approval away, and hides it from everyone else again. The database enforces this.
- An entry belongs to no case. Whoever adds one confirms that no client's details are in it, and so does the partner who approves it. The app points out client names, opponents' names and case numbers that it knows from cases the reader can open, but only when they are spelled the same way. It cannot find other details, so read each entry.
- A judgment must say where it is reported. It is shown as "Not checked" until an advocate says that they have compared it with the judgment itself. The app does not look judgments up.
- Entries of the knowledge base are not given to AI. The list of words for translation, on a page of its own, is.
- Entries are encrypted in the database, titles included. Once an entry is approved, its title is written to the activity log, which cannot be changed.
- A firm can keep 2,000 entries. They are in the firm's copy, and are deleted with the firm.

## Judgments cited in drafts

- The list is made again from the text each time a draft is opened, by the way Indian reports are usually cited and by names such as "A v. B". The title of the case itself is left out.
- A partner, senior or junior marks one as verified after opening the judgment itself, and says where they read it. AI cannot.
- **A check covers the paragraph as it was read.** If the paragraph changes, the judgment is unverified again.
- A draft can be approved with unverified judgments. The advocate sees them first, and the activity log keeps the number.
- The copies with sources, for the office, show the state of each judgment. The copies for the court do not.
- A judgment cited in an unusual way, by name in Malayalam, or inside a gap can be missed. Two reports of one judgment separated by a comma are listed as two.

## Tasks

- Partners, seniors and juniors give tasks. Only people on the case can get them.
- A task is seen by the person who has it, the person who gave it, and partners and seniors who can open the case.
- The person who gave a task, a partner or a senior approves or returns it. Nobody approves their own work, except a task they set themselves. The database enforces this.
- Approving a task does not approve a draft for court. That is done on the draft.
- What is written in a task is encrypted like the notes of a case. Its title is not, so keep titles plain. Emails name neither the case nor the task.

## Scanning with a phone

- **Scan pages** on a case opens the phone's own camera. The PDF is made in the browser and then goes through the same upload, malware check, encryption and reading as any other paper.
- Each photo is drawn again at up to 2,400 pixels on its long side. The place, time and phone model written into a photo are not kept.
- The pages are only in the browser's memory until they are added. Leaving the page asks first, but a phone that closes the browser loses them. One document holds up to 24 MB.
- The app does not find the edges of the paper, straighten it or improve the light.
- The app can be put on a phone's home screen. It keeps nothing for use without a connection.
- This was tested in a simulated phone, not yet on a real Android phone or iPhone.

## Help guides

- The text is in `apps/web/lib/help.ts`. A name in double square brackets is a name on the screen. The build stops if that name, a linked page or a guide no longer exists, so change the guide together with the screen.
- The guides are in English and open to everyone who is signed in. Nobody outside the team has read them yet. A lawyer should check **Privacy: who sees what**.

## Alerts

`ALERT_EMAIL` gets an email when a check fails twice in a row, a backup is late, or something unexpected goes wrong, at most once an hour for each kind of problem. Checks run every five minutes. `npm run backup` and `npm run check-data` also send one if they fail.

If the server or its email is down, no alert can be sent. So have an uptime monitor somewhere else open `/api/health/ready` every minute. It answers 200 when all is well and 503 when not, without saying what is broken.

## Deleting

- A partner can delete a closed case. It takes effect after 7 days, and a whole firm after 30. Until then any partner who can see it can stop it.
- The database refuses to delete anything earlier. Files are removed from storage right after, and tried again if that fails.
- The activity log keeps the names of a deleted case and its papers. A deleted firm's log goes too.
- Encrypted backups still hold deleted data until they expire, and so do old versions in the bucket if versioning is on. Set the two to the same number of days.

## Support access

Support staff have an ordinary account in a firm of their own. Mark that firm once, by hand, in the database:

```sql
update firms set support = true where id = '…';
```

They then see "Support access" in the menu, which stays empty until a partner somewhere allows a case. The database itself refuses them any change. This covers the app only. Whoever holds both the database and `MASTER_KEY` can read everything.

## Before real client data

Not done yet:

- [ ] `MASTER_KEY` in a managed key service. It can be changed, but it still sits in the server's settings
- [ ] Backups running every day on the real servers, kept in another place, with one real restore done there
- [ ] Copies of the stored files, for example with bucket versioning
- [ ] An uptime monitor outside our own servers, and server logs kept in India
- [ ] [INCIDENT.md](INCIDENT.md) checked by a lawyer, filled in and practised
- [ ] Nobody who runs the servers can reach the database and the master key together without it being recorded
- [ ] Website text checked against what is true then, above all "What is not done yet" on the Security page, before `SITE_OPEN=true`
- [ ] Outside penetration test
- [ ] Legal review of terms, privacy notice, data-processing agreement and advocate-client confidentiality

## Known limits of reading

- Pictures and scans pasted inside a Word file are not read. Save it as PDF first.
- Page numbers of Word files follow the breaks Word last saved, so they can differ from a printed copy.
- A scan with a poor hidden text layer from another program counts as read. Open the page and choose "Read this page with AI".
- Reading accuracy on real scans, handwriting and Malayalam has not been measured yet.

## Case strategy

- A partner, senior or junior runs it on the Strategy page, or adds points by hand. The case must say which side we act for, and AI must be on for the case.
- The text of the case's papers is sent, with the chronology entries and strategy points that people reviewed, so that AI follows their corrections and does not repeat what they rejected. Papers kept from AI, and entries that rest on them, are not sent.
- Points are stored in `findings` as the kind `strategy`, with the same rules as the chronology: encrypted, each quote looked for on its page every time, and nothing that a person reviewed is replaced by a new run.
- `Findings.load` leaves strategy out unless it is asked for by name, so it does not reach a draft, a message to a client, the list of dates or the case note.
- AI is told not to predict the result, not to state the law and not to name judgments. A judgment that it names anyway is marked as not verified. A prediction is not caught by the app, only by `npm run eval`.
- It has only been tested with a stand-in AI. No advocate has judged the quality of a real one.

## Law library and research

- The library belongs to the firm, not to a case. The product comes with no judgments, and it looks none up on the internet. Until there is a licensed source, it knows only what the firm adds.
- A partner, senior or junior adds a file and confirms that it is a published judgment or Act. Until a partner or senior marks it as checked against its source, only they and the person who added it can see it. Changing its details, or a new AI reading of a page, takes the mark away.
- A question of law sends the question and pages of library files to the AI. In a large library a word search picks the pages, and the answer says how many were read. Nothing from a case is sent. A question that holds the name of a client or party, or a case number, is held until the person confirms it. This finds only names spelled the same way.
- Every passage is looked for on its page each time an answer is shown. "Verified authority" appears only on a passage found in a checked file, never on a sentence that AI wrote. A point with no passage found, a file nobody has checked, and a judgment that is only mentioned are "Unverified lead".
- Only the person who asked sees a question and its answer.
- The citation check compares names and citations with the library. "Not in the library" does not mean that a judgment is wrong, and "In the library" does not mean that it is verified. An advocate still marks that.
- Whether a judgment was later overruled is known only if the firm wrote it down.
- It has only been tested with a stand-in AI and invented judgments. No advocate has judged the quality of a real answer.

## Known limits of the chronology

- It has only been tested with a stand-in AI. What a real one misses or gets wrong has not been measured.
- "Quote found" means the words are on the page. It does not mean the event is described correctly.
- "Check date" compares figures only. A date written in words, or only in another paper, is flagged too.
- Large cases are read in parts of about 400 KB of text. Events are found part by part, then compared together.
- After a paper is deleted, entries a person reviewed stay, without that paper's quotes.

## Known limits of questions and search

- Answers have only been tested with a stand-in AI. Run `npm run eval` before relying on a real one.
- Each question stands on its own. The AI does not see earlier questions.
- Above about 400 KB of text, a word search picks the pages the AI reads, and the answer says how many. A page that uses quite different words can be missed.
- Search needs every word to be on the same page. It does not correct spelling.
- Every search decrypts the whole case in memory. 3,000 pages took about a third of a second to look through, during which that API process does nothing else.

## Checking a draft made elsewhere

- The draft is added to the case as a paper. AI gets the draft, the accepted entries and the paper it answers. The file is never changed.
- **A draft is not evidence.** Once a check is asked for, the paper is marked "Our draft" and stays out of the chronology, the strategy, answers and bulk summaries. An entry that rests on a draft is not used to check one. An advocate can undo the mark.
- Every point shows the words of the draft and what they were compared with, and each quote is looked for on its page. The judgments are found by the program, not by AI, and all are "Not verified".
- A check may repeat what other papers say. It is deleted with any paper it was given. The database keeps the list.
- It compares with accepted entries, not with every page, so a fact that nobody put in the chronology shows as unsupported.
- An agreement can be drafted from the advocate's instructions alone. Every other kind needs an accepted event.
- In a legal opinion the law and the opinion itself are left as gaps. No outline names a provision.

## Known limits of drafts

- Drafts have only been tested with a stand-in AI. Nobody has judged the quality of a real one.
- The standard outlines are general. No advocate has checked them.
- From a firm's Word file the app takes the text, font, size, line spacing, page size, margins, header, footer and one logo in each (PNG or JPEG). Tables, text boxes, coloured lines and other decoration in a letterhead are not copied. Formats added before this was built need to be added again to get their letterhead.
- PDFs always use Tinos, which has the same widths as Times New Roman, and Noto Serif Malayalam, not the firm's own font. Malayalam looks right in a PDF, but copying or searching it there does not work reliably. Use the Word file for that.
- Word files have been opened in LibreOffice, not yet in Microsoft Word.
- Points to check, such as weaknesses, are not given to the AI for a draft. Mention what matters in the instructions.
- Deleting a paper marks the drafts that rest on it. It does not remove their text.

## Next

The first draft counts as proven only after advocates have rated drafts from test bundles. That, the real AI test, a test server and the lawyer's review come before real papers. The full product plan, step by step, is in [PLAN.md](PLAN.md).
