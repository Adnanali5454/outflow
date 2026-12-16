import { NextResponse } from "next/server"
import { parseBody } from "@/lib/http"
import { admin } from "@/lib/route"
import { createRule, listRules, RuleInput } from "@/lib/score-rules"

export const dynamic = "force-dynamic"

export const GET = admin("rules", async () => NextResponse.json(await listRules()))

export const POST = admin("rules", async (request) => {
  const body = await parseBody(request, RuleInput)
  if ("error" in body) return body.error
  return NextResponse.json(await createRule(body.data), { status: 201 })
})
