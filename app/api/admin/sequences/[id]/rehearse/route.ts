import { NextResponse } from "next/server"
import { z } from "zod"

import { sql } from "@/lib/db"
import { mergeData, type ContactRow } from "@/lib/contact-fields"
import { parseBody } from "@/lib/http"
import { adminById, notFound } from "@/lib/route"
import { dryRun } from "@/lib/sequence/dryrun"
import { coerceGraph, type SequenceSettings } from "@/lib/sequence/graph"
import { getSettings, workspaceTimeZone } from "@/lib/settings"

export const dynamic = "force-dynamic"

const Body = z.object({
  /** The graph being edited. Left out: the saved one. */
  graph: z.unknown().optional(),
  settings: z.record(z.string(), z.unknown()).optional(),
  behaviour: z.enum(["ignores", "opens", "clicks", "replies"]).default("ignores"),
  contact_id: z.string().uuid().nullish(),
  start: z.string().datetime().optional(),
})

/** Rehearse the graph being edited (not necessarily saved): what one person would get, and when. Sends nothing. */
export const POST = adminById("sequence-rehearse", async (id, request) => {
  const body = await parseBody(request, Body)
  if ("error" in body) return body.error
  const b = body.data
  let person: Record<string, unknown> | undefined
  if (b.contact_id) {
    const [c] = await sql`SELECT * FROM contacts WHERE id = ${b.contact_id}`
    if (c) person = mergeData(c as ContactRow)
  }
  const templates = await sql`SELECT id, name FROM templates`
  const names = new Map(templates.map((t) => [String(t.id), String(t.name)]))
  const [saved] = b.graph === undefined || b.settings === undefined ? await sql`SELECT graph, settings FROM sequences WHERE id = ${id}` : [null]
  if ((b.graph === undefined || b.settings === undefined) && !saved) return notFound()
  const graph = coerceGraph(b.graph ?? saved?.graph)
  const settings = (b.settings ?? saved?.settings ?? {}) as SequenceSettings
  const result = await dryRun(graph, { ...settings, default_timezone: settings.default_timezone || workspaceTimeZone(await getSettings()) }, {
    behaviour: b.behaviour, person, start: b.start ? new Date(b.start) : undefined, templateName: (id) => names.get(id),
  })
  return NextResponse.json(result)
})
