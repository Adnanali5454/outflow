import { NextResponse } from "next/server"
import { adminById } from "@/lib/route"
import { listEnrollments } from "@/lib/sequences"

export const dynamic = "force-dynamic"

export const GET = adminById("sequence-enrollments", async (id, request) => {
  const p = new URL(request.url).searchParams
  return NextResponse.json(await listEnrollments(id, { state: p.get("state") ?? undefined, limit: Number(p.get("limit") ?? 100) || 100, offset: Number(p.get("offset") ?? 0) || 0 }))
})
