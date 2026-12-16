/**
 * Getting people into sequences: by hand (pick contacts, or everyone with a tag), through the API, and on
 * autopilot (an active sequence with "auto-enroll" takes a few people with a tag each day, so the volume grows
 * at the pace you chose instead of all at once).
 */
import { sql } from "@/lib/db"
import { cleanTag } from "@/lib/contact-fields"
import { coerceGraph, validateGraph } from "@/lib/sequence/graph"
import { suppressedAmong } from "@/lib/suppression"

export interface EnrollResult { enrolled: number; skippedSuppressed: number; skippedAlready: number; skippedMissing: number }

/**
 * Put contacts into a sequence. A person is in a sequence once at a time (again only after they were stopped
 * or failed); anyone on the do-not-contact list is left out.
 */
export async function enrollContacts(sequenceId: string, contactIds: string[], source = "manual"): Promise<EnrollResult> {
  const r: EnrollResult = { enrolled: 0, skippedSuppressed: 0, skippedAlready: 0, skippedMissing: 0 }
  const [seq] = await sql`SELECT id FROM sequences WHERE id = ${sequenceId}`
  if (!seq) throw Object.assign(new Error("Sequence not found"), { status: 404 })
  const ids = [...new Set(contactIds)]
  for (let at = 0; at < ids.length; at += 500) {
    const chunk = ids.slice(at, at + 500)
    const contacts = await sql`SELECT id, email FROM contacts WHERE id = ANY(${chunk}::uuid[])`
    r.skippedMissing += chunk.length - contacts.length
    const blocked = await suppressedAmong(contacts.map((c) => String(c.email)))
    for (const c of contacts) {
      if (blocked.has(String(c.email).toLowerCase())) { r.skippedSuppressed++; continue }
      const inserted = await sql`
        INSERT INTO enrollments (sequence_id, contact_id, email, source, next_run_at) VALUES (${sequenceId}, ${c.id}, ${String(c.email).toLowerCase()}, ${source}, NOW())
        ON CONFLICT DO NOTHING RETURNING id`
      if (inserted.length) r.enrolled++
      else r.skippedAlready++
    }
  }
  return r
}

/** Everyone with a tag, oldest first, up to `max`. */
export async function enrollByTag(sequenceId: string, tag: string, max = 5000, source = "tag"): Promise<EnrollResult> {
  const t = cleanTag(tag)
  if (!t) throw Object.assign(new Error("Enter a tag."), { status: 400 })
  const rows = await sql`SELECT id FROM contacts WHERE ${t} = ANY(tags) ORDER BY created_at, id LIMIT ${max}`
  return enrollContacts(sequenceId, rows.map((x) => String(x.id)), source)
}

/** Stop one enrollment by hand. */
export async function stopEnrollment(id: string, reason = "stopped by you"): Promise<boolean> {
  const rows = await sql`UPDATE enrollments SET state = 'stopped', reason = ${reason}, finished_at = NOW(), next_run_at = NULL WHERE id = ${id} AND state = 'active' RETURNING id`
  return rows.length > 0
}

/**
 * Active sequences with auto-enroll take today's quota of people carrying their tag who have never been in
 * that sequence. "Today" is the UTC day. People on the do-not-contact list do not count against the quota.
 */
export async function autoEnroll(): Promise<{ sequenceId: string; enrolled: number }[]> {
  const out: { sequenceId: string; enrolled: number }[] = []
  const seqs = await sql`SELECT id, graph, auto_tag, auto_per_day FROM sequences WHERE status = 'active' AND auto_tag IS NOT NULL AND auto_per_day > 0`
  for (const s of seqs) {
    if (validateGraph(coerceGraph(s.graph)).length) continue
    const [{ n }] = await sql`SELECT COUNT(*)::int AS n FROM enrollments WHERE sequence_id = ${s.id} AND source = 'auto' AND started_at >= date_trunc('day', NOW() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'`
    const room = Math.max(0, Number(s.auto_per_day) - Number(n))
    if (!room) continue
    const candidates = await sql`
      SELECT c.id, c.email FROM contacts c
       WHERE ${s.auto_tag} = ANY(c.tags) AND c.unsubscribed_at IS NULL AND c.bounced_at IS NULL
         AND NOT EXISTS (SELECT 1 FROM enrollments e WHERE e.sequence_id = ${s.id} AND e.contact_id = c.id)
       ORDER BY c.created_at, c.id LIMIT ${room * 3}`
    const blocked = await suppressedAmong(candidates.map((c) => String(c.email)))
    const pick = candidates.filter((c) => !blocked.has(String(c.email).toLowerCase())).slice(0, room)
    const r = await enrollContacts(String(s.id), pick.map((c) => String(c.id)), "auto")
    if (r.enrolled) out.push({ sequenceId: String(s.id), enrolled: r.enrolled })
  }
  return out
}
