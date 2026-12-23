# Auxzon Legal

Case workspace for Indian advocates and law firms. The aim: upload a case bundle, get a chronology with page references, then a first draft in the firm's own format, with every statement traceable to a page and every result reviewed by an advocate.

**Status: foundation and document reading. Do not put real client papers in it yet.** See [Before real client data](#before-real-client-data).

## What works today

| Area | Included |
| --- | --- |
| Firms | Sign-up by email link, single advocates included |
| Sign-in | Password plus compulsory two-step codes, recovery codes, password reset, lockout after five wrong tries |
| Team | Invitations, five roles, role changes, ending access at once |
| Cases | Create, edit, close, assign people, restrict to assigned people only |
| Documents | PDF, Word, text and images up to 25 MB, encrypted before storage, "do not quote" flag |
| Reading | Text page by page from PDF, Word and text files. Scans and old Malayalam fonts are spotted and can be read by AI, then checked beside the page picture |
| AI control | Off for each case until a partner or senior allows it. Any paper can be kept from AI |
| Activity log | Who did what, with a check that detects altered entries |

The chronology and drafting are not built yet. A clickable prototype of them, on an invented case, is in [`prototype/`](prototype).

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

AI is off until you set `AI_PROVIDER=claude`, `ANTHROPIC_API_KEY` and `AI_MODEL` in `.env`. **Use invented papers only for now.** Page pictures then go to Anthropic's API, and some models keep requests for up to 30 days, so check the terms of the model you choose. If a safety filter declines a page, Anthropic retries it on another of its own models.

## Test

The tests wipe the database they are given, and refuse one without `test` in its name. They use a stand-in AI and send nothing outside.

```bash
docker compose exec postgres createdb -U auxzon_owner auxzon_test
TEST_DATABASE_URL=postgres://auxzon_owner:dev-owner@localhost:5432/auxzon_test npm test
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
  src/jobs.ts     Background reading, with the rights of the person who asked
  src/reading.ts  Pages, corrections, and starting a reading
apps/web          Next.js web app. It passes /api to the API, so the browser sees one site.
prototype         The clickable prototype. Not part of the product build.
```

## Who can do what

| | Partner | Senior | Junior | Intern | Assistant |
| --- | --- | --- | --- | --- | --- |
| See cases | All, except restricted ones they are not on | Assigned | Assigned | Assigned | Assigned |
| Create cases | Yes | Yes | Yes | | |
| Allow AI on a case | Yes | Yes | | | |
| Start AI reading, correct page text | Yes | Yes | Yes | | |
| Edit cases, assign people, delete documents | Yes | Yes | | | |
| Add and open documents | Yes | Yes | Yes | Yes | Yes |
| Manage the team, read activity | Yes | | | | |

## How data is kept apart

- **The database enforces it, not only the code.** Row-level security in PostgreSQL limits each request to one person's firm and the cases they may see. A forgotten check in the API returns nothing instead of another firm's case.
- **Three database roles.** The owner runs migrations only. `auxzon_app` serves requests and cannot read password hashes, two-step secrets or sessions. `auxzon_auth` handles sign-in and cannot read cases or documents. The API refuses to start on a role that skips the rules.
- **A case someone may not see looks the same as one that does not exist.**
- **Each file has its own key**, encrypted with `MASTER_KEY`. The text read from it uses the same key. Deleting a document deletes its key. Losing `MASTER_KEY` makes every document and two-step secret unreadable.
- **AI follows the same rules.** The database refuses an AI reading unless the case allows it, the paper is not kept back, and the person asking may still see the case. This is checked again before every page, and every sending is logged.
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

## Next

Chronology and points to check. The full product plan, step by step, is in [PLAN.md](PLAN.md).
