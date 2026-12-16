/**
 * Reads each mailbox's inbox over IMAP for replies, bounces and complaints, and hands every new message to
 * ingestInbound. A mailbox is read from the last message it was read up to, so nothing is imported twice. The
 * first read looks back 14 days only. Messages are only read: never moved, flagged or deleted.
 */
import { simpleParser } from "mailparser"

import { sql } from "@/lib/db"
import { ingestInbound, type ParsedMail } from "@/lib/ingest"
import { imapClientFor, type MailboxRow } from "@/lib/mailboxes"

export const MAX_PER_MAILBOX = 60
export const FIRST_READ_DAYS = 14

export interface PollSummary { mailboxes: number; read: number; replies: number; bounces: number; complaints: number; errors: number }

/** mailparser gives structured headers ({ value, params }); the classifier wants them back as text, params included (Content-Type report-type). */
function headerMap(headers: Map<string, unknown>): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [k, v] of headers) {
    if (typeof v === "string") out[k.toLowerCase()] = v
    else if (v && typeof v === "object" && "value" in v) {
      const { value, params } = v as { value: unknown; params?: Record<string, string> }
      out[k.toLowerCase()] = String(value) + Object.entries(params ?? {}).map(([pk, pv]) => `; ${pk}=${pv}`).join("")
    } else out[k.toLowerCase()] = String(v)
  }
  return out
}

export async function pollMailboxes(onlyId?: string): Promise<PollSummary> {
  const out: PollSummary = { mailboxes: 0, read: 0, replies: 0, bounces: 0, complaints: 0, errors: 0 }
  const boxes = (onlyId ? await sql`SELECT * FROM mailboxes WHERE id = ${onlyId}` : await sql`SELECT * FROM mailboxes WHERE imap_host IS NOT NULL`) as MailboxRow[]
  for (const b of boxes) {
    let client
    try {
      client = imapClientFor(b)
    } catch (err) {
      out.errors++
      await sql`UPDATE mailboxes SET imap_error = ${(err instanceof Error ? err.message : String(err)).slice(0, 300)}, imap_checked_at = NOW() WHERE id = ${b.id}`
      continue
    }
    if (!client) continue
    out.mailboxes++
    try {
      await client.connect()
      const lock = await client.getMailboxLock("INBOX")
      try {
        const box = client.mailbox as { uidValidity?: bigint | number; uidNext?: number } | false
        const validity = box ? Number(box.uidValidity ?? 0) : 0
        const known = b.imap_uid_validity !== null && Number(b.imap_uid_validity) === validity
        let from = known ? Number(b.imap_last_uid ?? 0) : 0
        if (!known) {
          const recent = await client.search({ since: new Date(Date.now() - FIRST_READ_DAYS * 86_400_000) }, { uid: true })
          from = recent && recent.length ? Math.min(...recent) - 1 : Number((box && box.uidNext) || 1) - 1
        }
        let last = from
        let n = 0
        for await (const msg of client.fetch(`${from + 1}:*`, { uid: true, source: true }, { uid: true })) {
          if (msg.uid <= from) continue // "N:*" always returns the newest message, even when it is older than N
          if (n++ >= MAX_PER_MAILBOX) break
          last = Math.max(last, msg.uid)
          out.read++
          try {
            const p = await simpleParser(msg.source as Buffer)
            const addr = p.from?.value?.[0]
            const parsed: ParsedMail = {
              from: addr?.address ?? "", fromName: addr?.name || null, subject: p.subject ?? "", text: p.text ?? "",
              messageId: p.messageId ?? `<imap-${b.id}-${validity}-${msg.uid}@outflow>`,
              inReplyTo: typeof p.inReplyTo === "string" ? p.inReplyTo : null,
              references: Array.isArray(p.references) ? p.references.join(" ") : (p.references ?? null),
              headers: headerMap(p.headers as Map<string, unknown>), date: p.date ?? null,
            }
            const r = await ingestInbound(b.id, parsed)
            if (r.kind === "reply" || r.kind === "stop") out.replies++
            if (r.kind === "bounce") out.bounces++
            if (r.kind === "complaint") out.complaints++
          } catch (e) {
            out.errors++
            console.error("[imap] could not import a message:", e instanceof Error ? e.message : e)
          }
        }
        await sql`UPDATE mailboxes SET imap_uid_validity = ${validity}, imap_last_uid = ${last}, imap_checked_at = NOW(), imap_error = NULL WHERE id = ${b.id}`
      } finally {
        lock.release()
      }
    } catch (err) {
      out.errors++
      await sql`UPDATE mailboxes SET imap_checked_at = NOW(), imap_error = ${(err instanceof Error ? err.message : String(err)).slice(0, 300)} WHERE id = ${b.id}`
    } finally {
      await client.logout().catch(() => {})
    }
  }
  return out
}
