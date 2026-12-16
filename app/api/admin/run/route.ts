import { NextResponse } from "next/server"
import { runCycle } from "@/lib/cycle"
import { pollMailboxes } from "@/lib/imap-poll"
import { admin } from "@/lib/route"

export const dynamic = "force-dynamic"
export const maxDuration = 120

/** "Run now": one scheduler pass, then read the inboxes. */
export const POST = admin("run", async () => {
  const cycle = await runCycle()
  const inbox = await pollMailboxes()
  return NextResponse.json({ ok: true, ...cycle, inbox })
})
