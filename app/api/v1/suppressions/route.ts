import { NextResponse } from "next/server"
import { z } from "zod"

import { parseBody } from "@/lib/http"
import { suppress } from "@/lib/suppression"
import { v1 } from "@/lib/v1"

export const dynamic = "force-dynamic"

const Body = z.object({
  kind: z.enum(["email", "domain"]).default("email"),
  value: z.string().trim().min(3).max(254),
  reason: z.string().trim().max(200).default("added through the API"),
})

/** Put an address or a whole domain on the do-not-contact list. Active sequences for it stop. */
export const POST = v1("suppressions", async (request) => {
  const body = await parseBody(request, Body)
  if ("error" in body) return body.error
  const added = await suppress(body.data.kind, body.data.value, body.data.reason, "api")
  if (!added) return NextResponse.json({ error: `Not a valid ${body.data.kind}` }, { status: 400 })
  return NextResponse.json({ ok: true }, { status: 201 })
})
