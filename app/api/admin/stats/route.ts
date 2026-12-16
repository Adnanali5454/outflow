import { NextResponse } from "next/server"
import { admin } from "@/lib/route"
import { overview } from "@/lib/stats"

export const dynamic = "force-dynamic"

export const GET = admin("stats", async (request) => {
  const days = Number(new URL(request.url).searchParams.get("days") ?? 30)
  return NextResponse.json(await overview(Number.isFinite(days) ? days : 30))
})
