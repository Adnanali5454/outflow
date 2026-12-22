<p align="center">
  <img src="docs/assets/banner.svg" alt="Outflow" width="100%" />
</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-4f46e5?style=flat-square" alt="MIT license" /></a>
  <img src="https://img.shields.io/badge/Next.js-16-000000?style=flat-square&logo=nextdotjs&logoColor=white" alt="Next.js 16" />
  <img src="https://img.shields.io/badge/PostgreSQL-16-336791?style=flat-square&logo=postgresql&logoColor=white" alt="PostgreSQL" />
  <img src="https://img.shields.io/badge/SMTP%20%2B%20IMAP-your%20mailboxes-0ea5e9?style=flat-square" alt="SMTP and IMAP" />
  <img src="https://img.shields.io/badge/tests-82-22c55e?style=flat-square" alt="Tests" />
</p>

<h3 align="center">Cold email sequences from your own mailboxes and your own server. Draw the sequence, add people, and Outflow sends each step at the right hour in their time zone, reads the replies and stops the moment someone answers.</h3>

<p align="center">
A visual sequence editor, mailbox rotation with warm-up, reply and bounce reading over IMAP,<br/>
reply intent, lead scoring, a do-not-contact list that is always checked, and a footer the law asks for in every email.
</p>

---

## See it in action

<p align="center">
  <img src="docs/assets/hero.png" alt="Outflow hero" width="100%">
</p>

### Demo video

<p align="center">
  <a href="docs/assets/demo.mp4"><img src="docs/assets/demo.gif" alt="Outflow demo: overview, the sequence canvas, inbox, contacts and scoring" width="88%"></a>
  <br><sub>Screen recording (21 s). Click for the full-quality MP4. Opens the overview, the sequence canvas, the inbox of classified replies, contacts and the scoring rules.</sub>
</p>

### Animated walkthrough

<p align="center">
  <a href="docs/assets/walkthrough.mp4"><img src="docs/assets/walkthrough.gif" alt="Outflow animated walkthrough" width="88%"></a>
  <br><sub>Feature walkthrough. Click for the MP4.</sub>
</p>

### Screenshots

<table>
<tr><td width="50%"><a href="docs/assets/01-overview.png"><img src="docs/assets/01-overview.png" alt="Overview"></a><br><b>Overview</b><br><sub>Sent, opened, clicked and replied, with replies grouped by meaning.</sub></td><td width="50%"><a href="docs/assets/02-sequence-canvas.png"><img src="docs/assets/02-sequence-canvas.png" alt="Sequence canvas"></a><br><b>Sequence canvas</b><br><sub>Draw the path: emails, waits, branches, tags and alerts.</sub></td></tr>
<tr><td width="50%"><a href="docs/assets/03-inbox.png"><img src="docs/assets/03-inbox.png" alt="Inbox"></a><br><b>Inbox</b><br><sub>Replies read from your mailboxes and labelled by intent.</sub></td><td width="50%"><a href="docs/assets/04-contacts.png"><img src="docs/assets/04-contacts.png" alt="Contacts"></a><br><b>Contacts</b><br><sub>Search, tag and filter by stage; import and export CSV.</sub></td></tr>
<tr><td width="50%"><a href="docs/assets/05-contact.png"><img src="docs/assets/05-contact.png" alt="Contact timeline"></a><br><b>Contact timeline</b><br><sub>Every email, open, click and score change for one person.</sub></td><td width="50%"><a href="docs/assets/06-scoring.png"><img src="docs/assets/06-scoring.png" alt="Lead scoring"></a><br><b>Lead scoring</b><br><sub>Rules that add points and move a contact to a later stage.</sub></td></tr>
<tr><td width="50%"><a href="docs/assets/07-settings.png"><img src="docs/assets/07-settings.png" alt="Settings"></a><br><b>Settings</b><br><sub>Footer, tracking, time zone and reply alerts.</sub></td><td></td></tr>
</table>

### How it works

You draw a sequence, add contacts, and Outflow sends each step from your own mailbox at a sensible hour in each person's time zone, then reads replies and stops the sequence when someone answers, unsubscribes or bounces.

```mermaid
flowchart LR
  A[Import or add contacts] --> B[Enroll in a sequence]
  B --> C{Next step due?}
  C -- email --> D[Send from your mailbox<br/>daily cap, hours, skip weekends]
  C -- wait --> C
  C -- branch --> E[If opened / clicked / split test]
  D --> F[Tracking: open, click]
  D --> G[IMAP reply reader]
  G --> H[Classify reply<br/>interested, not now, wrong person...]
  H --> I[Stop sequence + alert]
  F --> J[Score rules + stage]
```

<sub>All media above was captured from a local run against seeded dummy data (fake names, `example.com` addresses). No mailbox is connected, so nothing was sent; the history shown comes from the repository's own demo seed (36 invented contacts and two weeks of activity).</sub>

## Table of contents

- [See it in action](#see-it-in-action)
- [Why Outflow](#why-outflow)
- [What you get](#what-you-get)
- [How it fits together](#how-it-fits-together)
- [Quick start](#quick-start)
- [Adding a mailbox](#adding-a-mailbox)
- [Configuration](#configuration)
- [Writing emails](#writing-emails)
- [Building a sequence](#building-a-sequence)
- [When emails go out](#when-emails-go-out)
- [Contacts and importing](#contacts-and-importing)
- [Replies, bounces and complaints](#replies-bounces-and-complaints)
- [Opens and clicks](#opens-and-clicks)
- [Lead scoring and stages](#lead-scoring-and-stages)
- [Do not contact](#do-not-contact)
- [Mailbox health and warm-up](#mailbox-health-and-warm-up)
- [Alerts and webhooks](#alerts-and-webhooks)
- [Public API](#public-api)
- [Scheduled jobs](#scheduled-jobs)
- [HTTP API reference](#http-api-reference)
- [Data model](#data-model)
- [Security](#security)
- [Testing](#testing)
- [Deployment](#deployment)
- [Project layout](#project-layout)
- [Known limits](#known-limits)
- [Roadmap](#roadmap)
- [Contributing](#contributing)
- [License and credit](#license-and-credit)

## Why Outflow

Cold outreach works best when it looks like what it is: one person writing to another, from a normal mailbox, at a sensible hour, and stopping as soon as the other person answers. Hosted outreach tools do this well, but they charge per seat and per mailbox, hold your contact list and your reply history, and tie your sending reputation to their infrastructure.

Outflow is a small app you run yourself that does the same job with the mailboxes you already have.

| | Sending by hand | Hosted outreach tools | Outflow |
|---|---|---|---|
| **Cost** | Your time | Monthly, per seat and per mailbox | Your server |
| **Where contacts and replies live** | Your inbox and a spreadsheet | Their servers | Your Postgres |
| **Sends from** | Your mailbox | Your mailbox, through their servers | Your mailbox, over your own SMTP connection |
| **Follow-ups that stop on a reply** | If you remember | Yes | Yes, read straight from your inbox over IMAP |
| **Sending hours in each person's time zone** | No | Usually | Yes |
| **Branches, splits, waits for a click** | No | Paid tiers | Yes, on a visual canvas |
| **Leaves your data if you stop paying** | n/a | Export, if offered | Nothing to leave |

## What you get

- **A visual sequence editor.** Drag steps onto a canvas and connect them: send an email, wait (a time, until an hour of the day, or until they open, click or reply), if / else, A/B split, change stage, add score, add tag, alert me, call a webhook, stop. Every email node shows how many were sent, opened, clicked and replied.
- **A rehearsal before you switch on.** Run one example person through the sequence on a pretend clock, choosing whether they ignore, open, click or reply, and see every step with its date. It uses the real engine, so what you see is what will happen.
- **Mailbox rotation.** Add as many SMTP mailboxes as you like. Each email goes from the active mailbox with the most room left today; a follow-up in the same thread always comes from the mailbox that sent the first email.
- **Warm-up and health checks.** New mailboxes climb from 20 to 60 emails a day over three weeks. A mailbox pauses itself on a spam complaint or a bounce rate over 2%, and all sequences pause when bounces pass 4% across the workspace.
- **Replies read from your inbox.** Over IMAP, read-only. Replies are matched to the email they answer, labelled by intent (interested, not now, not interested, wrong person, has a question), shown in an inbox, and they stop the person's sequence.
- **Bounces and complaints handled.** Hard bounces and feedback-loop complaints put the address on the do-not-contact list; a full mailbox does not.
- **One-click unsubscribe.** Every email carries a footer with your name, postal address and an unsubscribe link, plus `List-Unsubscribe` and `List-Unsubscribe-Post` headers (RFC 8058). The footer cannot be switched off.
- **Contacts with custom fields.** CSV import that recognises common column names and keeps unknown columns as merge fields, tags, stages, scores, a full activity history per person, and CSV export.
- **Lead scoring.** Rules like "clicked a link containing /book: +10, move to Lead", with limits on how often a rule fires. Six sensible rules are added on first run.
- **Webhooks and a public API.** Seven signed webhook events, and an API to add contacts, enrol people and add to the do-not-contact list from your forms, CRM or automation tool.

## How it fits together

```mermaid
flowchart LR
  subgraph Admin["Admin (Next.js)"]
    E[Sequence editor] --> S[(Postgres)]
    C[Contacts and CSV import] --> S
    M[Mailboxes] --> S
  end
  Cron1["/api/cron/run<br/>every 2 min"] --> R[Runner]
  R -->|claims due people| S
  R --> Eng[Engine: waits, branches,<br/>hours, caps]
  Eng -->|send step| Send[Send: do-not-contact check,<br/>mailbox pick, merge, footer]
  Send -->|SMTP| MB[Your mailboxes]
  MB --> P((People))
  P -->|open / click / unsubscribe| T["/api/o/* tracking"]
  T --> Eng2[Engagement: events,<br/>score, stage, webhooks]
  P -->|reply / bounce| MB
  Cron2["/api/cron/inbox<br/>every 5 min"] -->|IMAP, read-only| MB
  Cron2 --> I[Classify: reply, auto-reply,<br/>bounce, complaint, stop]
  I --> Eng2
  Eng2 --> S
  Eng2 --> W[Webhooks and alerts]
```

Nothing runs in the background inside the web server. Two cron calls drive everything, so Outflow runs the same on a VM, in Docker or on a serverless host.

## Quick start

New to this? Follow the [step-by-step guide](docs/STEP_BY_STEP.md). It starts from an empty computer.

You need Node.js 20 or newer and PostgreSQL 14 or newer.

```bash
git clone https://github.com/Adnanali5454/outflow
cd outflow
npm install
cp .env.example .env        # set DATABASE_URL, ADMIN_PASSWORD, SESSION_SECRET, CRON_SECRET
npm run seed                # optional: 36 invented contacts, two templates, a draft sequence and two weeks of history
npm run dev
```

Open `http://localhost:3000/admin` and sign in with `ADMIN_PASSWORD`. Tables are created on first use; there is no migration step.

The overview page has a setup checklist. Before the first email can go out you need three things: a sender name and postal address in **Settings** (they go in every footer), at least one mailbox in **Mailboxes**, and a sequence switched on. The seed script fills in the footer and creates a draft sequence but adds no mailbox, so nothing is sent until you add one.

**With Docker** (Postgres only, or the whole app):

```bash
cp .env.example .env
docker compose up -d db                    # Postgres on localhost:5432 (user, password and database: app)
docker compose --profile full up --build   # Postgres and Outflow on localhost:3000
```

## Adding a mailbox

In **Mailboxes**, choose **Add mailbox** and enter the From name and address, the SMTP host, port, user and password, and optionally IMAP details for reading replies. When the IMAP host is left out it is not read; when the IMAP user or password is left out the SMTP ones are used.

- **Google Workspace / Gmail:** `smtp.gmail.com`, port 587, your address as user and an [app password](https://support.google.com/accounts/answer/185833) (two-step verification must be on). IMAP: `imap.gmail.com`, port 993.
- **Microsoft 365:** `smtp.office365.com`, port 587. SMTP AUTH must be enabled for the mailbox by an administrator. IMAP: `outlook.office365.com`, port 993.
- **Zoho, Fastmail and most others:** the provider's SMTP and IMAP hosts. Port 465 uses TLS from the start; other ports upgrade with STARTTLS.

**Test** logs in to SMTP (and IMAP, when set) without sending anything and shows what each server answered. Passwords are encrypted before they are stored and never sent back to the browser; leave the password empty when editing to keep the saved one.

Each mailbox has a **daily limit** (default 50) and a **warm-up** switch (on by default). See [Mailbox health and warm-up](#mailbox-health-and-warm-up).

Before sending at volume, make sure your domain has SPF, DKIM and DMARC records for the service behind your mailbox. Outflow sends through your provider, so those records are what receiving servers check.

## Configuration

Only the first group is required. Everything else has a default or switches a feature off.

| Variable | Required | What it does |
|---|---|---|
| `DATABASE_URL` | Yes | Postgres connection string |
| `ADMIN_PASSWORD` | Yes | Password for `/admin` |
| `SESSION_SECRET` | Yes | 32+ random characters; signs the admin cookie (and, when the two below are empty, tracking links and password encryption) |
| `NEXT_PUBLIC_APP_URL` | Yes | Public origin. Open, click and unsubscribe links are built from it, so the people you email must be able to reach it |
| `CRON_SECRET` | Yes, to send | Bearer token for the two scheduled jobs |
| `OUTFLOW_SECRET` | No | Signs open, click and unsubscribe links. Set it once: changing it breaks links in emails already sent |
| `TOKEN_ENCRYPTION_KEY` | No | Encrypts stored SMTP and IMAP passwords (AES-256-GCM). Changing it means entering the passwords again |
| `NEXT_PUBLIC_SITE_NAME` | No | Name in the admin (default `Outflow`) |
| `DEFAULT_TIMEZONE` | No | Time zone for people whose own is unknown, until you set one in Settings (default `UTC`) |
| `ALERT_EMAIL` | No | Where alerts go when Settings has no alert address |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM_EMAIL`, `MAIL_FROM_NAME` | No | A separate server for alerts. Without it, alerts go out through your first active mailbox |
| `OUTFLOW_WEBHOOK_URL` | No | One URL or several, comma-separated, for webhook events |
| `OUTFLOW_WEBHOOK_SECRET` | No | Signs webhook deliveries |
| `OUTFLOW_API_KEY` | No | 24+ characters; turns on the public API |
| `ALLOW_PRIVATE_HOSTS` | No | `true` lets the "Call a webhook" step reach private IPs. Only on a trusted network |
| `DATABASE_POOL_MAX` | No | Database pool size (default 10) |

**Settings** in the admin hold the rest: the footer (sender name, postal address, a one-line note on why the person is hearing from you), whether to count opens with a pixel, the alert address and which alerts you want (a reply, on by default; a first click, off by default), and the workspace time zone.

## Writing emails

Emails are written in a light Markdown, so they look like a person typed them rather than like a newsletter:

| Write | Get |
|---|---|
| A blank line | A new paragraph (a single line break stays a line break) |
| `**bold**`, `*italic*` or `_italic_` | **bold**, *italic* |
| `[link text](https://example.com)` | A link; bare `https://` addresses become links too |
| Lines starting `- ` or `* ` | A bulleted list; `1. ` makes a numbered one |

Anything else, including HTML, is shown exactly as typed, so a template or a contact's field can never inject markup.

**Merge fields.** `{{first_name}}`, `{{company}}`, `{{full_name}}`, `{{title}}`, `{{website}}`, `{{country}}`, `{{email}}` and any custom field from your import. Add a fallback with a bar: `Hi {{first_name|there}}`. An empty field without a fallback becomes nothing, never the word "undefined".

**Blocks for some people only:**

```text
{{#if country=India}}We have a team in Bengaluru.{{/if}}
{{#if title!=Founder}}Happy to loop in your founder.{{/if}}
{{#if country in United Kingdom, Ireland}}Free for a call on Thursday?{{/if}}
```

Matching ignores case. Blocks do not nest.

**The preview** beside every editor renders the email for a real contact (or an example one), lists the merge fields it uses, flags words that push cold email into spam folders ("free", "guarantee", "act now", "100%" and so on; a warning, never a block), and sends a test to any address. Test sends skip tracking and the do-not-contact check and are not counted anywhere.

**Templates** keep emails you reuse. An email step uses either a template or its own subject and body. A template that a sequence uses cannot be deleted from under it.

## Building a sequence

Open **Sequences**, start from a blank canvas or a ready-made starter, then add and connect steps.

| Step | What it does |
|---|---|
| **Send email** | Sends a template, or the subject and body written in the step. Switch on **same thread** to send it as a reply to the previous email: same mailbox, `Re:` subject, `In-Reply-To` and `References` headers |
| **Wait** | For a time (minutes, hours, days), then optionally until an hour of the day in the person's time zone; or until they open, click or reply to the last email, with a longest wait |
| **If / else** | A field condition (equals, not equals, one of, contains, empty, not empty) or "did they open / click / reply to the last email". Has a Yes and a No path |
| **Split test** | Sends a share of people down path A and the rest down B. The same person always lands on the same side |
| **Change stage** | Moves the contact forward in the lifecycle (never back) |
| **Add score** | Adds or takes away points (kept between 0 and 100) |
| **Add tag** | Tags the contact |
| **Alert me** | Emails you a message (merge fields work) |
| **Call a webhook** | POSTs the person's details to an https address you give |
| **Stop** | Ends the sequence for that person |

**Starters:** a three-touch cold intro (first email, a nudge in the same thread three days later, a polite close-out a week after), a click-based branch (wait up to four days for a click, then a different follow-up for clickers and non-clickers), and a subject-line A/B test.

**Rules for each sequence:** emails per day across everyone in it, sending hours (default 9:00 to 17:00), skip weekends (on), stop when a person replies (on), send from one mailbox or any, and auto-enrol (take a number of people with a tag each day, so volume grows at the pace you choose).

**Before it can be switched on**, the sequence is checked: one start step, no loops, every If has both paths, every split has a share between 1 and 99 and both paths, every wait has a time or an event (and a longest wait for events), webhooks use https, nothing follows Stop, the first email is not a reply to nothing, and the footer and a mailbox are in place. Each problem is listed in plain words.

**People** are enrolled from the sequence's People tab (by tag or a list of addresses), from **Contacts** (select, or select every contact matching a filter), through auto-enrol or through the API. A person is in a sequence once; anyone on the do-not-contact list is skipped. Someone who was stopped or failed can be enrolled again.

## When emails go out

Every email step obeys four rules, checked in this order:

1. **Sending hours, in the person's own time zone.** Taken from the contact's time zone field when it is a valid IANA zone, else from their country (about 45 countries are mapped), else the workspace time zone. Outside the hours, or on a weekend when skipped, the step waits for the next opening.
2. **The sequence's daily cap.** Counted per day in the person's time zone. When it is reached, the step waits until the start of tomorrow's sending hours.
3. **The do-not-contact list.** Checked again at the moment of sending, for the address and its domain. A match stops the person's sequence.
4. **A mailbox with room today.** Mailbox limits are counted per UTC day. With no room anywhere, the step tries again in a few minutes; with no active mailbox, in 30 minutes.

A temporary failure (the SMTP server hangs up, a timeout) is tried again after 30 and then 60 minutes, and the person's sequence fails after three attempts. A permanent rejection (`550 user unknown` and similar) fails it at once. A login or connection error is also written on the mailbox, so you can see which mailbox needs attention.

**The runner** (`/api/cron/run`) claims up to 40 due people at a time with `FOR UPDATE SKIP LOCKED` and a five-minute lease, so two overlapping runs never send the same step twice. It stops after 90 seconds and leaves the rest for the next run. A wait for an open, click or reply looks again every 15 minutes until the longest wait runs out.

Nothing resumes on its own: when a sequence or mailbox is paused (by you or by a health check), people's steps wait until you resume it.

## Contacts and importing

**Import** a CSV of up to 20,000 rows by upload or paste. Columns are recognised by common names (`Email`, `E-mail Address`, `First Name`, `Given name`, `Surname`, `Name`, `Company`, `Organisation`, `Job Title`, `Website`, `Domain`, `Country`, `Location`, `Time zone`, `Tags` and more). A `Name` column fills first and last name when those are empty. Any other column is kept as a custom field you can use as `{{merge_field}}`. Add a tag to everyone in the import in the same step.

The result tells you how many rows were created, updated, invalid (no usable email), duplicated within the file, and already on the do-not-contact list. Importing the same person again fills in and updates their details; addresses are compared in lower case.

**The contact page** shows the person's details and custom fields, every sequence they are in (with a stop button), every email sent and received, every open, click and reply, their score history, and buttons to put them on the do-not-contact list or delete them.

**Export** writes the current filter to CSV with every custom field as a column. Cells that start with `=`, `+`, `-` or `@` are neutralised so a spreadsheet cannot run them as formulas.

## Replies, bounces and complaints

`/api/cron/inbox` reads each mailbox that has IMAP details, starting where it stopped last time (by IMAP UID, reset when the server's UID validity changes). The first read looks back 14 days. Up to 60 new messages are read per mailbox per run. Messages are only read: never moved, flagged or deleted.

Each message is classified:

| Kind | How it is recognised | What happens |
|---|---|---|
| **Complaint** | A feedback-loop report (ARF, `report-type=feedback-report`) | The address goes on the do-not-contact list; the mailbox health check runs |
| **Bounce** | From `MAILER-DAEMON` or `postmaster`, a delivery-failure subject, or a `delivery-status` report | Hard bounces (`5.x.x` codes, "user unknown" and similar) go on the do-not-contact list; soft ones (mailbox full, try later) are ignored. An unexplained bounce counts as hard |
| **Automatic reply** | `Auto-Submitted`, `Precedence: bulk`, `X-Autoreply` headers, or an "Out of office" style subject | Shown in the inbox as handled; the sequence carries on |
| **Stop request** | The reply, above the quoted text, is "stop", "unsubscribe", "remove me" and similar | The address goes on the do-not-contact list and you get an alert |
| **Reply** | Anything else from a person | Matched, labelled, filed in the inbox, sequence stopped |

A reply is matched to the email it answers by its `In-Reply-To` and `References` headers, or else to the latest email sent to that address in the last 120 days. Mail that matches nothing is ignored. The same message is never filed twice.

**Reply intent** is read from the person's own words (the quoted original and signature are cut off first) with plain rules, so the same text always gets the same label: *wrong person* ("I left the company", "you should speak to..."), *not now* ("next quarter", "check back"), *not interested* ("no thanks", "we already use"), *interested* ("sounds good", "send me pricing", "let's talk", "demo"), *has a question* (anything else with a question mark), or plain *reply*. The **Inbox** filters by intent and by handled or open.

## Opens and clicks

- **Clicks.** Every ordinary link is rewritten to `/api/o/c/<token>`. The token names the message and the link's number and carries a signature; the real address is looked up in the database, so the endpoint cannot be used as an open redirect. The click is recorded and the person is sent on with a `302` and `Referrer-Policy: no-referrer`. `mailto:` and `tel:` links, anchors and the unsubscribe link are left alone.
- **Opens.** A 1x1 image at `/api/o/o/<token>`, which always answers with the same GIF. You can switch the pixel off in Settings and still count clicks, replies and bounces.
- **Machines are logged but not counted.** Apple Mail Privacy Protection, Gmail's image proxy and similar prefetchers, and anything within two seconds of sending, do not count as an open. Security scanners that visit every link (Mimecast, Proofpoint, Microsoft Safe Links and others) and clicks within three seconds of sending do not count as a click unless the person had already opened the email.

Open rates are a rough signal at best because of privacy protection; replies are the number to watch.

## Lead scoring and stages

Contacts move through six stages: subscriber, lead, marketing qualified, sales qualified, opportunity, customer. Rules and sequence steps only ever move someone forward; moving back is your decision, on the contact page.

**Scoring rules** (in **Scoring**) fire on an event (opened, clicked, replied, bounced, unsubscribed), optionally only for links containing some text, and add points, move the stage, or both. A rule can fire once, up to a number of times, or every time. Scores stay between 0 and 100. On first run you get:

| Rule | Points | Stage | Fires |
|---|---|---|---|
| Opened an email | +2 | | up to 5 times |
| Clicked a link | +5 | | up to 5 times |
| Clicked a booking link (`/book`) | +10 | Lead | once |
| Replied | +15 | Marketing qualified | once |
| Email bounced | -10 | | once |
| Unsubscribed | -30 | | once |

Edit or delete them freely. Machine opens and clicks never score.

## Do not contact

The **Do not contact** page lists every address and domain that must never be emailed, with the reason (unsubscribed, bounced, complaint, or your own note) and where it came from. Adding an entry stops every running sequence for it at once, not at the person's next step. A domain entry covers every address at that domain; `@` and `www.` are stripped when you add one.

The list is checked when people are enrolled and again at the moment each email is sent. A CSV import still adds people who are on the list (so their details stay current) and reports how many of them it found; they can never be emailed while listed. Removing an entry lets you write to that person again; it does not restart anything.

## Mailbox health and warm-up

**Warm-up.** A new mailbox (with warm-up on) sends at most 20 emails a day in its first week, 30 in the second, 45 in the third and 60 after that, never more than the daily limit you set. Without warm-up, the limit applies from day one.

**Health checks** run after each sending run and after each bounce or complaint:

- A mailbox **pauses itself** when it had a spam complaint in the last seven days, or a bounce rate of 2% or more over at least 25 emails in the last seven days.
- **Every active sequence pauses** when the last 200 emails across all mailboxes (at least 20) bounced more than 4%, or there was a complaint in the last seven days. That almost always means a bad list.

You get an alert and a `mailbox.paused` webhook. Nothing resumes on its own: look at the list, then resume the mailbox or sequence by hand.

## Alerts and webhooks

**Alerts** go by email to the alert address in Settings (else `ALERT_EMAIL`): a reply came in (on by default), someone clicked for the first time (off by default), a person asked to stop, a mailbox or the workspace paused itself, and anything an "Alert me" step sends. They go through `SMTP_HOST` when it is set, otherwise through your first active mailbox. With no address, alerts are only logged.

**Webhooks.** Set `OUTFLOW_WEBHOOK_URL` to one or more URLs. Each event is a JSON `POST`:

```json
{
  "event": "reply.received",
  "sent_at": "2026-03-10T09:14:02.118Z",
  "data": { "message_id": "6f0c…", "original_message_id": "1b9e…", "contact_id": "a37d…", "sequence_id": "c2f1…", "from": "ana@example.com", "from_name": "Ana", "subject": "Re: Quick question", "body": "Sounds interesting, can you send more details?", "intent": "interested" }
}
```

| Event | `data` |
|---|---|
| `reply.received` | `message_id`, `original_message_id`, `contact_id`, `sequence_id`, `from`, `from_name`, `subject`, `body`, `intent` |
| `link.clicked` | the contact (`contact_id`, `email`, names, `company`), `message_id`, `sequence_id`, `url` (first real click per email) |
| `contact.unsubscribed` | the contact, `message_id` |
| `email.bounced` | the contact, `message_id` |
| `email.complained` | the contact, `message_id` |
| `enrollment.finished` | `enrollment_id`, `sequence_id`, `sequence_name`, `contact_id`, `email`, `state` (`done`, `stopped` or `failed`), `reason` |
| `mailbox.paused` | `mailbox_id`, `email`, `reason` |

Headers: `X-Outflow-Event`, `X-Outflow-Timestamp` and, with `OUTFLOW_WEBHOOK_SECRET`, `X-Outflow-Signature: sha256=<hex HMAC-SHA256 of the raw body>`. Delivery is best effort (5 second timeout, no retries) and never holds up sending.

The **Call a webhook** step is separate: it POSTs `{ "event": "sequence.step", sequence_id, sequence_name, enrollment_id, contact_id, email, data }` to the https address in the step, refuses private and internal addresses, and does not follow redirects.

## Public API

Set `OUTFLOW_API_KEY` (24+ characters) to let other tools feed Outflow. Requests carry `Authorization: Bearer <key>`; the comparison is constant time. Each caller may make 120 requests a minute.

```bash
# Add or update a contact and enrol them in a sequence
curl -X POST https://outflow.example.com/api/v1/contacts \
  -H "Authorization: Bearer $OUTFLOW_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"email": "ana@example.com", "first_name": "Ana", "company": "Acme", "tags": ["webinar"], "sequence_id": "c2f1…"}'
```

| Method and path | Body | Answer |
|---|---|---|
| `POST /api/v1/contacts` | `email` (required), `first_name`, `last_name`, `company`, `title`, `website`, `timezone`, `country`, `tags`, `fields`, `sequence_id` | `201` when created, `200` when updated, with `id`, `created` and the enrolment result when `sequence_id` was given |
| `GET /api/v1/sequences` | | `id`, `name`, `status`, `steps`, `active` and `enrolled` for each sequence |
| `POST /api/v1/sequences/:id/enroll` | `emails` (1 to 1,000) | `enrolled`, `skippedSuppressed`, `skippedAlready`, `skippedMissing`. Unknown addresses become contacts first |
| `POST /api/v1/suppressions` | `kind` (`email` or `domain`), `value`, `reason` | `201`; active sequences for it stop |

## Scheduled jobs

Two endpoints, both `GET` or `POST`, both needing `Authorization: Bearer $CRON_SECRET`:

| Endpoint | How often | What it does |
|---|---|---|
| `/api/cron/run` | every 2 minutes | Auto-enrols today's quota, sends due steps, runs the health checks |
| `/api/cron/inbox` | every 5 minutes | Reads replies, bounces and complaints over IMAP |

Any scheduler works: system cron, a Kubernetes CronJob, GitHub Actions, your platform's cron. For example:

```cron
*/2 * * * * curl -fsS -H "Authorization: Bearer $CRON_SECRET" https://outflow.example.com/api/cron/run
*/5 * * * * curl -fsS -H "Authorization: Bearer $CRON_SECRET" https://outflow.example.com/api/cron/inbox
```

**Run now** on the overview page runs both once, which is handy while testing.

## HTTP API reference

All `/api/admin/*` routes need the admin session cookie (sign in at `/admin/login`). Errors are JSON `{ "error": "…" }` with a fitting status: `400` invalid input (with `problems` when a sequence cannot be switched on), `401` signed out, `404` not found, `409` conflict, `429` rate limited.

| Method and path | Purpose |
|---|---|
| `POST / DELETE /api/admin/login` | `{ password }` → session cookie (10 tries per 15 minutes per IP); sign out |
| `GET /api/admin/stats` | Everything on the overview page |
| `GET / PUT /api/admin/settings` | Footer, tracking, alerts, time zone |
| `GET / POST /api/admin/mailboxes`, `PATCH / DELETE /api/admin/mailboxes/:id`, `POST /api/admin/mailboxes/:id/test` | Mailboxes (passwords write-only), pause and resume, connection test |
| `GET / POST /api/admin/templates`, `GET / PUT / DELETE /api/admin/templates/:id` | Templates (with where each is used) |
| `POST /api/admin/preview` | `{ subject, body, contact_id?, mailbox_id?, send_to? }` → rendered email, fields used, spam words; sends a test from that mailbox when `send_to` is set |
| `GET / POST /api/admin/sequences` | List; create blank, from a starter (`{ starter }`) |
| `GET / PUT / DELETE /api/admin/sequences/:id` | Read (with validation problems and per-step stats), save, delete |
| `POST /api/admin/sequences/:id/status` | `{ status: "active" \| "paused" \| "draft" }` |
| `POST /api/admin/sequences/:id/duplicate` | Copy as a draft |
| `POST /api/admin/sequences/:id/rehearse` | `{ graph?, settings?, behaviour?, contact_id?, start? }` → rehearsal timeline (the saved graph when none is sent) |
| `POST /api/admin/sequences/:id/enroll` | `{ contact_ids }`, `{ tag }` or `{ emails }` |
| `GET /api/admin/sequences/:id/enrollments` | People in the sequence, `?state=` |
| `POST /api/admin/enrollments/:id/stop` | Stop one person |
| `GET / POST /api/admin/contacts` | List with `?q=&tag=&stage=&status=&limit=&offset=`; add one |
| `GET / PATCH / DELETE /api/admin/contacts/:id` | Read with history, edit, delete |
| `POST /api/admin/contacts/bulk` | `{ action: "tag" \| "untag" \| "delete" \| "enroll", ids \| filter, tag?, sequence_id? }` |
| `POST /api/admin/contacts/import` | CSV as a `file` form field or the request body, `?tag=` |
| `GET /api/admin/contacts/export` | CSV of the current filter |
| `GET /api/admin/inbox`, `PATCH /api/admin/inbox/:id` | Replies (`?filter=open\|handled\|all&intent=`), mark handled |
| `GET / POST / DELETE /api/admin/suppressions` | Do-not-contact list |
| `GET / POST /api/admin/rules`, `PUT / DELETE /api/admin/rules/:id` | Scoring rules |
| `POST /api/admin/run` | Run the send and inbox jobs once |
| `GET / POST /api/cron/run`, `/api/cron/inbox` | Scheduled jobs |
| `GET /api/o/o/:token`, `GET /api/o/c/:token`, `GET / POST /api/o/u/:token` | Open pixel, tracked link, unsubscribe page and one-click unsubscribe |
| `GET /api/health` | `{ ok: true }` when the database answers, else `503` |
| `/api/v1/*` | [Public API](#public-api) |

## Data model

| Table | What it holds |
|---|---|
| `contacts` | Email (unique, case-insensitive), names, company, title, website, country, time zone, custom fields (JSON), tags, stage, score, and when they were last contacted, replied, bounced or unsubscribed |
| `suppressions` | Do-not-contact entries: kind (`email` or `domain`), value, reason, source |
| `mailboxes` | From name and address (unique), SMTP and IMAP settings with encrypted passwords, daily limit, warm-up, status, pause reason, IMAP read position and last errors |
| `templates` | Name, subject, body |
| `sequences` | Name, graph (steps and connections, JSON), rules (JSON), status, mailbox, auto-enrol tag and daily quota |
| `enrollments` | One person in one sequence: state (`active`, `done`, `stopped`, `failed`), current step, next run time, the engine's bookkeeping, reason. One active or finished enrolment per person per sequence |
| `messages` | Every email out and in: addresses, subject, HTML and text, status, `Message-ID`, `In-Reply-To`, mailbox, step, open and click counts with first times, replied and bounced times, reply intent, handled time |
| `message_links` | The real address behind each tracked link |
| `events` | Opens, clicks, replies, bounces, complaints, unsubscribes, with user agent, IP and whether a machine made it |
| `score_rules`, `score_log` | Scoring rules and every point and stage change they made |
| `settings` | Workspace settings (JSON) |
| `rate_limits` | Counters for sign-in and the public API |

## Security

- **Admin access** is one password and an HMAC-signed, `httpOnly`, `SameSite=Lax` cookie; sign-in is rate limited. Every admin route checks the session on the server.
- **Mailbox passwords** are encrypted at rest (AES-256-GCM, random IV per write, authenticated) and never sent to the browser or written to logs.
- **Tracking tokens** are signed (HMAC-SHA256) and name only a message and a link number. Nobody can unsubscribe someone else, inflate someone's clicks, or turn the click endpoint into an open redirect by guessing addresses.
- **Unsubscribe** never happens on a plain `GET` (link scanners would trigger it); the page asks for a click, and mail apps use the one-click `POST` from the `List-Unsubscribe-Post` header.
- **Email content** is escaped: templates and contact fields cannot inject HTML. The preview renders in a sandboxed frame.
- **Inbound mail is data.** Replies, bounces and complaints are classified by fixed rules and never followed as instructions; IMAP access is read-only.
- **The webhook step** goes through an SSRF guard that resolves the host and refuses private, loopback, link-local and IPv4-mapped addresses, and does not follow redirects.
- **CSV export** neutralises spreadsheet formulas.
- **The public API and cron endpoints** are off until their secrets are set, and compare bearer tokens in constant time.

See [SECURITY.md](SECURITY.md) to report a vulnerability.

**Sending responsibly.** Outflow puts your name, postal address and a working unsubscribe in every email because CAN-SPAM, CASL, the UK PECR and EU rules ask for them in commercial email. Whether you may email a person at all depends on where they are and how you got their address. That part is yours to check.

## Testing

```bash
npm run typecheck
npm test                                  # unit tests
TEST_DATABASE_URL=postgres://postgres:postgres@localhost:5432/outflow_test npm test   # plus integration
```

- **60 unit tests** cover the light Markdown renderer, merge fields and fallbacks, conditional blocks, link wrapping, the footer and markup injection; tracking tokens and tampering; inbound classification (bounces, complaints, automatic replies, stop requests above and below the quoted text), hard and soft bounces, reply bodies and reply intent; machine opens and scanner clicks, scoring rules and stage moves; the warm-up ramp and both health verdicts; CSV header mapping, tags and merge data; the SSRF guard; sequence validation, starters, time zones, sending windows across weekends, waits until an hour, stable splits; the engine with fake effects (sending hours, daily caps, suppression, retries, back-off, event waits, branches, a failing alert); and rehearsals of the starters.
- **22 integration tests** run against a real Postgres with a fake SMTP server: the footer gate, sending with tracking and unsubscribe headers, the do-not-contact list for addresses and domains, follow-ups in the same thread from the same mailbox, permanent and login failures, full and paused mailboxes, the click, pixel and unsubscribe endpoints (including scanner clicks and forged tokens), scoring and stages, replies with intent that stop sequences, automatic replies that do not, hard and soft bounces, a complaint that pauses a mailbox, switching sequences on, enrolment, a full send, wait and threaded follow-up through the runner, daily caps, paused sequences, domain blocks, enrolment by tag, CSV import and the public API key.

Integration tests are skipped when `TEST_DATABASE_URL` is not set. No test talks to a real mail server.

## Deployment

Outflow is a standard Next.js app with one Postgres database.

- **Docker:** the included `Dockerfile` builds a standalone image. Run it with the variables above behind any HTTPS reverse proxy.
- **Platforms:** any Node host (Railway, Render, Fly.io, a VM) with Postgres. Serverless hosts work too, because sending and reading are driven by the cron endpoints; each run stops on time and leaves the rest for the next.
- **Set `NEXT_PUBLIC_APP_URL`** to the public HTTPS origin before sending. Every tracking and unsubscribe link points there.
- **Schedule the two cron calls.** Without them nothing is sent and no replies are read.
- **Set `OUTFLOW_SECRET` and `TOKEN_ENCRYPTION_KEY` once** and keep them: changing the first breaks links in emails already sent, changing the second means entering mailbox passwords again.
- **Backups:** back up the database. It holds your contacts, sequences and every email.

## Project layout

```
app/
  admin/                 Overview, Inbox, Sequences (canvas and people), Contacts, Templates,
                         Mailboxes, Do not contact, Scoring, Settings, sign-in
  api/admin/             Admin JSON API
  api/cron/              run and inbox jobs
  api/o/                 Open pixel, tracked links, unsubscribe
  api/v1/                Public API
components/
  app/                   Navigation, sequence editor (React Flow), email preview, API helper
  ui/                    shadcn/ui primitives
lib/
  sequence/              graph.ts (shape, validation), engine.ts (walks one person), schedule.ts
                         (time zones, windows), dryrun.ts (rehearsal), effects.ts (real effects), starters.ts
  render.ts              Light Markdown, merge fields, conditions, links, pixel, footer
  send.ts                One email: checks, mailbox pick, build, log, SMTP
  runner.ts, cycle.ts    Claiming due people, the send job
  imap-poll.ts, ingest.ts, inbound.ts   Reading, matching and classifying inbound mail
  engage.ts, rules.ts    Opens, clicks, replies, bounces; scoring and stages
  mailboxes.ts, warmup.ts   Mailboxes, rotation, warm-up and health
  contacts.ts, contact-fields.ts, enroll.ts, suppression.ts   People and the do-not-contact list
  tokens.ts, crypto.ts, url-guard.ts   Signed links, password encryption, SSRF guard
  webhooks.ts, notify.ts Webhooks and alerts
scripts/seed.ts          Demo data
tests/                   Unit and integration tests
```

## Known limits

- **One workspace, one admin password.** Built for one person or a small team sharing a login. Run a second install for a second workspace.
- **Email only.** No LinkedIn steps, calls or tasks.
- **Replies need IMAP.** A mailbox without IMAP details still sends, but its replies are not read, so sequences do not stop on them. Google and Microsoft accounts need an app password; OAuth sign-in to mailboxes is not supported yet.
- **Reply intent is rule-based.** It is predictable and free, but it reads English phrasing and will miss subtle replies. Check the inbox rather than trusting the label alone.
- **Open counts are approximate** because of mail privacy protection. Machine opens are filtered out, which also hides some real ones.
- **No inbox placement testing** (seed lists) and no built-in mailbox-to-mailbox warm-up network. The warm-up here is a sending ramp.

## Roadmap

- OAuth sign-in for Google and Microsoft mailboxes
- Optional AI reply labelling and first-line personalisation
- Tasks for manual steps (call, LinkedIn message) inside a sequence
- Several workspaces and users with their own logins
- A send-time report showing reply rates by hour and weekday

## Contributing

Issues and pull requests are welcome. Please read [CONTRIBUTING.md](CONTRIBUTING.md) first, keep `npm run typecheck` and `npm test` green, and add a test with every change.

## License and credit

Released under the [MIT License](LICENSE). Copyright © 2026 **Syed Ali Adnan**. You are free to use, modify and distribute this software, including commercially. If you use Outflow or build on it, please credit **Syed Ali Adnan** with a link to [github.com/Adnanali5454](https://github.com/Adnanali5454) and keep the copyright notice in copies of the code.
