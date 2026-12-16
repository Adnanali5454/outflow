/**
 * Sending, tracking, replies, bounces, the do-not-contact list and the runner against a real Postgres
 * (TEST_DATABASE_URL). SMTP is a fake transport: nothing leaves the machine.
 */
import { afterAll, beforeAll, beforeEach, expect, vi } from "vitest"

import { describif, hasIntegrationDb, itif } from "./setup"

const on = hasIntegrationDb()
const describe = describif(on)
const it = itif(on)

const smtp = vi.hoisted(() => ({ sent: [] as Record<string, unknown>[], fail: null as null | (Error & { responseCode?: number }) }))
vi.mock("nodemailer", () => ({
  default: {
    createTransport: () => ({
      async sendMail(m: Record<string, unknown>) {
        if (smtp.fail) throw smtp.fail
        smtp.sent.push(m)
        return { messageId: m.messageId }
      },
      async verify() { return true },
    }),
  },
}))

let db: typeof import("@/lib/db")
let send: typeof import("@/lib/send")
let engage: typeof import("@/lib/engage")
let ingest: typeof import("@/lib/ingest")
let supp: typeof import("@/lib/suppression")
let contacts: typeof import("@/lib/contacts")
let mailboxes: typeof import("@/lib/mailboxes")
let settings: typeof import("@/lib/settings")
let sequences: typeof import("@/lib/sequences")
let enroll: typeof import("@/lib/enroll")
let runner: typeof import("@/lib/runner")
let tokens: typeof import("@/lib/tokens")
let clickRoute: typeof import("@/app/api/o/c/[token]/route")
let pixelRoute: typeof import("@/app/api/o/o/[token]/route")
let unsubRoute: typeof import("@/app/api/o/u/[token]/route")

const SECRET = "s".repeat(40) // throwaway test value
let boxId = ""

beforeAll(async () => {
  if (!on) return
  process.env.SESSION_SECRET = SECRET
  process.env.OUTFLOW_SECRET = SECRET
  process.env.NEXT_PUBLIC_APP_URL = "https://out.example.com"
  delete process.env.OUTFLOW_WEBHOOK_URL
  delete process.env.ALERT_EMAIL
  db = await import("@/lib/db")
  send = await import("@/lib/send")
  engage = await import("@/lib/engage")
  ingest = await import("@/lib/ingest")
  supp = await import("@/lib/suppression")
  contacts = await import("@/lib/contacts")
  mailboxes = await import("@/lib/mailboxes")
  settings = await import("@/lib/settings")
  sequences = await import("@/lib/sequences")
  enroll = await import("@/lib/enroll")
  runner = await import("@/lib/runner")
  tokens = await import("@/lib/tokens")
  clickRoute = await import("@/app/api/o/c/[token]/route")
  pixelRoute = await import("@/app/api/o/o/[token]/route")
  unsubRoute = await import("@/app/api/o/u/[token]/route")
})

afterAll(async () => {
  if (on) await db.closeDb()
})

beforeEach(async () => {
  if (!on) return
  await db.sql`TRUNCATE contacts, suppressions, mailboxes, templates, sequences, enrollments, messages, message_links, events, score_rules, score_log, settings, rate_limits CASCADE`
  smtp.sent.length = 0
  smtp.fail = null
  await settings.saveSettings({ sender_name: "Example Ltd", postal_address: "1 Example Street, Example City", alert_on_reply: false })
  const box = await mailboxes.saveMailbox(mailboxes.MailboxInput.parse({ from_name: "Sam", from_email: "sam@example.com", smtp_host: "smtp.example.com", smtp_user: "sam@example.com", smtp_pass: "app-password", daily_limit: 50, warmup: false }))
  boxId = String(box!.id)
})

const params = (token: string) => ({ params: Promise.resolve({ token }) })
const later = new Date(Date.now() + 60_000) // engagement a minute after sending: a person, not a prefetch

async function contact(email = "ana@example.com", extra: Record<string, unknown> = {}) {
  return (await contacts.upsertContact({ email, first_name: "Ana", company: "Acme", ...extra })).id
}

describe("sendEmail", () => {
  it("refuses to send until the footer has a name and a postal address", async () => {
    await settings.saveSettings({ sender_name: "", postal_address: "" })
    const r = await send.sendEmail({ to: "ana@example.com", subject: "Hi", body: "Hello" })
    expect(r).toMatchObject({ ok: false, reason: "blocked" })
    expect(smtp.sent).toHaveLength(0)
  })

  it("sends with merge fields, tracked links, footer and one-click unsubscribe headers", async () => {
    const id = await contact()
    const r = await send.sendEmail({ to: "Ana@Example.com", subject: "Hi {{first_name}}", body: "See [this](https://example.org/page).", data: { first_name: "Ana" }, contactId: id })
    expect(r.ok).toBe(true)
    const m = smtp.sent[0]
    expect(m.to).toBe("ana@example.com")
    expect(m.subject).toBe("Hi Ana")
    expect(String(m.html)).toContain("https://out.example.com/api/o/c/")
    expect(String(m.html)).toContain("1 Example Street")
    expect((m.headers as Record<string, string>)["List-Unsubscribe-Post"]).toBe("List-Unsubscribe=One-Click")
    const [row] = await db.sql`SELECT status, mailbox_id FROM messages WHERE id = ${r.ok ? r.messageId : ""}`
    expect(row).toMatchObject({ status: "sent", mailbox_id: boxId })
    const [c] = await db.sql`SELECT last_contacted_at FROM contacts WHERE id = ${id}`
    expect(c.last_contacted_at).not.toBeNull()
  })

  it("never writes to an address or domain on the do-not-contact list", async () => {
    await supp.suppress("email", "gone@example.com", "unsubscribed")
    await supp.suppress("domain", "@www.blocked.example", "competitor")
    expect(await send.sendEmail({ to: "gone@example.com", subject: "Hi", body: "x" })).toMatchObject({ ok: false, reason: "suppressed" })
    expect(await send.sendEmail({ to: "anyone@blocked.example", subject: "Hi", body: "x" })).toMatchObject({ ok: false, reason: "suppressed" })
    expect(smtp.sent).toHaveLength(0)
  })

  it("replies in the same thread from the same mailbox", async () => {
    const first = await send.sendEmail({ to: "ana@example.com", subject: "Quick question", body: "Hello" })
    if (!first.ok) throw new Error("first send failed")
    await mailboxes.saveMailbox(mailboxes.MailboxInput.parse({ from_email: "other@example.com", smtp_host: "smtp.example.com", smtp_user: "other@example.com", smtp_pass: "pw", daily_limit: 500, warmup: false }))
    const second = await send.sendEmail({ to: "ana@example.com", subject: "", body: "Bumping this", replyToMessageId: first.messageId })
    expect(second.ok).toBe(true)
    const m = smtp.sent[1]
    expect(m.subject).toBe("Re: Quick question")
    expect(m.inReplyTo).toBe(smtp.sent[0].messageId)
    expect(second.ok && second.from).toBe("sam@example.com")
  })

  it("marks a permanent SMTP rejection as a bad address and a login failure on the mailbox", async () => {
    smtp.fail = Object.assign(new Error("550 5.1.1 user unknown"), { responseCode: 550 })
    expect(await send.sendEmail({ to: "nobody@example.com", subject: "Hi", body: "x" })).toMatchObject({ ok: false, reason: "invalid_address" })
    smtp.fail = Object.assign(new Error("535 Authentication failed"), { responseCode: 535 })
    expect(await send.sendEmail({ to: "ana@example.com", subject: "Hi", body: "x" })).toMatchObject({ ok: false, reason: "error" })
    const [b] = await db.sql`SELECT last_error FROM mailboxes WHERE id = ${boxId}`
    expect(String(b.last_error)).toMatch(/Authentication/)
  })

  it("says when every mailbox is full or paused", async () => {
    await db.sql`UPDATE mailboxes SET daily_limit = 1`
    expect((await send.sendEmail({ to: "a@example.com", subject: "Hi", body: "x" })).ok).toBe(true)
    expect(await send.sendEmail({ to: "b@example.com", subject: "Hi", body: "x" })).toMatchObject({ ok: false, reason: "rate_limited" })
    await mailboxes.setMailboxStatus(boxId, "paused", "testing")
    expect(await send.sendEmail({ to: "b@example.com", subject: "Hi", body: "x" })).toMatchObject({ ok: false, reason: "no_mailbox" })
  })
})

describe("tracking routes", () => {
  async function sent() {
    const id = await contact()
    const r = await send.sendEmail({ to: "ana@example.com", subject: "Hi", body: "Read [it](https://example.org/a?x=1).", contactId: id })
    if (!r.ok) throw new Error("send failed")
    await db.sql`UPDATE messages SET sent_at = NOW() - INTERVAL '1 hour' WHERE id = ${r.messageId}`
    return { contactId: id, messageId: r.messageId }
  }

  it("redirects a click to the stored address and counts it once per person", async () => {
    const { messageId } = await sent()
    const t = tokens.signToken({ kind: "c", messageId, idx: 0 }, SECRET)
    const res = await clickRoute.GET(new Request(`https://out.example.com/api/o/c/${t}`, { headers: { "user-agent": "Mozilla/5.0" } }), params(t))
    expect(res.status).toBe(302)
    expect(res.headers.get("location")).toBe("https://example.org/a?x=1")
    expect(res.headers.get("referrer-policy")).toBe("no-referrer")
    const [m] = await db.sql`SELECT click_count, first_click_at, first_open_at FROM messages WHERE id = ${messageId}`
    expect(m.click_count).toBe(1)
    expect(m.first_open_at).not.toBeNull()
  })

  it("logs but does not count a security scanner's click, and rejects forged or unknown links", async () => {
    const { messageId } = await sent()
    const t = tokens.signToken({ kind: "c", messageId, idx: 0 }, SECRET)
    await clickRoute.GET(new Request("https://out.example.com/x", { headers: { "user-agent": "Mimecast URL Protect" } }), params(t))
    const [m] = await db.sql`SELECT click_count FROM messages WHERE id = ${messageId}`
    expect(m.click_count).toBe(0)
    const [e] = await db.sql`SELECT machine FROM events WHERE message_id = ${messageId} AND type = 'clicked'`
    expect(e.machine).toBe(true)
    expect((await clickRoute.GET(new Request("https://x"), params(t + "x"))).status).toBe(404)
    const other = tokens.signToken({ kind: "c", messageId, idx: 7 }, SECRET)
    expect((await clickRoute.GET(new Request("https://x"), params(other))).status).toBe(404)
  })

  it("always answers the pixel with a GIF and counts a real open", async () => {
    const { messageId } = await sent()
    const t = tokens.signToken({ kind: "o", messageId }, SECRET)
    const res = await pixelRoute.GET(new Request("https://x", { headers: { "user-agent": "Mozilla/5.0" } }), params(t))
    expect(res.headers.get("content-type")).toBe("image/gif")
    const bad = await pixelRoute.GET(new Request("https://x"), params("nope"))
    expect(bad.headers.get("content-type")).toBe("image/gif")
    const [m] = await db.sql`SELECT open_count FROM messages WHERE id = ${messageId}`
    expect(m.open_count).toBe(1)
  })

  it("shows a confirm page on GET and unsubscribes on POST, stopping sequences", async () => {
    const { messageId } = await sent()
    const t = tokens.signToken({ kind: "u", messageId }, SECRET)
    const page = await unsubRoute.GET(new Request("https://x"), params(t))
    expect(page.status).toBe(200)
    expect(await supp.isSuppressed("ana@example.com")).toMatchObject({ suppressed: false })
    const done = await unsubRoute.POST(new Request("https://x", { method: "POST" }), params(t))
    expect(done.status).toBe(200)
    expect(await supp.isSuppressed("ana@example.com")).toMatchObject({ suppressed: true })
  })
})

describe("engagement, replies and bounces", () => {
  async function sentTo(email = "ana@example.com") {
    const id = await contact(email)
    const r = await send.sendEmail({ to: email, subject: "Hello", body: "x", contactId: id })
    if (!r.ok) throw new Error("send failed")
    await db.sql`UPDATE messages SET sent_at = NOW() - INTERVAL '1 hour' WHERE id = ${r.messageId}`
    return { contactId: id, messageId: r.messageId }
  }

  it("applies score rules once and moves the stage forward only", async () => {
    const { contactId, messageId } = await sentTo()
    await db.sql`INSERT INTO score_rules (name, event, url_contains, points, stage_to, once) VALUES ('Pricing click', 'clicked', 'pricing', 20, 'marketing_qualified', TRUE)`
    const a = await engage.recordEngagement({ type: "clicked", messageId, url: "https://example.org/pricing", ua: "Mozilla/5.0", at: later })
    expect(a).toMatchObject({ recorded: true, machine: false, points: 20, stage: "marketing_qualified" })
    const b = await engage.recordEngagement({ type: "clicked", messageId, url: "https://example.org/pricing", ua: "Mozilla/5.0", at: later })
    expect(b.points).toBe(0)
    const [c] = await db.sql`SELECT score, stage FROM contacts WHERE id = ${contactId}`
    expect(c).toMatchObject({ score: 20, stage: "marketing_qualified" })
  })

  it("files a reply in the inbox with its intent and stops the person's sequence", async () => {
    const { contactId } = await sentTo()
    const seq = await sequences.createSequence(sequences.SequenceInput.parse({ name: "S", graph: { nodes: [{ id: "e1", type: "email", config: { subject: "a", body: "b" } }], edges: [] } }))
    await db.sql`INSERT INTO enrollments (sequence_id, contact_id, email) VALUES (${seq!.id}, ${contactId}, 'ana@example.com')`
    const [orig] = await db.sql`SELECT header_message_id FROM messages WHERE direction = 'out'`
    const r = await ingest.ingestInbound(boxId, { from: "Ana@example.com", subject: "Re: Hello", text: "Sounds interesting, send me pricing.\n\nOn Mon, 14 Dec 2026 at 10:00 Sam wrote:\n> x", inReplyTo: String(orig.header_message_id), messageId: "<reply-1@example.com>", headers: {} })
    expect(r.kind).toBe("reply")
    const [inb] = await db.sql`SELECT intent, body_text FROM messages WHERE direction = 'in'`
    expect(inb).toMatchObject({ intent: "interested", body_text: "Sounds interesting, send me pricing." })
    const [en] = await db.sql`SELECT state, reason FROM enrollments`
    expect(en).toMatchObject({ state: "stopped", reason: "replied" })
    expect((await ingest.ingestInbound(boxId, { from: "ana@example.com", subject: "Re: Hello", text: "again", messageId: "<reply-1@example.com>", headers: {} })).kind).toBe("duplicate")
  })

  it("treats an out-of-office as an automatic reply that stops nothing", async () => {
    const { contactId } = await sentTo()
    const seq = await sequences.createSequence(sequences.SequenceInput.parse({ name: "S", graph: { nodes: [{ id: "e1", type: "email", config: { subject: "a", body: "b" } }], edges: [] } }))
    await db.sql`INSERT INTO enrollments (sequence_id, contact_id, email) VALUES (${seq!.id}, ${contactId}, 'ana@example.com')`
    const r = await ingest.ingestInbound(boxId, { from: "ana@example.com", subject: "Out of office", text: "Back Monday", headers: { "auto-submitted": "auto-replied" } })
    expect(r.kind).toBe("auto_reply")
    const [en] = await db.sql`SELECT state FROM enrollments`
    expect(en.state).toBe("active")
  })

  it("puts a hard bounce on the do-not-contact list and ignores a soft one", async () => {
    await sentTo("gone@example.com")
    const soft = await ingest.ingestInbound(boxId, { from: "MAILER-DAEMON@mx.example.com", subject: "Delivery Status Notification (Delay)", text: "Final-Recipient: rfc822; gone@example.com\nStatus: 4.2.2 mailbox full", headers: {} })
    expect(soft.kind).toBe("ignored")
    const hard = await ingest.ingestInbound(boxId, { from: "MAILER-DAEMON@mx.example.com", subject: "Undeliverable", text: "Final-Recipient: rfc822; gone@example.com\nStatus: 5.1.1 user unknown", headers: {} })
    expect(hard.kind).toBe("bounce")
    expect(await supp.isSuppressed("gone@example.com")).toMatchObject({ suppressed: true, reason: "bounced" })
  })

  it("pauses a mailbox after a spam complaint", async () => {
    await sentTo("ana@example.com")
    await ingest.ingestInbound(boxId, { from: "fbl@isp.example", subject: "Complaint", text: "Feedback-Type: abuse\nOriginal-Rcpt-To: ana@example.com", headers: { "content-type": 'multipart/report; report-type="feedback-report"' } })
    const [b] = await db.sql`SELECT status, paused_reason FROM mailboxes WHERE id = ${boxId}`
    expect(b.status).toBe("paused")
    expect(String(b.paused_reason)).toMatch(/complaint/)
  })
})

describe("enrolment and the runner", () => {
  const graph = {
    nodes: [
      { id: "e1", type: "email", config: { subject: "Hi {{first_name}}", body: "First email" } },
      { id: "w1", type: "wait", config: { wait: { value: 2, unit: "days" } } },
      { id: "e2", type: "email", config: { same_thread: true, body: "Follow-up" } },
    ],
    edges: [{ from: "e1", to: "w1" }, { from: "w1", to: "e2" }],
  }
  const always = { send_from_hour: 0, send_to_hour: 24, skip_weekends: false, daily_cap: 2 }

  async function activeSequence(extra: Record<string, unknown> = {}) {
    const s = await sequences.createSequence(sequences.SequenceInput.parse({ name: "Intro", graph, settings: always, ...extra }))
    await sequences.setSequenceStatus(String(s!.id), "active")
    return String(s!.id)
  }

  it("refuses to switch on a sequence with problems", async () => {
    const s = await sequences.createSequence(sequences.SequenceInput.parse({ name: "Broken", graph: { nodes: [{ id: "w", type: "wait", config: {} }], edges: [] } }))
    await expect(sequences.setSequenceStatus(String(s!.id), "active")).rejects.toThrow(/time or an event/)
  })

  it("enrols once, skips the do-not-contact list, sends, waits, and follows up in the thread", async () => {
    const sid = await activeSequence()
    const a = await contact("ana@example.com")
    const b = await contact("bo@example.com")
    await supp.suppress("email", "bo@example.com", "unsubscribed")
    expect(await enroll.enrollContacts(sid, [a, b, a, "00000000-0000-0000-0000-000000000000"])).toEqual({ enrolled: 1, skippedSuppressed: 1, skippedAlready: 0, skippedMissing: 1 })
    expect((await enroll.enrollContacts(sid, [a])).skippedAlready).toBe(1)

    const run1 = await runner.runDueEnrollments({ onlySequenceId: sid })
    expect(run1).toMatchObject({ claimed: 1, sent: 1, waiting: 1 })
    expect(smtp.sent[0].subject).toBe("Hi Ana")
    const [en] = await db.sql`SELECT current_node, next_run_at FROM enrollments WHERE sequence_id = ${sid}`
    expect(en.current_node).toBe("w1")
    expect(new Date(en.next_run_at).getTime()).toBeGreaterThan(Date.now() + 47 * 3_600_000)

    // Time passes: the wait is over.
    await db.sql`UPDATE enrollments SET next_run_at = NOW() - INTERVAL '1 minute', data = jsonb_set(data, '{_wait,until}', to_jsonb((NOW() - INTERVAL '1 minute')::text))`
    const run2 = await runner.runDueEnrollments({ onlySequenceId: sid })
    expect(run2).toMatchObject({ sent: 1, done: 1 })
    expect(smtp.sent[1].subject).toBe("Re: Hi Ana")
    expect(smtp.sent[1].inReplyTo).toBe(smtp.sent[0].messageId)
  })

  it("keeps to the sequence's daily cap", async () => {
    const sid = await activeSequence()
    const ids = [await contact("a1@example.com"), await contact("a2@example.com"), await contact("a3@example.com")]
    await enroll.enrollContacts(sid, ids)
    const r = await runner.runDueEnrollments({ onlySequenceId: sid })
    expect(r.sent).toBe(2)
    expect(smtp.sent).toHaveLength(2)
  })

  it("does nothing for a paused sequence and stops people when their domain is blocked", async () => {
    const sid = await activeSequence()
    const a = await contact("ana@acme.example")
    await enroll.enrollContacts(sid, [a])
    await sequences.setSequenceStatus(sid, "paused")
    expect((await runner.runDueEnrollments({ onlySequenceId: sid })).claimed).toBe(0)
    await supp.suppress("domain", "acme.example", "asked us to stop")
    const [en] = await db.sql`SELECT state FROM enrollments`
    expect(en.state).toBe("stopped")
  })

  it("enrols by tag", async () => {
    const sid = await activeSequence()
    await contact("t1@example.com", { tags: ["webinar"] })
    await contact("t2@example.com", { tags: ["other"] })
    expect((await enroll.enrollByTag(sid, "Webinar")).enrolled).toBe(1)
  })
})

describe("contacts and the public API", () => {
  it("imports a CSV, merging duplicates and counting bad rows and suppressed people", async () => {
    await supp.suppress("email", "blocked@example.com", "unsubscribed")
    const csv = "Name,Email,Company,Industry\nAna Silva,ana@example.com,Acme,Retail\nAna S,ANA@example.com,Acme Ltd,\nBad,not-an-email,,\nBlocked Person,blocked@example.com,,\n"
    const r = await contacts.importCsv(csv, { tag: "Q1 list" })
    expect(r).toMatchObject({ rows: 4, created: 2, invalid: 1, duplicates: 1, suppressed: 1 })
    const list = await contacts.listContacts({ tag: "q1-list" })
    expect(list.total).toBe(2)
    const ana = list.rows.find((x) => x.email === "ana@example.com")!
    expect(ana).toMatchObject({ first_name: "Ana", last_name: "Silva" })
    expect((ana.fields as Record<string, string>).industry).toBe("Retail")
  })

  it("needs the API key and creates a contact with it", async () => {
    process.env.OUTFLOW_API_KEY = "k".repeat(32) // throwaway test value
    const route = await import("@/app/api/v1/contacts/route")
    const body = JSON.stringify({ email: "api@example.com", first_name: "Api" })
    const denied = await route.POST(new Request("https://out.example.com/api/v1/contacts", { method: "POST", body, headers: { "content-type": "application/json" } }), undefined)
    expect(denied.status).toBe(401)
    const wrong = await route.POST(new Request("https://out.example.com/api/v1/contacts", { method: "POST", body, headers: { "content-type": "application/json", authorization: `Bearer ${"x".repeat(32)}` } }), undefined)
    expect(wrong.status).toBe(401)
    const ok = await route.POST(new Request("https://out.example.com/api/v1/contacts", { method: "POST", body, headers: { "content-type": "application/json", authorization: `Bearer ${"k".repeat(32)}` } }), undefined)
    expect(ok.status).toBe(201)
    const [c] = await db.sql`SELECT first_name, source FROM contacts WHERE email = 'api@example.com'`
    expect(c).toMatchObject({ first_name: "Api", source: "api" })
  })
})
