/**
 * Sending mailboxes: your own addresses (Google Workspace, Microsoft 365, Zoho, Fastmail, any SMTP server),
 * each with its SMTP login for sending and, optionally, IMAP for reading replies and bounces. Passwords are
 * encrypted at rest (lib/crypto.ts) and never sent back to the browser.
 */
import nodemailer, { type Transporter } from "nodemailer"
import { ImapFlow } from "imapflow"
import { z } from "zod"

import { sql } from "@/lib/db"
import { normalizeEmail } from "@/lib/addr"
import { decryptSecret, encryptSecret } from "@/lib/crypto"
import { dailyCap, mailboxVerdict, workspaceVerdict, type Window } from "@/lib/warmup"

const Host = z.string().trim().min(3).max(253).regex(/^[a-z0-9.-]+$/i, "Enter a host name like smtp.example.com")

export const MailboxInput = z.object({
  from_name: z.string().trim().max(120).default(""),
  from_email: z.string().trim().max(254),
  reply_to: z.string().trim().max(254).nullish(),
  smtp_host: Host,
  smtp_port: z.coerce.number().int().min(1).max(65535).default(587),
  smtp_user: z.string().trim().min(1).max(254),
  /** Leave empty when editing to keep the saved password. */
  smtp_pass: z.string().max(500).optional(),
  imap_host: Host.nullish().or(z.literal("")),
  imap_port: z.coerce.number().int().min(1).max(65535).default(993),
  imap_user: z.string().trim().max(254).nullish(),
  imap_pass: z.string().max(500).optional(),
  daily_limit: z.coerce.number().int().min(1).max(2000).default(50),
  warmup: z.boolean().default(true),
})
export type MailboxInput = z.infer<typeof MailboxInput>

export interface MailboxRow {
  id: string; from_name: string; from_email: string; reply_to: string | null; smtp_host: string; smtp_port: number; smtp_user: string
  smtp_pass_enc: string; imap_host: string | null; imap_port: number; imap_user: string | null; imap_pass_enc: string | null
  daily_limit: number; warmup: boolean; started_at: Date; status: "active" | "paused"; paused_reason: string | null
  imap_uid_validity: string | null; imap_last_uid: string | null; imap_checked_at: Date | null; imap_error: string | null; last_error: string | null
}

const bad = (message: string) => Object.assign(new Error(message), { status: 400 })

/** Zoho, Gmail, Fastmail and most providers name their IMAP host like their SMTP host. */
export function guessImapHost(smtpHost: string): string {
  return smtpHost.replace(/^smtp(\.|-)/i, "imap$1").replace(/^smtppro\./i, "imappro.")
}

/** The mailbox as the admin sees it: no passwords, plus today's numbers. */
export function publicMailbox(m: MailboxRow, sentToday = 0, now = new Date()) {
  const { smtp_pass_enc, imap_pass_enc, ...rest } = m
  const cap = dailyCap({ startedAt: new Date(m.started_at), dailyLimit: m.daily_limit, warmup: m.warmup }, now)
  return { ...rest, has_smtp_password: !!smtp_pass_enc, has_imap: !!(m.imap_host && imap_pass_enc), sent_today: sentToday, cap_today: cap }
}

export async function listMailboxes() {
  const rows = (await sql`SELECT * FROM mailboxes ORDER BY created_at`) as MailboxRow[]
  const counts = await sentTodayByMailbox()
  return rows.map((m) => publicMailbox(m, counts.get(m.id) ?? 0))
}

export async function getMailboxRow(id: string): Promise<MailboxRow | null> {
  const [m] = await sql`SELECT * FROM mailboxes WHERE id = ${id}`
  return (m as MailboxRow) ?? null
}

export async function saveMailbox(input: MailboxInput, id?: string) {
  const from = normalizeEmail(input.from_email)
  if (!from) throw bad("Enter a valid From address.")
  const replyTo = input.reply_to ? normalizeEmail(input.reply_to) : null
  if (input.reply_to && !replyTo) throw bad("Enter a valid Reply-To address, or leave it empty.")
  const existing = id ? await getMailboxRow(id) : null
  if (id && !existing) return null
  const smtpPass = input.smtp_pass ? encryptSecret(input.smtp_pass) : existing?.smtp_pass_enc
  if (!smtpPass) throw bad("Enter the SMTP password (an app password for Google or Microsoft).")
  const imapHost = input.imap_host ? input.imap_host : null
  const imapPass = input.imap_pass ? encryptSecret(input.imap_pass) : imapHost ? (existing?.imap_pass_enc ?? smtpPass) : null
  const v = { ...input, from_email: from, reply_to: replyTo, imap_host: imapHost, imap_user: imapHost ? input.imap_user || input.smtp_user : null }
  try {
    const [row] = existing
      ? await sql`
          UPDATE mailboxes SET from_name = ${v.from_name}, from_email = ${v.from_email}, reply_to = ${v.reply_to}, smtp_host = ${v.smtp_host}, smtp_port = ${v.smtp_port},
                 smtp_user = ${v.smtp_user}, smtp_pass_enc = ${smtpPass}, imap_host = ${v.imap_host}, imap_port = ${v.imap_port}, imap_user = ${v.imap_user},
                 imap_pass_enc = ${imapPass}, daily_limit = ${v.daily_limit}, warmup = ${v.warmup}, last_error = NULL,
                 imap_uid_validity = CASE WHEN imap_host IS DISTINCT FROM ${v.imap_host} THEN NULL ELSE imap_uid_validity END,
                 updated_at = NOW()
           WHERE id = ${id} RETURNING *`
      : await sql`
          INSERT INTO mailboxes (from_name, from_email, reply_to, smtp_host, smtp_port, smtp_user, smtp_pass_enc, imap_host, imap_port, imap_user, imap_pass_enc, daily_limit, warmup)
          VALUES (${v.from_name}, ${v.from_email}, ${v.reply_to}, ${v.smtp_host}, ${v.smtp_port}, ${v.smtp_user}, ${smtpPass}, ${v.imap_host}, ${v.imap_port}, ${v.imap_user}, ${imapPass}, ${v.daily_limit}, ${v.warmup})
          RETURNING *`
    return publicMailbox(row as MailboxRow)
  } catch (e) {
    if ((e as { code?: string }).code === "23505") throw Object.assign(new Error("A mailbox with that From address already exists."), { status: 409 })
    throw e
  }
}

export async function setMailboxStatus(id: string, status: "active" | "paused", reason: string | null = null) {
  const [row] = await sql`UPDATE mailboxes SET status = ${status}, paused_reason = ${status === "paused" ? reason : null}, updated_at = NOW() WHERE id = ${id} RETURNING *`
  return row ? publicMailbox(row as MailboxRow) : null
}

export async function deleteMailbox(id: string): Promise<boolean> {
  const rows = await sql`DELETE FROM mailboxes WHERE id = ${id} RETURNING id`
  return rows.length > 0
}

function password(sealed: string | null): string {
  const p = sealed ? decryptSecret(sealed) : null
  if (!p) throw new Error("The saved password cannot be read (the encryption key changed). Enter it again on the mailbox.")
  return p
}

export function transportFor(m: MailboxRow): Transporter {
  return nodemailer.createTransport({
    host: m.smtp_host, port: m.smtp_port, secure: m.smtp_port === 465,
    auth: { user: m.smtp_user, pass: password(m.smtp_pass_enc) },
    connectionTimeout: 15_000, greetingTimeout: 15_000, socketTimeout: 30_000,
  })
}

export function imapClientFor(m: MailboxRow): ImapFlow | null {
  if (!m.imap_host) return null
  return new ImapFlow({
    host: m.imap_host, port: m.imap_port, secure: m.imap_port === 993,
    auth: { user: m.imap_user || m.smtp_user, pass: password(m.imap_pass_enc ?? m.smtp_pass_enc) },
    logger: false, socketTimeout: 30_000,
  })
}

/** Log in to SMTP (and IMAP when set) without sending anything. */
export async function testMailbox(id: string): Promise<{ smtp: string; imap: string | null }> {
  const m = await getMailboxRow(id)
  if (!m) throw Object.assign(new Error("Not found"), { status: 404 })
  const out: { smtp: string; imap: string | null } = { smtp: "", imap: null }
  try {
    await transportFor(m).verify()
    out.smtp = "ok"
  } catch (e) {
    out.smtp = e instanceof Error ? e.message : String(e)
  }
  const client = imapClientFor(m)
  if (client) {
    try {
      await client.connect()
      out.imap = "ok"
    } catch (e) {
      out.imap = e instanceof Error ? e.message : String(e)
    } finally {
      await client.logout().catch(() => {})
    }
  }
  await sql`UPDATE mailboxes SET last_error = ${out.smtp === "ok" ? null : `SMTP: ${out.smtp}`.slice(0, 300)}, imap_error = ${out.imap && out.imap !== "ok" ? out.imap.slice(0, 300) : null} WHERE id = ${id}`
  return out
}

/** Emails each mailbox has sent since midnight UTC (tests not counted). */
export async function sentTodayByMailbox(): Promise<Map<string, number>> {
  const rows = await sql`
    SELECT mailbox_id, COUNT(*)::int AS n FROM messages
     WHERE direction = 'out' AND status = 'sent' AND NOT test AND sent_at >= date_trunc('day', NOW() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'
     GROUP BY mailbox_id`
  return new Map(rows.map((r) => [String(r.mailbox_id), Number(r.n)]))
}

export type Pick = { kind: "mailbox"; mailbox: MailboxRow } | { kind: "none"; detail: string } | { kind: "full"; detail: string }

/**
 * The mailbox for the next email: the active one with the most room left today. `only` keeps it to one mailbox
 * (a sequence tied to a mailbox, or a follow-up in the same thread, which must come from the same address).
 */
export async function pickMailbox(only?: string | null, now = new Date()): Promise<Pick> {
  const rows = (only ? await sql`SELECT * FROM mailboxes WHERE id = ${only}` : await sql`SELECT * FROM mailboxes WHERE status = 'active'`) as MailboxRow[]
  const active = rows.filter((m) => m.status === "active")
  if (!active.length) return { kind: "none", detail: only && rows.length ? `the mailbox is paused${rows[0].paused_reason ? `: ${rows[0].paused_reason}` : ""}` : "no active mailbox" }
  const counts = await sentTodayByMailbox()
  let best: { m: MailboxRow; room: number } | null = null
  for (const m of active) {
    const room = dailyCap({ startedAt: new Date(m.started_at), dailyLimit: m.daily_limit, warmup: m.warmup }, now) - (counts.get(m.id) ?? 0)
    if (room > 0 && (!best || room > best.room)) best = { m, room }
  }
  return best ? { kind: "mailbox", mailbox: best.m } : { kind: "full", detail: "every mailbox has reached today's limit" }
}

async function window(mailboxId: string | null): Promise<Window> {
  const [r] = mailboxId
    ? await sql`
        SELECT COUNT(*) FILTER (WHERE direction = 'out' AND status = 'sent')::int AS sent,
               COUNT(*) FILTER (WHERE bounced_at IS NOT NULL)::int AS bounced,
               (SELECT COUNT(*) FROM events ev JOIN messages mm ON mm.id = ev.message_id WHERE ev.type = 'complaint' AND mm.mailbox_id = ${mailboxId} AND ev.created_at > NOW() - INTERVAL '7 days')::int AS complaints
          FROM messages WHERE mailbox_id = ${mailboxId} AND direction = 'out' AND NOT test AND sent_at > NOW() - INTERVAL '7 days'`
    : await sql`
        SELECT COUNT(*)::int AS sent, COUNT(*) FILTER (WHERE bounced_at IS NOT NULL)::int AS bounced,
               (SELECT COUNT(*) FROM events WHERE type = 'complaint' AND created_at > NOW() - INTERVAL '7 days')::int AS complaints
          FROM (SELECT bounced_at FROM messages WHERE direction = 'out' AND status = 'sent' AND NOT test ORDER BY sent_at DESC LIMIT 200) recent`
  return { sent: Number(r.sent), bounced: Number(r.bounced), complaints: Number(r.complaints) }
}

export interface HealthResult { pausedMailboxes: { id: string; email: string; reason: string }[]; pausedSequences: number; workspaceReason: string | null }

/**
 * Pauses a mailbox that is hurting its reputation, and every running sequence when the list itself is bad.
 * Run after each batch and after each bounce or complaint. Nothing resumes on its own: you look, then resume.
 */
export async function checkHealth(): Promise<HealthResult> {
  const out: HealthResult = { pausedMailboxes: [], pausedSequences: 0, workspaceReason: null }
  const boxes = (await sql`SELECT * FROM mailboxes WHERE status = 'active'`) as MailboxRow[]
  for (const m of boxes) {
    const v = mailboxVerdict(await window(m.id))
    if (v.pause) {
      await setMailboxStatus(m.id, "paused", `Paused automatically: ${v.reason}`)
      out.pausedMailboxes.push({ id: m.id, email: m.from_email, reason: v.reason })
    }
  }
  const w = workspaceVerdict(await window(null))
  if (w.pause) {
    const rows = await sql`UPDATE sequences SET status = 'paused', paused_reason = ${`Paused automatically: ${w.reason}`}, updated_at = NOW() WHERE status = 'active' RETURNING id`
    out.pausedSequences = rows.length
    if (rows.length) out.workspaceReason = w.reason
  }
  return out
}
