import { NextResponse } from "next/server"
import { z } from "zod"

import { parseBody } from "@/lib/http"
import { admin } from "@/lib/route"
import { createFromStarter, createSequence, listSequences, SequenceInput } from "@/lib/sequences"
import { STARTERS } from "@/lib/sequence/starters"

export const dynamic = "force-dynamic"

export const GET = admin("sequences", async () =>
  NextResponse.json({ sequences: await listSequences(), starters: STARTERS.map(({ key, name, description }) => ({ key, name, description })) }),
)

const Create = z.union([z.object({ starter: z.string() }), SequenceInput])

export const POST = admin("sequences", async (request) => {
  const body = await parseBody(request, Create)
  if ("error" in body) return body.error
  const s = "starter" in body.data ? await createFromStarter(body.data.starter) : await createSequence(body.data)
  return NextResponse.json(s, { status: 201 })
})
