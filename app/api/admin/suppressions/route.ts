import { NextResponse } from "next/server"
import { z } from "zod"

import { parseBody } from "@/lib/http"
import { admin } from "@/lib/route"
import { listSuppressions, suppress, unsuppress } from "@/lib/suppression"

export const dynamic = "force-dynamic"

const Body = z.object({
  kind: z.enum(["email", "domain"]),
  /** One value, or several separated by new lines or commas. */
  value: z.string().trim().min(1).max(100_000),
  reason: z.string().trim().max(60).default("manual"),
})

export const GET = admin("suppressions", async (request) => {
  const p = new URL(request.url).searchParams
  return NextResponse.json(await listSuppressions({ q: p.get("q") ?? undefined, limit: Number(p.get("limit") ?? 100) || 100, offset: Number(p.get("offset") ?? 0) || 0 }))
})

export const POST = admin("suppressions", async (request) => {
  const body = await parseBody(request, Body)
  if ("error" in body) return body.error
  const values = body.data.value.split(/[\n,;]+/).map((v) => v.trim()).filter(Boolean).slice(0, 10_000)
  let added = 0
  let invalid = 0
  for (const v of values) (await suppress(body.data.kind, v, body.data.reason || "manual", "admin")) ? added++ : invalid++
  return NextResponse.json({ added, invalid })
})

export const DELETE = admin("suppressions", async (request) => {
  const p = new URL(request.url).searchParams
  const kind = p.get("kind") === "domain" ? "domain" : "email"
  const ok = await unsuppress(kind, p.get("value") ?? "")
  return ok ? NextResponse.json({ ok: true }) : NextResponse.json({ error: "Not on the list" }, { status: 404 })
})
