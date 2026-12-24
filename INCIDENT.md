# When something goes wrong

A working plan for a security incident. **A lawyer has not checked it yet**, and the names below must be filled in before any real client paper goes in.

| Role | Who | Phone |
| --- | --- | --- |
| In charge of the incident | | |
| Technical lead | | |
| Lawyer | | |
| Tells the firms | | |

Treat these as incidents: someone saw data they should not have, a key or password leaked, malware on a server, papers changed or lost, a lost work laptop, or an alert nobody can explain. If in doubt, start the plan.

## First hour

1. **Write down the time you noticed.** The reporting clock starts then.
2. Tell the person in charge. They decide, and one person keeps a timed list of what is done.
3. Stop the harm: take the API offline, end sessions (`delete from sessions`), or block an address. Do not wipe or rebuild a server yet.
4. Keep the evidence: copy the server logs, take a disk snapshot and make a backup.

## Within 6 hours: CERT-In

India's CERT-In directions of 28 April 2022 require listed incidents to be reported within six hours of noticing them. Report what is known and send the rest later. Take the current form and contact details from [cert-in.org.in](https://www.cert-in.org.in), and write them here before launch: ____________

## The firms

Tell every affected firm as soon as the facts are clear enough to be useful: what happened, which cases and papers, when, what we did, and what they should do. They have duties to their own clients. Do not guess, and do not play it down.

The DPDP Rules, 2025 add a duty to tell the Data Protection Board and the people affected, with a detailed report to the Board within 72 hours. According to published summaries this applies from 13 May 2027. The lawyer has to confirm the date and who must report, us or the firm.

## Then

| What happened | Do this |
| --- | --- |
| Master key may have leaked | Change it, see "Changing the master key" in the README. Treat files as exposed if the database or bucket was copied too |
| Database password or storage key leaked | Replace it, restart, look for use you cannot explain |
| Someone's account was taken over | Their partner ends access and resets two-step sign-in. Go through the activity log |
| Activity log check fails | Compare with a backup. Someone had direct database access |
| Papers lost or damaged | Restore into a new database and run `npm run check-data` |
| AI provider had an incident | List the cases with "sent to AI" entries in the activity log |

Within two weeks, write down the cause, what was missed and what changes. Practise this plan once before the pilot and once a year.

## Logs

CERT-In requires system logs for a rolling 180 days, and published guidance says a copy must be in India. The DPDP Rules are reported to ask for at least one year. Set the server logs to one year when hosting is chosen. The app's activity log is kept as long as the firm's account, and is deleted with it. **The lawyer has to say whether part of it must be kept longer.**
