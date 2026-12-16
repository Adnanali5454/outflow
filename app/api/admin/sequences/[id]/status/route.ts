import { NextResponse } from "next/server"
import { z } from "zod"

import { parseBody } from "@/lib/http"
import { adminById, notFound } from "@/lib/route"
import { setSequenceStatus } from "@/lib/sequences"

export const dynamic = "force-dynamic"

const Body = z.object({ status: z.enum(["active", "paused", "draft"]) })

export const POST = adminById("sequence-status", async (id, request) => {
  const body = await parseBody(request, Body)
  if ("error" in body) return body.error
  try {
    const s = await setSequenceStatus(id, body.data.status)
    return s ? NextResponse.json(s) : notFound()
  } catch (e) {
    const problems = (e as { problems?: string[] }).problems
    if (problems) return NextResponse.json({ error: problems[0], problems }, { status: 400 })
    throw e
  }
})
