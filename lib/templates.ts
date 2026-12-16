/** Saved email templates: a subject and a light-Markdown body, reused across sequence steps. */
import { z } from "zod"

import { sql } from "@/lib/db"
import { coerceGraph, templateIds } from "@/lib/sequence/graph"

export const TemplateInput = z.object({
  name: z.string().trim().min(1, "Give the template a name").max(120),
  subject: z.string().trim().max(300).default(""),
  body: z.string().max(20_000).default(""),
})
export type TemplateInput = z.infer<typeof TemplateInput>

export async function listTemplates() {
  const rows = await sql`
    SELECT t.id, t.name, t.subject, t.body, t.created_at, t.updated_at,
           (SELECT COUNT(*) FROM messages m WHERE m.template_id = t.id AND m.direction = 'out' AND m.status = 'sent' AND NOT m.test)::int AS sent,
           (SELECT COUNT(*) FROM messages m WHERE m.template_id = t.id AND m.direction = 'out' AND m.replied_at IS NOT NULL AND NOT m.test)::int AS replied
      FROM templates t ORDER BY t.updated_at DESC`
  const used = await templateUsage()
  return rows.map((r) => ({ ...r, used_by: used.get(String(r.id)) ?? [] }))
}

/** Which sequences use each template. */
export async function templateUsage(): Promise<Map<string, { id: string; name: string }[]>> {
  const seqs = await sql`SELECT id, name, graph FROM sequences`
  const out = new Map<string, { id: string; name: string }[]>()
  for (const s of seqs) for (const t of templateIds(coerceGraph(s.graph))) out.set(t, [...(out.get(t) ?? []), { id: String(s.id), name: String(s.name) }])
  return out
}

export async function getTemplate(id: string) {
  const [t] = await sql`SELECT * FROM templates WHERE id = ${id}`
  return t ?? null
}

export async function createTemplate(input: TemplateInput) {
  const [t] = await sql`INSERT INTO templates (name, subject, body) VALUES (${input.name}, ${input.subject}, ${input.body}) RETURNING *`
  return t
}

export async function updateTemplate(id: string, input: TemplateInput) {
  const [t] = await sql`UPDATE templates SET name = ${input.name}, subject = ${input.subject}, body = ${input.body}, updated_at = NOW() WHERE id = ${id} RETURNING *`
  return t ?? null
}

/** A template a sequence still uses cannot be deleted: the step would have nothing to send. */
export async function deleteTemplate(id: string): Promise<boolean> {
  const used = (await templateUsage()).get(id)
  if (used?.length) throw Object.assign(new Error(`Used by ${used.map((s) => `"${s.name}"`).join(", ")}. Change those steps first.`), { status: 409 })
  const rows = await sql`DELETE FROM templates WHERE id = ${id} RETURNING id`
  return rows.length > 0
}
