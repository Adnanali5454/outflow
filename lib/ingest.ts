/**
 * Brings an email that reached a sending mailbox into the Inbox. A person's reply is stored, labelled with
 * what it means (interested, not now, wrong person...), counted, and stops their sequence; a hard bounce or a
 * spam complaint puts the address on the do-not-contact list; an out-of-office is kept but earns nothing; a
 * request to stop is honoured. Mail from people you never wrote to is left alone.
 */
import { sql } from "@/lib/db"
import { normalizeEmail } from "@/lib/addr"
import { bounceRecipient, classifyInbound, INTENT_LABEL, isHardBounce, replyBody, replyIntent, type InboundKind } from "@/lib/inbound"
import { recordEngagement } from "@/lib/engage"
import { checkHealth } from "@/lib/mailboxes"
import { notifyOwner } from "@/lib/notify"
import { getSettings } from "@/lib/settings"
import { suppress } from "@/lib/suppression"
import { sendWebhook } from "@/lib/webhooks"

export interface ParsedMail {
  from: string
  fromName?: string | null
  subject: string
  text: string
  messageId?: string | null
  inReplyTo?: string | null
  references?: string | null
  headers: Record<string, string>
  date?: Date | null
}

export interface IngestResult { kind: InboundKind | "duplicate" | "ignored"; messageId?: string }

/** How far back a reply is matched to the last email sent to that address, when its headers do not say. */
export const MATCH_DAYS = 120

/** The email of ours this one answers: by the Message-ID it replies to (or references), else the latest one we sent that address. */
async function findOriginal(fromEmail: string, ids: string[]): Promise<{ id: string; contact_id: string | null; sequence_id: string | null } | null> {
  if (ids.length) {
    const [m] = await sql`SELECT id, contact_id, sequence_id FROM messages WHERE direction = 'out' AND NOT test AND header_message_id = ANY(${ids}::text[]) ORDER BY created_at DESC LIMIT 1`
    if (m) return { id: String(m.id), contact_id: m.contact_id ? String(m.contact_id) : null, sequence_id: m.sequence_id ? String(m.sequence_id) : null }
  }
  const [m] = await sql`
    SELECT id, contact_id, sequence_id FROM messages
     WHERE direction = 'out' AND NOT test AND status = 'sent' AND LOWER(to_email) = ${fromEmail} AND created_at > NOW() - make_interval(days => ${MATCH_DAYS})
     ORDER BY created_at DESC LIMIT 1`
  return m ? { id: String(m.id), contact_id: m.contact_id ? String(m.contact_id) : null, sequence_id: m.sequence_id ? String(m.sequence_id) : null } : null
}

const messageIds = (...raw: (string | null | undefined)[]) => [...new Set(raw.flatMap((r) => (r ?? "").match(/<[^<>\s]+>/g) ?? []))]

export async function ingestInbound(mailboxId: string, mail: ParsedMail): Promise<IngestResult> {
  const kind = classifyInbound({ from: mail.from, subject: mail.subject, text: mail.text, headers: mail.headers })

  if (kind === "bounce" || kind === "complaint") {
    const about = normalizeEmail(bounceRecipient(mail.text))
    if (!about) return { kind: "ignored" }
    if (kind === "bounce" && !isHardBounce(mail.text)) return { kind: "ignored" } // a full mailbox is not a reason to stop writing
    const [orig] = await sql`SELECT id FROM messages WHERE direction = 'out' AND NOT test AND LOWER(to_email) = ${about} ORDER BY created_at DESC LIMIT 1`
    if (orig) await recordEngagement({ type: kind === "bounce" ? "bounced" : "complaint", messageId: String(orig.id) })
    else await suppress("email", about, kind === "bounce" ? "bounced" : "complaint", "mailbox")
    const health = await checkHealth()
    for (const p of health.pausedMailboxes) {
      await sendWebhook("mailbox.paused", { mailbox_id: p.id, email: p.email, reason: p.reason })
      await notifyOwner(`Mailbox ${p.email} paused`, [`${p.email} was paused automatically: ${p.reason}.`, "Check the list you are sending to before resuming it."], "/admin/mailboxes")
    }
    if (health.workspaceReason) await notifyOwner("Sequences paused", [`${health.pausedSequences} sequence(s) were paused: ${health.workspaceReason}.`, "This usually means a list with many bad addresses."], "/admin/sequences")
    return { kind, messageId: orig ? String(orig.id) : undefined }
  }

  const from = normalizeEmail(mail.from)
  if (!from) return { kind: "ignored" }
  const original = await findOriginal(from, messageIds(mail.inReplyTo, mail.references))
  if (!original) return { kind: "ignored" }

  const headerId = mail.messageId || null
  const body = replyBody(mail.text).slice(0, 10_000)
  const intent = kind === "reply" ? replyIntent(mail.text) : null
  const rows = await sql`
    INSERT INTO messages (direction, contact_id, sequence_id, mailbox_id, to_email, from_email, subject, body_text, status, header_message_id, in_reply_to, intent, sent_at, handled_at)
    VALUES ('in', ${original.contact_id}, ${original.sequence_id}, ${mailboxId}, ${from}, ${from}, ${mail.subject.slice(0, 300)}, ${body}, ${kind === "auto_reply" ? "auto_reply" : "received"},
            ${headerId}, ${mail.inReplyTo ?? null}, ${intent}, ${(mail.date ?? new Date()).toISOString()}, ${kind === "auto_reply" ? new Date().toISOString() : null})
    ON CONFLICT DO NOTHING RETURNING id`
  if (!rows.length) return { kind: "duplicate" }
  const id = String(rows[0].id)
  if (kind === "auto_reply") return { kind, messageId: id }

  const who = mail.fromName ? `${mail.fromName} <${from}>` : from
  if (kind === "stop") {
    await recordEngagement({ type: "unsubscribed", messageId: original.id })
    await notifyOwner(`${from} asked to stop`, [`${who} asked not to be contacted again. They are on the do-not-contact list and every sequence for them has stopped.`], "/admin/inbox")
    return { kind, messageId: id }
  }
  await recordEngagement({ type: "replied", messageId: original.id })
  await sendWebhook("reply.received", { message_id: id, original_message_id: original.id, contact_id: original.contact_id, sequence_id: original.sequence_id, from, from_name: mail.fromName ?? null, subject: mail.subject, body, intent })
  if ((await getSettings()).alert_on_reply) {
    await notifyOwner(`${INTENT_LABEL[intent ?? "other"]}: reply from ${mail.fromName || from}`, [`${who} replied to "${mail.subject}":`, body.slice(0, 1200)], "/admin/inbox")
  }
  return { kind, messageId: id }
}
