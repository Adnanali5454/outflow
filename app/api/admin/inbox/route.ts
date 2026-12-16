import { NextResponse } from "next/server"
import { admin } from "@/lib/route"
import { listInbox } from "@/lib/stats"

export const dynamic = "force-dynamic"

export const GET = admin("inbox", async (request) => {
  const p = new URL(request.url).searchParams
  const f = p.get("filter")
  return NextResponse.json(await listInbox({ filter: f === "handled" || f === "all" ? f : "open", intent: p.get("intent") ?? undefined, limit: Number(p.get("limit") ?? 50) || 50, offset: Number(p.get("offset") ?? 0) || 0 }))
})
