import { NextResponse } from "next/server"
import { parseBody } from "@/lib/http"
import { adminById, notFound } from "@/lib/route"
import { deleteSequence, getSequence, SequenceInput, stepStats, updateSequence } from "@/lib/sequences"

export const dynamic = "force-dynamic"

export const GET = adminById("sequence", async (id) => {
  const s = await getSequence(id)
  return s ? NextResponse.json({ ...s, stats: await stepStats(id) }) : notFound()
})

export const PUT = adminById("sequence", async (id, request) => {
  const body = await parseBody(request, SequenceInput)
  if ("error" in body) return body.error
  const s = await updateSequence(id, body.data)
  return s ? NextResponse.json(s) : notFound()
})

export const DELETE = adminById("sequence", async (id) => ((await deleteSequence(id)) ? NextResponse.json({ ok: true }) : notFound()))
