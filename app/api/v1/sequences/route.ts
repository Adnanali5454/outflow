import { NextResponse } from "next/server"
import { listSequences } from "@/lib/sequences"
import { v1 } from "@/lib/v1"

export const dynamic = "force-dynamic"

/** The sequences, so an automation can pick one to enrol people in. */
export const GET = v1("sequences", async () => {
  const rows = await listSequences()
  return NextResponse.json({ sequences: rows.map((s) => ({ id: s.id, name: s.name, status: s.status, steps: s.steps, active: s.active, enrolled: s.enrolled })) })
})
