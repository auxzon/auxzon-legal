# Auxzon Legal

Case workspace for Indian advocates and law firms. The aim: upload a case bundle, get a chronology with page references, then a first draft in the firm's own format, with every statement traceable to a page and every result reviewed by an advocate.

**Status: in development, up to first drafts. Do not put real client papers in it yet.** See [Before real client data](#before-real-client-data).

## What works today

| Area | Included |
| --- | --- |
| Firms | Sign-up by email link, single advocates included |
| Sign-in | Password plus compulsory two-step codes, recovery codes, password reset, lockout after five wrong tries |
| Team | Invitations, five roles, role changes, ending access at once |
| Cases | Create, edit, close, assign people, restrict to assigned people only |
| Documents | PDF, Word, text and images up to 25 MB, encrypted before storage, "do not quote" flag |
| Reading | Text page by page from PDF, Word and text files. Scans and old Malayalam fonts are spotted and can be read by AI, then checked beside the page picture |
| Chronology | Events, points to check, parties, disputes and a summary, made by AI or by hand. Every quote is checked against its page. People accept, edit or reject each entry. Export to Word |
| Ask | Questions in English or Malayalam, answered only from the case's own papers with a checked source for each fact. Answers are kept for the people on the case |
| Search | Finds pages by their words, in English or Malayalam, without AI |
| Drafts | Written statement, plaint, notices, affidavit and interim application in the firm's own format, from accepted entries only. Sources for each paragraph, gaps marked, every version kept, comparison, comments, approval by a named advocate, export to Word and PDF |
| Formats | The firm's own formats from Word files, with letterhead, footer, font and margins. A partner approves each one before it is used |
| AI control | Off for each case until a partner or senior allows it. Any paper can be kept from AI |
| Activity log | Who did what, with a check that detects altered entries |

An earlier clickable prototype, on an invented case, is in [`prototype/`](prototype).

## Run it locally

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

AI is off until you set `AI_PROVIDER=claude`, `ANTHROPIC_API_KEY` and `AI_MODEL` in `.env`. **Use invented papers only for now.** Page pictures, for a chronology or a question the text of the case, and for a draft the accepted entries, the format, your instructions and the paper being answered, then go to Anthropic's API, and some models keep requests for up to 30 days, so check the terms of the model you choose. If a safety filter declines a page, Anthropic retries it on another of its own models.

## Test

The tests wipe the database they are given, and refuse one without `test` in its name. They use a stand-in AI and send nothing outside.

```bash
docker compose exec postgres createdb -U auxzon_owner auxzon_test
TEST_DATABASE_URL=postgres://auxzon_owner:dev-owner@localhost:5432/auxzon_test npm test
```

To put the fixed questions in `apps/api/eval/questions.ts` to the real AI, and have it draft one written statement, set it up in `.env` and run this. It uses an invented case and costs money:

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
  src/reader.ts   Opens uploaded files in a separate process with no keys, settings or database
  src/ai.ts       The only place that talks to an AI service
  src/jobs.ts     Background work, with the rights of the person who asked
  src/reading.ts  Pages, corrections, and starting a reading
  src/analysis.ts What the AI is asked about a case, and the strict reading of its answer
  src/quotes.ts   Checks that quoted words are really on the page
  src/findings.ts Stores entries encrypted, checks their quotes, and protects what a person has reviewed
  src/search.ts   Word search over pages held in memory
  src/questions.ts  Asking, saved answers, and search
  src/drafts.ts   Formats, drafts, versions and approval
  src/look.ts     What is taken from a firm's Word file besides its text
  src/pdf.ts      Drafts as PDF
  src/outlines.ts The standard outlines, for firms with no format of their own yet
  src/chronology.ts, word.ts  Running, reviewing and exporting
apps/web          Next.js web app. It passes /api to the API, so the browser sees one site.
prototype         The clickable prototype. Not part of the product build.
```

## Who can do what

| | Partner | Senior | Junior | Intern | Assistant |
| --- | --- | --- | --- | --- | --- |
| See cases | All, except restricted ones they are not on | Assigned | Assigned | Assigned | Assigned |
| Create cases | Yes | Yes | Yes | | |
| Allow AI on a case | Yes | Yes | | | |
| Start AI reading or a chronology, ask questions, correct page text, review entries, start and edit drafts, add formats | Yes | Yes | Yes | | |
| Edit cases, assign people, delete documents, approve drafts | Yes | Yes | | | |
| Approve formats | Yes | | | | |
| Add, open and search documents, read saved answers and drafts, comment on drafts | Yes | Yes | Yes | Yes | Yes |
| Manage the team, read activity | Yes | | | | |

## How data is kept apart

- **The database enforces it, not only the code.** Row-level security in PostgreSQL limits each request to one person's firm and the cases they may see. A forgotten check in the API returns nothing instead of another firm's case.
- **Three database roles.** The owner runs migrations only. `auxzon_app` serves requests and cannot read password hashes, two-step secrets or sessions. `auxzon_auth` handles sign-in and cannot read cases or documents. The API refuses to start on a role that skips the rules.
- **A case someone may not see looks the same as one that does not exist.**
- **Each file has its own key**, encrypted with `MASTER_KEY`. The text read from it uses the same key. Deleting a document deletes its key. Losing `MASTER_KEY` makes every document and two-step secret unreadable.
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

In production the API requires an https `WEB_ORIGIN`, `STORAGE=s3` and `SMTP_URL`, and stops if one is missing.

- Set `API_URL` when **building** the web app, since the forwarding address is fixed at build time.
- Keep the API off the public internet, reachable only from the web app.
- Set `TRUST_PROXY` to the number of proxies in front of the API, or the activity log records the wrong address.
- Rate limits are counted in memory, per API process. Use a shared store before running more than one.

## Before real client data

Not done yet:

- [ ] Malware scanning of uploads
- [ ] `MASTER_KEY` in a managed key service, with rotation
- [ ] Encrypted backups, with a tested restore
- [ ] Data retention, export and deletion of a whole case or firm
- [ ] Monitoring, alerts and an incident process, including CERT-In reporting
- [ ] Outside penetration test
- [ ] Legal review of terms, privacy notice, data-processing agreement and advocate-client confidentiality

## Known limits of reading

- Pictures and scans pasted inside a Word file are not read. Save it as PDF first.
- Page numbers of Word files follow the breaks Word last saved, so they can differ from a printed copy.
- A scan with a poor hidden text layer from another program counts as read. Open the page and choose "Read this page with AI".
- Reading accuracy on real scans, handwriting and Malayalam has not been measured yet.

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

## Known limits of drafts

- Drafts have only been tested with a stand-in AI. Nobody has judged the quality of a real one.
- The standard outlines are general. No advocate has checked them.
- From a firm's Word file the app takes the text, font, size, line spacing, page size, margins, header, footer and one logo in each (PNG or JPEG). Tables, text boxes, coloured lines and other decoration in a letterhead are not copied. Formats added before this was built need to be added again to get their letterhead.
- PDFs always use Tinos, which has the same widths as Times New Roman, and Noto Serif Malayalam, not the firm's own font. Malayalam looks right in a PDF, but copying or searching it there does not work reliably. Use the Word file for that.
- Word files have been opened in LibreOffice, not yet in Microsoft Word.
- Points to check, such as weaknesses, are not given to the AI for a draft. Mention what matters in the instructions.
- Deleting a paper marks the drafts that rest on it. It does not remove their text.

## Next

Advocates need to rate drafts from test bundles before step 4 counts as done. After that, step 5. The full product plan, step by step, is in [PLAN.md](PLAN.md).
