/**
 * Sends one email: checks the do-not-contact list, picks a mailbox with room today, builds the message (merge
 * fields, tracked links, open pixel, footer, List-Unsubscribe headers), logs it, and hands it to SMTP.
 *
 * Nothing goes out without the footer's sender name and postal address (lib/settings.ts sendingBlockers).
 */
import { randomUUID } from "node:crypto"

import { sql } from "@/lib/db"
import { emailDomain, normalizeEmail } from "@/lib/addr"
import { pickMailbox, transportFor, type MailboxRow } from "@/lib/mailboxes"
import { buildEmail, replySubject, type MergeData } from "@/lib/render"
import { getSettings, sendingBlockers } from "@/lib/settings"
import { siteUrl } from "@/lib/site"
import { isSuppressed } from "@/lib/suppression"
import { signToken, trackingSecret } from "@/lib/tokens"

export interface SendInput {
  to: string
  subject: string
  /** Light Markdown (lib/render.ts). */
  body: string
  data?: MergeData
  contactId?: string | null
  enrollmentId?: string | null
  sequenceId?: string | null
  nodeId?: string | null
  templateId?: string | null
  /** Send from this mailbox only (a sequence tied to one mailbox). */
  mailboxId?: string | null
  /** Reply in the thread of this earlier message: same mailbox, "Re: " subject, In-Reply-To and References headers. */
  replyToMessageId?: string | null
  /** A test to yourself: no do-not-contact check, no tracking, not counted in stats or daily limits. */
  test?: boolean
}

export type SendResult =
  | { ok: true; messageId: string; from: string }
  | { ok: false; reason: "suppressed" | "invalid_address" | "no_mailbox" | "rate_limited" | "blocked" | "error"; detail: string; messageId?: string }

/** SMTP answers that mean the address itself is wrong, so trying again cannot help. */
const PERMANENT = /\b55[0-4]\b|5\.1\.[0-9]|user unknown|no such user|mailbox unavailable|recipient (address )?rejected|does not exist/i

export async function sendEmail(input: SendInput): Promise<SendResult> {
  const to = normalizeEmail(input.to)
  if (!to) return { ok: false, reason: "invalid_address", detail: "not a valid email address" }
  if (!input.test) {
    const s = await isSuppressed(to)
    if (s.suppressed) return { ok: false, reason: "suppressed", detail: s.reason ?? "on the do-not-contact list" }
  }
  const settings = await getSettings()
  const blockers = sendingBlockers(settings)
  if (blockers.length) return { ok: false, reason: "blocked", detail: blockers.join(" ") }
  const secret = trackingSecret()
  if (!secret) return { ok: false, reason: "blocked", detail: "Set OUTFLOW_SECRET (or SESSION_SECRET) so links can be signed." }

  // A follow-up in the same thread goes from the mailbox that sent the first email, as a reply to it.
  let thread: { header: string; subject: string; mailboxId: string; references: string | null } | null = null
  if (input.replyToMessageId) {
    const [prev] = await sql`SELECT header_message_id, subject, mailbox_id, in_reply_to FROM messages WHERE id = ${input.replyToMessageId} AND status = 'sent'`
    if (prev?.header_message_id && prev.mailbox_id) {
      thread = { header: String(prev.header_message_id), subject: String(prev.subject), mailboxId: String(prev.mailbox_id), references: prev.in_reply_to ? String(prev.in_reply_to) : null }
    }
  }
  const pick = await pickMailbox(thread?.mailboxId ?? input.mailboxId ?? null)
  if (pick.kind === "none") return { ok: false, reason: "no_mailbox", detail: pick.detail }
  if (pick.kind === "full") return { ok: false, reason: "rate_limited", detail: pick.detail }
  const box: MailboxRow = pick.mailbox

  const id = randomUUID()
  const domain = emailDomain(box.from_email) ?? "localhost"
  const headerId = `<${id}@${domain}>`
  const base = siteUrl()
  const unsubscribeUrl = `${base}/api/o/u/${signToken({ kind: "u", messageId: id }, secret)}`
  const track = !input.test
  const built = buildEmail({
    subject: thread && !input.subject.trim() ? replySubject(thread.subject) : input.subject,
    body: input.body,
    data: { email: to, ...(input.data ?? {}) },
    footer: { senderName: settings.sender_name, postalAddress: settings.postal_address, note: settings.footer_note, unsubscribeUrl },
    trackUrl: (idx) => `${base}/api/o/c/${signToken({ kind: "c", messageId: id, idx }, secret)}`,
    pixelUrl: `${base}/api/o/o/${signToken({ kind: "o", messageId: id }, secret)}`,
    track,
    pixel: settings.track_opens,
  })
  const subject = thread ? replySubject(built.subject || thread.subject) : built.subject
  if (!subject) return { ok: false, reason: "blocked", detail: "the email has no subject" }

  await sql`
    INSERT INTO messages (id, contact_id, enrollment_id, sequence_id, node_id, template_id, mailbox_id, to_email, from_email, subject, body_html, body_text, header_message_id, in_reply_to, test)
    VALUES (${id}, ${input.contactId ?? null}, ${input.enrollmentId ?? null}, ${input.sequenceId ?? null}, ${input.nodeId ?? null}, ${input.templateId ?? null}, ${box.id},
            ${to}, ${box.from_email}, ${subject.slice(0, 300)}, ${built.html}, ${built.text}, ${headerId}, ${thread?.header ?? null}, ${!!input.test})`
  for (const l of built.links) await sql`INSERT INTO message_links (message_id, idx, url) VALUES (${id}, ${l.idx}, ${l.url}) ON CONFLICT DO NOTHING`

  try {
    await transportFor(box).sendMail({
      from: box.from_name ? { name: box.from_name, address: box.from_email } : box.from_email,
      to,
      replyTo: box.reply_to ?? undefined,
      subject,
      html: built.html,
      text: built.text,
      messageId: headerId,
      ...(thread ? { inReplyTo: thread.header, references: [thread.references, thread.header].filter(Boolean).join(" ") } : {}),
      headers: input.test ? {} : { "List-Unsubscribe": `<${unsubscribeUrl}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" },
    })
    await sql`UPDATE messages SET status = 'sent', sent_at = NOW() WHERE id = ${id}`
    if (input.contactId && !input.test) await sql`UPDATE contacts SET last_contacted_at = NOW() WHERE id = ${input.contactId}`
    return { ok: true, messageId: id, from: box.from_email }
  } catch (err) {
    const detail = (err instanceof Error ? err.message : String(err)).slice(0, 500)
    const code = Number((err as { responseCode?: number }).responseCode ?? 0)
    const permanent = (code >= 550 && code <= 554 && PERMANENT.test(detail)) || /recipient|user unknown|no such user/i.test(detail) && code >= 500
    await sql`UPDATE messages SET status = 'failed', error = ${detail} WHERE id = ${id}`
    // A login or connection problem is the mailbox's, not the person's: note it on the mailbox.
    if (!permanent && (code === 535 || /auth|login|ECONNREFUSED|ETIMEDOUT|ENOTFOUND|certificate/i.test(detail))) {
      await sql`UPDATE mailboxes SET last_error = ${detail.slice(0, 300)}, updated_at = NOW() WHERE id = ${box.id}`
    }
    return { ok: false, reason: permanent ? "invalid_address" : "error", detail, messageId: id }
  }
}
