import { NextResponse } from "next/server"
import { adminById, notFound } from "@/lib/route"
import { duplicateSequence } from "@/lib/sequences"

export const dynamic = "force-dynamic"

export const POST = adminById("sequence-duplicate", async (id) => {
  const s = await duplicateSequence(id)
  return s ? NextResponse.json(s, { status: 201 }) : notFound()
})
