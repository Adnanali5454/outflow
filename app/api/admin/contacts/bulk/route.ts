import { NextResponse } from "next/server"
import { z } from "zod"

import { contactIdsMatching, deleteContacts, tagContacts } from "@/lib/contacts"
import { enrollContacts } from "@/lib/enroll"
import { parseBody } from "@/lib/http"
import { admin } from "@/lib/route"

export const dynamic = "force-dynamic"
export const maxDuration = 300

const Body = z.object({
  action: z.enum(["tag", "untag", "delete", "enroll"]),
  ids: z.array(z.string().uuid()).max(20_000).optional(),
  /** Instead of ids: every contact matching this filter. */
  filter: z.object({ q: z.string().optional(), tag: z.string().optional(), stage: z.string().optional(), status: z.enum(["all", "reachable", "replied", "unsubscribed", "bounced"]).optional() }).optional(),
  tag: z.string().trim().max(40).optional(),
  sequence_id: z.string().uuid().optional(),
})

export const POST = admin("contacts-bulk", async (request) => {
  const body = await parseBody(request, Body)
  if ("error" in body) return body.error
  const b = body.data
  const ids = b.ids ?? (b.filter ? await contactIdsMatching(b.filter) : [])
  if (!ids.length) return NextResponse.json({ error: "Select at least one contact." }, { status: 400 })
  if (b.action === "delete") return NextResponse.json({ deleted: await deleteContacts(ids) })
  if (b.action === "enroll") {
    if (!b.sequence_id) return NextResponse.json({ error: "Choose a sequence." }, { status: 400 })
    return NextResponse.json(await enrollContacts(b.sequence_id, ids, "manual"))
  }
  if (!b.tag) return NextResponse.json({ error: "Enter a tag." }, { status: 400 })
  return NextResponse.json({ changed: await tagContacts(ids, b.tag, b.action === "untag") })
})
