/** Editing the score and stage rules (the defaults are seeded in lib/schema.ts). */
import { z } from "zod"

import { sql } from "@/lib/db"
import { STAGES } from "@/lib/sequence/graph"

export const RuleInput = z.object({
  name: z.string().trim().min(1).max(120),
  event: z.enum(["opened", "clicked", "replied", "bounced", "unsubscribed"]),
  url_contains: z.string().trim().max(200).nullish().transform((v) => v || null),
  points: z.coerce.number().int().min(-100).max(100),
  stage_to: z.enum(STAGES).nullish().transform((v) => v ?? null),
  once: z.boolean().default(false),
  max_times: z.coerce.number().int().min(1).max(1000).nullish().transform((v) => v ?? null),
  active: z.boolean().default(true),
})
export type RuleInput = z.infer<typeof RuleInput>

export const listRules = () => sql`SELECT r.*, (SELECT COUNT(*) FROM score_log l WHERE l.rule_id = r.id)::int AS fired FROM score_rules r ORDER BY r.event, r.id`

export async function createRule(r: RuleInput) {
  const [row] = await sql`INSERT INTO score_rules (name, event, url_contains, points, stage_to, once, max_times, active) VALUES (${r.name}, ${r.event}, ${r.url_contains}, ${r.points}, ${r.stage_to}, ${r.once}, ${r.max_times}, ${r.active}) RETURNING *`
  return row
}

export async function updateRule(id: number, r: RuleInput) {
  const [row] = await sql`UPDATE score_rules SET name = ${r.name}, event = ${r.event}, url_contains = ${r.url_contains}, points = ${r.points}, stage_to = ${r.stage_to}, once = ${r.once}, max_times = ${r.max_times}, active = ${r.active} WHERE id = ${id} RETURNING *`
  return row ?? null
}

export async function deleteRule(id: number): Promise<boolean> {
  return (await sql`DELETE FROM score_rules WHERE id = ${id} RETURNING id`).length > 0
}
