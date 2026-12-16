/**
 * Guard for the public API (/api/v1/*): a bearer key (OUTFLOW_API_KEY) and 120 requests a minute per caller.
 * Returns a response to send when the request is refused, or null to go on.
 */
import { NextResponse } from "next/server"
import { apiKeyAuthorized } from "@/lib/api-key"
import { getClientIp, rateLimit } from "@/lib/rate-limit"
import { errorResponse } from "@/lib/route"

export async function v1Guard(request: Request): Promise<NextResponse | null> {
  if (!apiKeyAuthorized(request.headers.get("authorization"))) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  const rl = await rateLimit(`v1:${getClientIp(request)}`, 120, 60_000)
  if (!rl.success) return NextResponse.json({ error: "Too many requests" }, { status: 429, headers: { "Retry-After": "60" } })
  return null
}

/** Wrap a v1 handler: guard first, then map thrown 4xx errors to their message and anything else to a 500. */
export function v1<C>(tag: string, fn: (request: Request, ctx: C) => Promise<NextResponse>) {
  return async (request: Request, ctx: C) => {
    const refused = await v1Guard(request)
    if (refused) return refused
    try {
      return await fn(request, ctx)
    } catch (err) {
      return errorResponse(err, `v1-${tag}`)
    }
  }
}
