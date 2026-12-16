/**
 * Walks due enrollments forward. Called every two minutes by /api/cron/run (and by "Run now" in the admin).
 * Each enrollment is claimed first (its next run is pushed five minutes ahead under a row lock), so two runs
 * never send the same step twice, and a run that dies leaves the enrollment to be picked up after the lease.
 */
import { sql } from "@/lib/db"
import { mergeData, type ContactRow } from "@/lib/contact-fields"
import { advance, type EnrollmentState } from "@/lib/sequence/engine"
import { makeEffects } from "@/lib/sequence/effects"
import { coerceGraph, type SequenceSettings } from "@/lib/sequence/graph"
import { getSettings, workspaceTimeZone } from "@/lib/settings"
import { sendWebhook } from "@/lib/webhooks"

export const LEASE_MINUTES = 5
export const MAX_ERRORS = 5
export const BATCH = 40
export const BUDGET_MS = 90_000

export interface RunSummary { claimed: number; sent: number; waiting: number; done: number; stopped: number; failed: number; errors: number }

/** `onlySequenceId` keeps the pass to one sequence (the tests use it; the cron runs them all). */
export async function runDueEnrollments(opts: { limit?: number; budgetMs?: number; onlySequenceId?: string | null } = {}): Promise<RunSummary> {
  const started = Date.now()
  const budget = opts.budgetMs ?? BUDGET_MS
  const only = opts.onlySequenceId ?? null
  const out: RunSummary = { claimed: 0, sent: 0, waiting: 0, done: 0, stopped: 0, failed: 0, errors: 0 }
  const fallbackTz = workspaceTimeZone(await getSettings())
  const rows = await sql`
    UPDATE enrollments e SET next_run_at = NOW() + make_interval(mins => ${LEASE_MINUTES})
     WHERE e.id IN (
       SELECT e2.id FROM enrollments e2 JOIN sequences s ON s.id = e2.sequence_id
        WHERE e2.state = 'active' AND s.status = 'active' AND (e2.next_run_at IS NULL OR e2.next_run_at <= NOW())
          AND (${only}::uuid IS NULL OR e2.sequence_id = ${only}::uuid)
        ORDER BY e2.next_run_at NULLS FIRST LIMIT ${opts.limit ?? BATCH} FOR UPDATE OF e2 SKIP LOCKED)
    RETURNING e.id, e.sequence_id, e.contact_id, e.email, e.data, e.current_node`
  const sequences = new Map<string, { graph: ReturnType<typeof coerceGraph>; settings: SequenceSettings; name: string; mailboxId: string | null }>()
  for (const r of rows) {
    if (Date.now() - started > budget) {
      await sql`UPDATE enrollments SET next_run_at = NOW() WHERE id = ${r.id}` // not reached this time: due again straight away
      continue
    }
    out.claimed++
    const sid = String(r.sequence_id)
    if (!sequences.has(sid)) {
      const [s] = await sql`SELECT name, graph, settings, mailbox_id FROM sequences WHERE id = ${sid}`
      const settings = (s.settings ?? {}) as SequenceSettings
      sequences.set(sid, { name: String(s.name), graph: coerceGraph(s.graph), settings: { ...settings, default_timezone: settings.default_timezone || fallbackTz }, mailboxId: s.mailbox_id ? String(s.mailbox_id) : null })
    }
    const seq = sequences.get(sid)!
    // The person's current details are read fresh, so an edit to the contact shows in the next email.
    const [c] = await sql`SELECT * FROM contacts WHERE id = ${r.contact_id}`
    if (!c) {
      await sql`UPDATE enrollments SET state = 'stopped', reason = 'contact deleted', finished_at = NOW(), next_run_at = NULL WHERE id = ${r.id}`
      out.stopped++
      continue
    }
    const own = Object.fromEntries(Object.entries((r.data ?? {}) as Record<string, unknown>).filter(([k]) => k.startsWith("_")))
    const en: EnrollmentState = { id: String(r.id), sequenceId: sid, contactId: String(r.contact_id), email: String(r.email), data: { ...mergeData(c as ContactRow), ...own }, currentNode: r.current_node ?? null }
    try {
      const before = String(en.data._last_message_id ?? "")
      const o = await advance(en, seq, makeEffects({ id: sid, name: seq.name, mailboxId: seq.mailboxId }))
      if (String(o.data._last_message_id ?? "") !== before) out.sent++
      const finished = o.state !== "active"
      const keep = Object.fromEntries(Object.entries(o.data).filter(([k]) => k.startsWith("_")))
      await sql`
        UPDATE enrollments SET state = ${o.state}, current_node = ${o.currentNode}, next_run_at = ${o.nextRunAt?.toISOString() ?? null}, data = ${JSON.stringify(keep)}::jsonb,
               reason = ${o.reason ?? null}, finished_at = ${finished ? new Date().toISOString() : null}
         WHERE id = ${en.id} AND state = 'active'`
      if (o.state === "active") out.waiting++
      else out[o.state]++
      if (finished) await sendWebhook("enrollment.finished", { enrollment_id: en.id, sequence_id: sid, sequence_name: seq.name, contact_id: en.contactId, email: en.email, state: o.state, reason: o.reason ?? null })
    } catch (err) {
      out.errors++
      const errors = Number(en.data._errors ?? 0) + 1
      const failed = errors >= MAX_ERRORS
      console.error("[runner]", en.id, err instanceof Error ? err.message : err)
      await sql`
        UPDATE enrollments SET data = data || ${JSON.stringify({ _errors: errors })}::jsonb, state = ${failed ? "failed" : "active"},
               reason = ${failed ? `error: ${(err instanceof Error ? err.message : String(err)).slice(0, 200)}` : null},
               next_run_at = ${failed ? null : new Date(Date.now() + 10 * 60_000).toISOString()}, finished_at = ${failed ? new Date().toISOString() : null}
         WHERE id = ${en.id} AND state = 'active'`
    }
  }
  return out
}
