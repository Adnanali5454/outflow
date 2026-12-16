import { NextResponse } from "next/server"
import { allTags, listContacts, upsertContact } from "@/lib/contacts"
import { ContactBody } from "@/lib/contact-body"
import { parseBody } from "@/lib/http"
import { admin } from "@/lib/route"

export const dynamic = "force-dynamic"


export const GET = admin("contacts", async (request) => {
  const p = new URL(request.url).searchParams
  const status = p.get("status")
  const list = await listContacts({
    q: p.get("q") ?? undefined, tag: p.get("tag") ?? undefined, stage: p.get("stage") ?? undefined,
    status: status === "reachable" || status === "replied" || status === "unsubscribed" || status === "bounced" ? status : "all",
    limit: Number(p.get("limit") ?? 50) || 50, offset: Number(p.get("offset") ?? 0) || 0,
  })
  return NextResponse.json({ ...list, tags: p.get("with_tags") ? await allTags() : undefined })
})

export const POST = admin("contacts", async (request) => {
  const body = await parseBody(request, ContactBody)
  if ("error" in body) return body.error
  const r = await upsertContact(body.data, "manual")
  return NextResponse.json(r, { status: r.created ? 201 : 200 })
})
