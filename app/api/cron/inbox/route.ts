import { NextResponse } from "next/server"
import { cronAuthorized } from "@/lib/cron-auth"
import { pollMailboxes } from "@/lib/imap-poll"
import { errorResponse } from "@/lib/route"

export const dynamic = "force-dynamic"
export const runtime = "nodejs"
export const maxDuration = 120

/** Read replies, bounces and complaints. Call every 5 minutes with Authorization: Bearer $CRON_SECRET. */
async function handle(request: Request) {
  if (!cronAuthorized(request.headers.get("authorization"))) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  try {
    return NextResponse.json({ ok: true, ...(await pollMailboxes()) })
  } catch (err) {
    return errorResponse(err, "cron-inbox")
  }
}
export const GET = handle
export const POST = handle
