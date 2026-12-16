import { NextResponse } from "next/server"
import { exportContacts } from "@/lib/contacts"
import { toCsv } from "@/lib/csv"
import { admin } from "@/lib/route"

export const dynamic = "force-dynamic"

export const GET = admin("contacts-export", async (request) => {
  const p = new URL(request.url).searchParams
  const rows = await exportContacts({ q: p.get("q") ?? undefined, tag: p.get("tag") ?? undefined, stage: p.get("stage") ?? undefined })
  const custom = [...new Set(rows.flatMap((r) => Object.keys((r.fields as Record<string, unknown>) ?? {})))].sort()
  const header = ["email", "first_name", "last_name", "company", "title", "website", "country", "timezone", "tags", "stage", "score", "unsubscribed_at", "bounced_at", "replied_at", "created_at", ...custom]
  const csv = toCsv(header, rows.map((r) => [
    r.email, r.first_name, r.last_name, r.company, r.title, r.website, r.country, r.timezone, ((r.tags as string[]) ?? []).join(";"), r.stage, r.score,
    r.unsubscribed_at, r.bounced_at, r.replied_at, r.created_at, ...custom.map((k) => (r.fields as Record<string, unknown>)?.[k] ?? ""),
  ]))
  return new NextResponse(csv, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="contacts-${new Date().toISOString().slice(0, 10)}.csv"` } })
})
