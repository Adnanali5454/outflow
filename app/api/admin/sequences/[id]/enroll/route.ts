import { NextResponse } from "next/server"
import { z } from "zod"

import { upsertContact } from "@/lib/contacts"
import { enrollByTag, enrollContacts } from "@/lib/enroll"
import { Email, parseBody } from "@/lib/http"
import { adminById } from "@/lib/route"

export const dynamic = "force-dynamic"
export const maxDuration = 300

const Body = z.union([
  z.object({ contact_ids: z.array(z.string().uuid()).min(1).max(20_000) }),
  z.object({ tag: z.string().trim().min(1).max(40) }),
  /** Addresses typed in the editor; unknown ones become contacts first. */
  z.object({ emails: z.array(Email).min(1).max(1000) }),
])

export const POST = adminById("sequence-enroll", async (id, request) => {
  const body = await parseBody(request, Body)
  if ("error" in body) return body.error
  const b = body.data
  if ("tag" in b) return NextResponse.json(await enrollByTag(id, b.tag))
  if ("emails" in b) {
    const ids: string[] = []
    for (const email of new Set(b.emails.map((e) => e.toLowerCase()))) ids.push((await upsertContact({ email }, "manual")).id)
    return NextResponse.json(await enrollContacts(id, ids))
  }
  return NextResponse.json(await enrollContacts(id, b.contact_ids))
})
