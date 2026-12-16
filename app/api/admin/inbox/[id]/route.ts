import { NextResponse } from "next/server"
import { z } from "zod"

import { parseBody } from "@/lib/http"
import { adminById, notFound } from "@/lib/route"
import { setHandled } from "@/lib/stats"

export const dynamic = "force-dynamic"

export const PATCH = adminById("inbox", async (id, request) => {
  const body = await parseBody(request, z.object({ handled: z.boolean() }))
  if ("error" in body) return body.error
  return (await setHandled(id, body.data.handled)) ? NextResponse.json({ ok: true }) : notFound()
})
