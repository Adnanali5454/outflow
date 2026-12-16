import { NextResponse } from "next/server"
import { ContactBody } from "@/lib/contact-body"
import { deleteContacts, getContact, updateContact } from "@/lib/contacts"
import { STAGES } from "@/lib/sequence/graph"
import { parseBody } from "@/lib/http"
import { adminById, notFound } from "@/lib/route"

export const dynamic = "force-dynamic"

export const GET = adminById("contact", async (id) => {
  const c = await getContact(id)
  return c ? NextResponse.json(c) : notFound()
})

export const PATCH = adminById("contact", async (id, request) => {
  const body = await parseBody(request, ContactBody.partial())
  if ("error" in body) return body.error
  if (body.data.stage && !(STAGES as readonly string[]).includes(body.data.stage)) return NextResponse.json({ error: "Unknown stage" }, { status: 400 })
  const c = await updateContact(id, body.data)
  return c ? NextResponse.json(c) : notFound()
})

export const DELETE = adminById("contact", async (id) => ((await deleteContacts([id])) ? NextResponse.json({ ok: true }) : notFound()))
