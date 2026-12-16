import { NextResponse } from "next/server"
import { z } from "zod"

import { parseBody } from "@/lib/http"
import { deleteMailbox, MailboxInput, saveMailbox, setMailboxStatus } from "@/lib/mailboxes"
import { adminById, notFound } from "@/lib/route"

export const dynamic = "force-dynamic"

const Status = z.object({ status: z.enum(["active", "paused"]) })

/** Edit the mailbox ({ ...fields }) or only pause / resume it ({ status }). */
export const PATCH = adminById("mailbox", async (id, request) => {
  const raw = await request.clone().json().catch(() => ({}))
  if (raw && typeof raw === "object" && Object.keys(raw).length === 1 && "status" in raw) {
    const body = await parseBody(request, Status)
    if ("error" in body) return body.error
    const m = await setMailboxStatus(id, body.data.status, body.data.status === "paused" ? "Paused by you" : null)
    return m ? NextResponse.json(m) : notFound()
  }
  const body = await parseBody(request, MailboxInput)
  if ("error" in body) return body.error
  const m = await saveMailbox(body.data, id)
  return m ? NextResponse.json(m) : notFound()
})

export const DELETE = adminById("mailbox", async (id) => ((await deleteMailbox(id)) ? NextResponse.json({ ok: true }) : notFound()))
