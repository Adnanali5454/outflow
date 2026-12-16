import { NextResponse } from "next/server"
import { cronAuthorized } from "@/lib/cron-auth"
import { runCycle } from "@/lib/cycle"
import { errorResponse } from "@/lib/route"

export const dynamic = "force-dynamic"
export const runtime = "nodejs"
export const maxDuration = 120

/** Send due steps. Call every 2 minutes with Authorization: Bearer $CRON_SECRET. */
async function handle(request: Request) {
  if (!cronAuthorized(request.headers.get("authorization"))) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  try {
    return NextResponse.json({ ok: true, ...(await runCycle()) })
  } catch (err) {
    return errorResponse(err, "cron-run")
  }
}
export const GET = handle
export const POST = handle
