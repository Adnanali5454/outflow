import { NextResponse } from "next/server"
import { z } from "zod"

import { upsertContact } from "@/lib/contacts"
import { enrollContacts } from "@/lib/enroll"
import { Email, isUuid, parseBody } from "@/lib/http"
import { notFound } from "@/lib/route"
import { v1 } from "@/lib/v1"

export const dynamic = "force-dynamic"
export const maxDuration = 120

const Body = z.object({ emails: z.array(Email).min(1).max(1000) })

/** Enrol people by email. Unknown addresses become contacts first. */
export const POST = v1<{ params: Promise<{ id: string }> }>("enroll", async (request, { params }) => {
  const { id } = await params
  if (!isUuid(id)) return notFound()
  const body = await parseBody(request, Body)
  if ("error" in body) return body.error
  const ids: string[] = []
  for (const email of new Set(body.data.emails.map((e) => e.toLowerCase()))) ids.push((await upsertContact({ email }, "api")).id)
  return NextResponse.json(await enrollContacts(id, ids, "api"))
})
