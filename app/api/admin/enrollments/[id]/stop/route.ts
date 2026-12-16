import { NextResponse } from "next/server"
import { stopEnrollment } from "@/lib/enroll"
import { adminById } from "@/lib/route"

export const dynamic = "force-dynamic"

export const POST = adminById("enrollment-stop", async (id) =>
  (await stopEnrollment(id)) ? NextResponse.json({ ok: true }) : NextResponse.json({ error: "Not running" }, { status: 409 }),
)
