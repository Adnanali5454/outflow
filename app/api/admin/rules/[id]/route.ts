import { NextResponse } from "next/server"
import { requireAdmin } from "@/lib/admin-auth"
import { parseBody } from "@/lib/http"
import { errorResponse, notFound } from "@/lib/route"
import { deleteRule, RuleInput, updateRule } from "@/lib/score-rules"

export const dynamic = "force-dynamic"

type Ctx = { params: Promise<{ id: string }> }

async function ruleId(ctx: Ctx): Promise<number | null> {
  const n = Number((await ctx.params).id)
  return Number.isInteger(n) && n > 0 ? n : null
}

export async function PUT(request: Request, ctx: Ctx) {
  const denied = await requireAdmin()
  if (denied) return denied
  const id = await ruleId(ctx)
  if (!id) return notFound()
  try {
    const body = await parseBody(request, RuleInput)
    if ("error" in body) return body.error
    const r = await updateRule(id, body.data)
    return r ? NextResponse.json(r) : notFound()
  } catch (err) {
    return errorResponse(err, "rule")
  }
}

export async function DELETE(_request: Request, ctx: Ctx) {
  const denied = await requireAdmin()
  if (denied) return denied
  const id = await ruleId(ctx)
  if (!id) return notFound()
  try {
    return (await deleteRule(id)) ? NextResponse.json({ ok: true }) : notFound()
  } catch (err) {
    return errorResponse(err, "rule")
  }
}
