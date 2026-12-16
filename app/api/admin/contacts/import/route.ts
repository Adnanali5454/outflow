import { NextResponse } from "next/server"
import { importCsv } from "@/lib/contacts"
import { admin } from "@/lib/route"

export const dynamic = "force-dynamic"
export const maxDuration = 300

const MAX_BYTES = 10 * 1024 * 1024

/** Import a CSV: multipart form with "file" (and optional "tag"), or a raw text/csv body with ?tag=. */
export const POST = admin("contacts-import", async (request) => {
  let text: string
  let tag: string | undefined
  const type = request.headers.get("content-type") ?? ""
  if (type.includes("multipart/form-data")) {
    const form = await request.formData()
    const file = form.get("file")
    if (!(file instanceof File)) return NextResponse.json({ error: "Attach a CSV file." }, { status: 400 })
    if (file.size > MAX_BYTES) return NextResponse.json({ error: "The file is over 10 MB. Split it into smaller files." }, { status: 413 })
    text = await file.text()
    tag = String(form.get("tag") ?? "") || undefined
  } else {
    text = await request.text()
    if (text.length > MAX_BYTES) return NextResponse.json({ error: "The file is over 10 MB. Split it into smaller files." }, { status: 413 })
    tag = new URL(request.url).searchParams.get("tag") ?? undefined
  }
  return NextResponse.json(await importCsv(text, { tag }))
})
