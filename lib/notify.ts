/**
 * Alerts to you: a reply came in, someone clicked for the first time, a mailbox paused itself. They go by
 * email to the alert address (Settings, else ALERT_EMAIL) through the system SMTP server when SMTP_HOST is set,
 * otherwise through your first active mailbox. With no address set, alerts are only logged. Never throws.
 */
import { sql } from "@/lib/db"
import { escapeHtml } from "@/lib/render"
import { isMailConfigured, sendMail } from "@/lib/mailer"
import { transportFor, type MailboxRow } from "@/lib/mailboxes"
import { getSettings } from "@/lib/settings"
import { siteName, siteUrl } from "@/lib/site"

export async function alertAddress(): Promise<string | null> {
  const s = await getSettings()
  return s.alert_email || process.env.ALERT_EMAIL || null
}

export async function notifyOwner(subject: string, lines: string[], link?: string): Promise<boolean> {
  try {
    const to = await alertAddress()
    if (!to) {
      console.log(`[alert] ${subject}`)
      return false
    }
    const url = link ? `${siteUrl()}${link}` : null
    const html = `<div style="font:14px/1.6 -apple-system,Segoe UI,Arial,sans-serif;color:#111">${lines.map((l) => `<p style="margin:0 0 10px">${escapeHtml(l)}</p>`).join("")}${url ? `<p><a href="${escapeHtml(url)}">Open in ${escapeHtml(siteName())}</a></p>` : ""}</div>`
    const text = [...lines, url ?? ""].join("\n\n").trim()
    const full = `[${siteName()}] ${subject}`
    if (isMailConfigured()) {
      await sendMail({ to, subject: full, html, text })
      return true
    }
    const [m] = (await sql`SELECT * FROM mailboxes WHERE status = 'active' ORDER BY created_at LIMIT 1`) as MailboxRow[]
    if (!m) {
      console.log(`[alert] ${subject} (no mailbox to send it from)`)
      return false
    }
    await transportFor(m).sendMail({ from: m.from_name ? { name: m.from_name, address: m.from_email } : m.from_email, to, subject: full, html, text })
    return true
  } catch (err) {
    console.warn("[alert] could not send:", err instanceof Error ? err.message : err)
    return false
  }
}
