/**
 * The do-not-contact list. Every send asks isSuppressed() first; nothing sends around it. An address lands
 * here when the person unsubscribes, asks to stop, bounces or complains, and when you add it by hand. A whole
 * domain can be listed too (a company that asked not to be contacted, or your own customers).
 */
import { sql } from "@/lib/db"
import { emailDomain, normalizeDomain, normalizeEmail } from "@/lib/addr"

export type SuppressKind = "email" | "domain"

export function normalizeSuppression(kind: SuppressKind, value: string): string | null {
  return kind === "email" ? normalizeEmail(value) : normalizeDomain(value)
}

export async function suppress(kind: SuppressKind, value: string, reason: string, source?: string): Promise<boolean> {
  const v = normalizeSuppression(kind, value)
  if (!v) return false
  await sql`INSERT INTO suppressions (kind, value, reason, source) VALUES (${kind}, ${v}, ${reason.slice(0, 60)}, ${source ?? null}) ON CONFLICT (kind, value) DO NOTHING`
  // Anyone already in a sequence stops now, not at their next step.
  if (kind === "email") {
    await sql`UPDATE enrollments SET state = 'stopped', reason = ${`do not contact: ${reason}`}, finished_at = NOW(), next_run_at = NULL WHERE state = 'active' AND LOWER(email) = ${v}`
  } else {
    await sql`UPDATE enrollments SET state = 'stopped', reason = ${`domain on do-not-contact list: ${reason}`}, finished_at = NOW(), next_run_at = NULL
               WHERE state = 'active' AND split_part(LOWER(email), '@', 2) = ${v}`
  }
  return true
}

export async function unsuppress(kind: SuppressKind, value: string): Promise<boolean> {
  const v = normalizeSuppression(kind, value)
  if (!v) return false
  const rows = await sql`DELETE FROM suppressions WHERE kind = ${kind} AND value = ${v} RETURNING id`
  return rows.length > 0
}

export async function isSuppressed(email: string): Promise<{ suppressed: boolean; reason?: string }> {
  const e = normalizeEmail(email)
  if (!e) return { suppressed: true, reason: "not a valid email address" }
  const domain = emailDomain(e)
  const [row] = await sql`
    SELECT kind, reason FROM suppressions WHERE (kind = 'email' AND value = ${e}) OR (kind = 'domain' AND value = ${domain})
    ORDER BY kind DESC LIMIT 1`
  if (row) return { suppressed: true, reason: row.kind === "domain" ? `domain ${domain}: ${row.reason}` : String(row.reason) }
  const [c] = await sql`SELECT unsubscribed_at, bounced_at FROM contacts WHERE LOWER(email) = ${e} LIMIT 1`
  if (c?.unsubscribed_at) return { suppressed: true, reason: "unsubscribed" }
  if (c?.bounced_at) return { suppressed: true, reason: "bounced" }
  return { suppressed: false }
}

/** isSuppressed for many addresses in a few queries: the normalised addresses that must not be contacted. */
export async function suppressedAmong(emails: string[]): Promise<Set<string>> {
  const wanted = [...new Set(emails.map(normalizeEmail).filter((v): v is string => !!v))]
  const out = new Set<string>()
  for (let at = 0; at < wanted.length; at += 1000) {
    const chunk = wanted.slice(at, at + 1000)
    const rows = await sql`
      SELECT e FROM unnest(${chunk}::text[]) AS e
       WHERE EXISTS (SELECT 1 FROM suppressions s WHERE (s.kind = 'email' AND s.value = e) OR (s.kind = 'domain' AND s.value = split_part(e, '@', 2)))
          OR EXISTS (SELECT 1 FROM contacts c WHERE LOWER(c.email) = e AND (c.unsubscribed_at IS NOT NULL OR c.bounced_at IS NOT NULL))`
    for (const r of rows) out.add(String(r.e))
  }
  return out
}

export async function listSuppressions(opts: { q?: string; limit?: number; offset?: number } = {}) {
  const q = opts.q?.trim().toLowerCase() || null
  const rows = await sql`
    SELECT id, kind, value, reason, source, created_at FROM suppressions
     WHERE (${q}::text IS NULL OR value LIKE '%' || ${q} || '%')
     ORDER BY created_at DESC LIMIT ${Math.min(opts.limit ?? 100, 500)} OFFSET ${opts.offset ?? 0}`
  const [{ n }] = await sql`SELECT COUNT(*)::int AS n FROM suppressions WHERE (${q}::text IS NULL OR value LIKE '%' || ${q} || '%')`
  return { rows, total: Number(n) }
}
