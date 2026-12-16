import { NextResponse } from "next/server"
import { sql } from "@/lib/db"

export const dynamic = "force-dynamic"

/** Liveness and database check for load balancers and uptime monitors. Reveals nothing else. */
export async function GET() {
  try {
    await sql`SELECT 1`
    return NextResponse.json({ ok: true })
  } catch {
    return NextResponse.json({ ok: false }, { status: 503 })
  }
}
