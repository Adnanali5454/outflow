import { NextResponse } from "next/server"
import { z } from "zod"

import { sql } from "@/lib/db"
import { mergeData, type ContactRow } from "@/lib/contact-fields"
import { Email, parseBody } from "@/lib/http"
import { buildEmail, fieldsUsed, spamWords } from "@/lib/render"
import { admin } from "@/lib/route"
import { sendEmail } from "@/lib/send"
import { getSettings } from "@/lib/settings"

export const dynamic = "force-dynamic"
export const maxDuration = 60

const SAMPLE: Record<string, string> = { email: "alex@example.com", first_name: "Alex", last_name: "Rivera", full_name: "Alex Rivera", company: "Example Co", title: "Head of Operations", country: "United Kingdom", website: "example.com", timezone: "" }

const Body = z.object({
  subject: z.string().max(300).default(""),
  body: z.string().max(20_000).default(""),
  contact_id: z.string().uuid().nullish(),
  /** Send it to this address as a test (no tracking, not counted, do-not-contact list not checked). */
  send_to: Email.optional(),
  mailbox_id: z.string().uuid().nullish(),
})

/** Preview a subject and body as a contact (or an example person) would get it; optionally send it as a test. */
export const POST = admin("preview", async (request) => {
  const parsed = await parseBody(request, Body)
  if ("error" in parsed) return parsed.error
  const b = parsed.data
  let data = SAMPLE
  if (b.contact_id) {
    const [c] = await sql`SELECT * FROM contacts WHERE id = ${b.contact_id}`
    if (c) data = mergeData(c as ContactRow)
  }
  if (b.send_to) {
    const r = await sendEmail({ to: b.send_to, subject: b.subject, body: b.body, data, mailboxId: b.mailbox_id ?? null, test: true })
    return r.ok ? NextResponse.json({ sent: true, from: r.from }) : NextResponse.json({ error: r.detail }, { status: 400 })
  }
  const s = await getSettings()
  const built = buildEmail({
    subject: b.subject, body: b.body, data,
    footer: { senderName: s.sender_name || "Your company", postalAddress: s.postal_address || "Your postal address", note: s.footer_note, unsubscribeUrl: "#unsubscribe" },
    trackUrl: () => "#", pixelUrl: "", track: false,
  })
  const used = fieldsUsed(`${b.subject}\n${b.body}`)
  const missing = used.filter((f) => !String(data[f] ?? "").trim())
  return NextResponse.json({ subject: built.subject, html: built.html, text: built.text, fields_used: used, missing_fields: missing, spam_words: spamWords(`${b.subject} ${b.body}`) })
})
