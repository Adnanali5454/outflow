import { NextResponse } from "next/server"
import { parseBody } from "@/lib/http"
import { listMailboxes, MailboxInput, saveMailbox } from "@/lib/mailboxes"
import { admin } from "@/lib/route"

export const dynamic = "force-dynamic"

export const GET = admin("mailboxes", async () => NextResponse.json(await listMailboxes()))

export const POST = admin("mailboxes", async (request) => {
  const body = await parseBody(request, MailboxInput)
  if ("error" in body) return body.error
  return NextResponse.json(await saveMailbox(body.data), { status: 201 })
})
