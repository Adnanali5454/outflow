import { NextResponse } from "next/server"
import { z } from "zod"

import { ContactBody } from "@/lib/contact-body"
import { upsertContact } from "@/lib/contacts"
import { enrollContacts } from "@/lib/enroll"
import { Email, parseBody } from "@/lib/http"
import { v1 } from "@/lib/v1"

export const dynamic = "force-dynamic"

const Body = ContactBody.extend({ email: Email, sequence_id: z.string().uuid().optional() })

/** Add or fill in a contact. With sequence_id it is also enrolled (skipped if suppressed or already in it). */
export const POST = v1("contacts", async (request) => {
  const body = await parseBody(request, Body)
  if ("error" in body) return body.error
  const { sequence_id, stage: _stage, ...contact } = body.data
  const r = await upsertContact(contact, "api")
  const enrolment = sequence_id ? await enrollContacts(sequence_id, [r.id], "api") : undefined
  return NextResponse.json({ ...r, enrolment }, { status: r.created ? 201 : 200 })
})
