/** Sequences: saving, switching on and off (only a valid graph can run), and their numbers. */
import { z } from "zod"

import { sql } from "@/lib/db"
import { cleanTag } from "@/lib/contact-fields"
import { coerceGraph, validateGraph, type SequenceSettings } from "@/lib/sequence/graph"
import { isTimeZone } from "@/lib/sequence/schedule"
import { STARTERS } from "@/lib/sequence/starters"
import { getSettings, sendingBlockers } from "@/lib/settings"

const Hour = z.coerce.number().int().min(0).max(24)

export const SettingsInput = z.object({
  daily_cap: z.coerce.number().int().min(0).max(5000).optional(),
  send_from_hour: Hour.optional(),
  send_to_hour: Hour.optional(),
  skip_weekends: z.boolean().optional(),
  stop_on_reply: z.boolean().optional(),
  default_timezone: z.string().trim().max(64).refine((t) => t === "" || isTimeZone(t), "Unknown time zone").optional(),
}).refine((s) => s.send_from_hour === undefined || s.send_to_hour === undefined || s.send_from_hour < s.send_to_hour, "Sending hours: the start must be before the end")

export const SequenceInput = z.object({
  name: z.string().trim().min(1, "Give the sequence a name").max(120),
  description: z.string().trim().max(500).default(""),
  graph: z.unknown().optional(),
  settings: SettingsInput.optional(),
  mailbox_id: z.string().uuid().nullish(),
  auto_tag: z.string().trim().max(40).nullish(),
  auto_per_day: z.coerce.number().int().min(0).max(1000).default(0),
})
export type SequenceInput = z.infer<typeof SequenceInput>

export async function listSequences() {
  return sql`
    SELECT s.id, s.name, s.description, s.status, s.paused_reason, s.auto_tag, s.auto_per_day, s.mailbox_id, s.created_at, s.updated_at,
           jsonb_array_length(COALESCE(s.graph->'nodes', '[]'::jsonb))::int AS steps,
           COUNT(e.id) FILTER (WHERE e.state = 'active')::int AS active,
           COUNT(e.id)::int AS enrolled,
           (SELECT COUNT(*) FROM messages m WHERE m.sequence_id = s.id AND m.direction = 'out' AND m.status = 'sent' AND NOT m.test)::int AS sent,
           (SELECT COUNT(DISTINCT m.contact_id) FROM messages m WHERE m.sequence_id = s.id AND m.direction = 'out' AND m.replied_at IS NOT NULL)::int AS replied
      FROM sequences s LEFT JOIN enrollments e ON e.sequence_id = s.id
     GROUP BY s.id ORDER BY s.updated_at DESC`
}

export async function getSequence(id: string) {
  const [s] = await sql`SELECT * FROM sequences WHERE id = ${id}`
  if (!s) return null
  const graph = coerceGraph(s.graph)
  return { ...s, graph, errors: validateGraph(graph) }
}

function values(input: SequenceInput) {
  const autoTag = input.auto_tag ? cleanTag(input.auto_tag) : null
  if (input.auto_tag && !autoTag) throw Object.assign(new Error("The auto-enroll tag can use letters, digits, dashes and dots."), { status: 400 })
  return { graph: coerceGraph(input.graph ?? { nodes: [], edges: [] }), settings: (input.settings ?? {}) as SequenceSettings, autoTag }
}

export async function createSequence(input: SequenceInput) {
  const v = values(input)
  const [s] = await sql`
    INSERT INTO sequences (name, description, graph, settings, mailbox_id, auto_tag, auto_per_day)
    VALUES (${input.name}, ${input.description}, ${JSON.stringify(v.graph)}::jsonb, ${JSON.stringify(v.settings)}::jsonb, ${input.mailbox_id ?? null}, ${v.autoTag}, ${input.auto_per_day})
    RETURNING id`
  return getSequence(String(s.id))
}

export async function createFromStarter(key: string) {
  const st = STARTERS.find((s) => s.key === key)
  if (!st) throw Object.assign(new Error("Unknown starter"), { status: 400 })
  return createSequence({ name: st.name, description: st.description, graph: st.graph, settings: st.settings, auto_per_day: 0 })
}

/**
 * Saving a running sequence is allowed: people keep their place (their current step id). A step that was
 * removed leaves them with nowhere to go, so saving refuses a graph that drops a step someone is waiting on.
 */
export async function updateSequence(id: string, input: SequenceInput) {
  const cur = await getSequence(id)
  if (!cur) return null
  const v = values(input)
  if (cur.status === "active") {
    const errors = validateGraph(v.graph)
    if (errors.length) throw Object.assign(new Error(`This sequence is running, so it must stay valid: ${errors[0]}`), { status: 400 })
  }
  const kept = new Set(v.graph.nodes.map((n) => n.id))
  const stranded = await sql`SELECT current_node, COUNT(*)::int AS n FROM enrollments WHERE sequence_id = ${id} AND state = 'active' AND current_node IS NOT NULL GROUP BY current_node`
  const lost = stranded.filter((r) => !kept.has(String(r.current_node)))
  if (lost.length) {
    const n = lost.reduce((a, r) => a + Number(r.n), 0)
    throw Object.assign(new Error(`${n} ${n === 1 ? "person is" : "people are"} waiting on a step you removed. Put it back, or stop them first.`), { status: 409 })
  }
  await sql`
    UPDATE sequences SET name = ${input.name}, description = ${input.description}, graph = ${JSON.stringify(v.graph)}::jsonb, settings = ${JSON.stringify(v.settings)}::jsonb,
           mailbox_id = ${input.mailbox_id ?? null}, auto_tag = ${v.autoTag}, auto_per_day = ${input.auto_per_day}, updated_at = NOW()
     WHERE id = ${id}`
  return getSequence(id)
}

/** Switch a sequence on, pause it, or set it back to draft. Switching on checks the graph and the footer settings. */
export async function setSequenceStatus(id: string, status: "active" | "paused" | "draft") {
  const cur = await getSequence(id)
  if (!cur) return null
  if (status === "active") {
    const problems = [...cur.errors, ...sendingBlockers(await getSettings())]
    const [box] = await sql`SELECT COUNT(*)::int AS n FROM mailboxes WHERE status = 'active'`
    if (!Number(box.n)) problems.push("Add a sending mailbox first (Mailboxes).")
    if (problems.length) throw Object.assign(new Error(problems[0]), { status: 400, problems })
  }
  if (status === "draft") {
    const [{ n }] = await sql`SELECT COUNT(*)::int AS n FROM enrollments WHERE sequence_id = ${id} AND state = 'active'`
    if (Number(n)) throw Object.assign(new Error("People are still in this sequence. Pause it instead, or stop them first."), { status: 409 })
  }
  await sql`UPDATE sequences SET status = ${status}, paused_reason = NULL, updated_at = NOW() WHERE id = ${id}`
  // People whose step came due while it was paused pick up straight away, still inside their sending hours.
  return getSequence(id)
}

export async function deleteSequence(id: string): Promise<boolean> {
  const rows = await sql`DELETE FROM sequences WHERE id = ${id} RETURNING id`
  return rows.length > 0
}

export async function duplicateSequence(id: string) {
  const cur = await getSequence(id)
  if (!cur) return null
  return createSequence({ name: `${cur.name} (copy)`.slice(0, 120), description: String(cur.description ?? ""), graph: cur.graph, settings: cur.settings as SequenceInput["settings"], mailbox_id: cur.mailbox_id ? String(cur.mailbox_id) : null, auto_tag: null, auto_per_day: 0 })
}

export async function listEnrollments(sequenceId: string, opts: { state?: string; limit?: number; offset?: number } = {}) {
  const state = opts.state && opts.state !== "all" ? opts.state : null
  return sql`
    SELECT e.id, e.contact_id, e.email, c.first_name, c.last_name, c.company, e.state, e.current_node, e.next_run_at, e.reason, e.source, e.started_at, e.finished_at
      FROM enrollments e JOIN contacts c ON c.id = e.contact_id
     WHERE e.sequence_id = ${sequenceId} AND (${state}::text IS NULL OR e.state = ${state})
     ORDER BY e.started_at DESC LIMIT ${Math.min(opts.limit ?? 100, 500)} OFFSET ${opts.offset ?? 0}`
}

/** Per step: how many people are waiting there now, and for each email step, sent, opened, clicked, replied, bounced. */
export async function stepStats(sequenceId: string) {
  const waiting = await sql`SELECT current_node, COUNT(*)::int AS n FROM enrollments WHERE sequence_id = ${sequenceId} AND state = 'active' GROUP BY current_node`
  const sent = await sql`
    SELECT node_id, COUNT(*)::int AS sent, COUNT(first_open_at)::int AS opened, COUNT(first_click_at)::int AS clicked,
           COUNT(replied_at)::int AS replied, COUNT(bounced_at)::int AS bounced, COUNT(*) FILTER (WHERE status = 'failed')::int AS failed
      FROM messages WHERE sequence_id = ${sequenceId} AND direction = 'out' AND NOT test AND status IN ('sent', 'failed') GROUP BY node_id`
  const states = await sql`SELECT state, COUNT(*)::int AS n FROM enrollments WHERE sequence_id = ${sequenceId} GROUP BY state`
  return {
    waiting: Object.fromEntries(waiting.map((r) => [String(r.current_node ?? ""), Number(r.n)])),
    steps: Object.fromEntries(sent.map((r) => [String(r.node_id), { sent: r.sent, opened: r.opened, clicked: r.clicked, replied: r.replied, bounced: r.bounced, failed: r.failed }])),
    states: Object.fromEntries(states.map((r) => [String(r.state), Number(r.n)])),
  }
}
