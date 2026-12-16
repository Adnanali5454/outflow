/** The overview: what went out, what came back, and whether the mailboxes are healthy. */
import { sql } from "@/lib/db"
import { listMailboxes } from "@/lib/mailboxes"
import { getSettings, sendingBlockers } from "@/lib/settings"

export async function overview(days = 30) {
  const d = Math.min(Math.max(Math.floor(days), 1), 365)
  const [t] = await sql`
    SELECT COUNT(*)::int AS sent, COUNT(first_open_at)::int AS opened, COUNT(first_click_at)::int AS clicked,
           COUNT(replied_at)::int AS replied, COUNT(bounced_at)::int AS bounced
      FROM messages WHERE direction = 'out' AND status = 'sent' AND NOT test AND sent_at > NOW() - make_interval(days => ${d})`
  const daily = await sql`
    SELECT to_char(date_trunc('day', sent_at), 'YYYY-MM-DD') AS day, COUNT(*)::int AS sent, COUNT(replied_at)::int AS replied
      FROM messages WHERE direction = 'out' AND status = 'sent' AND NOT test AND sent_at > NOW() - make_interval(days => ${d})
     GROUP BY 1 ORDER BY 1`
  const [people] = await sql`
    SELECT (SELECT COUNT(*) FROM contacts)::int AS contacts,
           (SELECT COUNT(*) FROM enrollments WHERE state = 'active')::int AS in_sequences,
           (SELECT COUNT(*) FROM messages WHERE direction = 'in' AND status = 'received' AND handled_at IS NULL)::int AS unhandled_replies,
           (SELECT COUNT(*) FROM suppressions)::int AS suppressed`
  const intents = await sql`
    SELECT COALESCE(intent, 'other') AS intent, COUNT(*)::int AS n FROM messages
     WHERE direction = 'in' AND status = 'received' AND created_at > NOW() - make_interval(days => ${d}) GROUP BY 1 ORDER BY 2 DESC`
  const settings = await getSettings()
  return {
    days: d,
    totals: t,
    daily,
    people,
    intents,
    mailboxes: await listMailboxes(),
    setup: { blockers: sendingBlockers(settings), has_mailbox: (await sql`SELECT 1 FROM mailboxes LIMIT 1`).length > 0, has_sequence: (await sql`SELECT 1 FROM sequences LIMIT 1`).length > 0 },
  }
}

export async function listInbox(opts: { filter?: "open" | "handled" | "all"; intent?: string; limit?: number; offset?: number } = {}) {
  const filter = opts.filter ?? "open"
  const intent = opts.intent || null
  return sql`
    SELECT m.id, m.from_email, m.subject, m.body_text, m.intent, m.status, m.handled_at, m.sent_at AS received_at, m.contact_id, m.sequence_id,
           c.first_name, c.last_name, c.company, s.name AS sequence_name, mb.from_email AS mailbox
      FROM messages m LEFT JOIN contacts c ON c.id = m.contact_id LEFT JOIN sequences s ON s.id = m.sequence_id LEFT JOIN mailboxes mb ON mb.id = m.mailbox_id
     WHERE m.direction = 'in'
       AND (${filter} = 'all' OR (${filter} = 'open' AND m.handled_at IS NULL AND m.status = 'received') OR (${filter} = 'handled' AND (m.handled_at IS NOT NULL OR m.status = 'auto_reply')))
       AND (${intent}::text IS NULL OR m.intent = ${intent})
     ORDER BY m.sent_at DESC NULLS LAST LIMIT ${Math.min(opts.limit ?? 50, 200)} OFFSET ${opts.offset ?? 0}`
}

export async function setHandled(id: string, handled: boolean): Promise<boolean> {
  const rows = await sql`UPDATE messages SET handled_at = ${handled ? new Date().toISOString() : null} WHERE id = ${id} AND direction = 'in' RETURNING id`
  return rows.length > 0
}
