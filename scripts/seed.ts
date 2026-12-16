/**
 * Demo data for a local install: invented contacts, two templates, a sequence from a starter, the footer
 * settings, and a couple of weeks of sent emails and replies so every screen has something to show.
 * Every person, company and address is made up (example.com). Refuses to run with NODE_ENV=production.
 * No email is sent: there is no mailbox, and the sequence stays a draft.
 *
 *   npm run seed
 */
import { closeDb, sql } from "@/lib/db"
import { upsertContact } from "@/lib/contacts"
import { createFromStarter } from "@/lib/sequences"
import { saveSettings } from "@/lib/settings"
import { createTemplate } from "@/lib/templates"

if (process.env.NODE_ENV === "production") {
  console.error("Refusing to seed a production database.")
  process.exit(1)
}

const FIRST = ["Alex", "Sam", "Jordan", "Taylor", "Morgan", "Casey", "Riley", "Jamie", "Avery", "Quinn", "Rowan", "Drew"]
const LAST = ["Rivera", "Chen", "Patel", "Okafor", "Novak", "Silva", "Kim", "Larsen", "Haddad", "Moreau", "Ito", "Byrne"]
const COMPANIES = ["Northwind Labs", "Bluepeak Studio", "Harbor Analytics", "Cedar & Co", "Lumen Works", "Fieldstone Group"]
const TITLES = ["Head of Operations", "Founder", "Marketing Lead", "COO", "Growth Manager", "Head of Sales"]
const COUNTRIES = ["United Kingdom", "United States", "Germany", "India", "Canada", "Australia"]

async function main() {
  const [{ n }] = await sql`SELECT COUNT(*)::int AS n FROM contacts`
  if (Number(n) > 0) {
    console.error("This database already has contacts. Seed an empty database (the demo data would mix with yours).")
    process.exitCode = 1
    return
  }
  await saveSettings({
    sender_name: "Example Ltd", postal_address: "1 Example Street, Example City, EX1 2MP", footer_note: "You are getting this because your team works on operations.",
    track_opens: true, alert_email: "", alert_on_reply: true, alert_on_click: false, default_timezone: "",
  })

  const ids: string[] = []
  for (let i = 0; i < 36; i++) {
    const first = FIRST[i % FIRST.length]
    const last = LAST[(i * 5) % LAST.length]
    const company = COMPANIES[i % COMPANIES.length]
    const { id } = await upsertContact({
      email: `${first}.${last}${i}@example.com`.toLowerCase(), first_name: first, last_name: last, company, title: TITLES[(i * 7) % TITLES.length],
      country: COUNTRIES[(i * 3) % COUNTRIES.length], tags: i % 3 === 0 ? ["webinar", "warm"] : ["cold-list"], fields: { team_size: String(5 + ((i * 13) % 80)) },
    }, "seed")
    ids.push(id)
  }

  await createTemplate({ name: "Intro", subject: "Quick question about {{company}}", body: "Hi {{first_name|there}},\n\nI noticed {{company}} is growing its operations team. We help teams like yours cut handover time in half.\n\nWorth a 15 minute call next week?\n\nBest,\nAlex" })
  await createTemplate({ name: "Break-up", subject: "Closing the loop", body: "Hi {{first_name|there}},\n\nI will stop writing after this one. If timing changes, just reply and I will pick it up.\n\nBest,\nAlex" })
  const seq = await createFromStarter("three-touch")

  // Two weeks of history, written straight to the log so the overview, inbox and contact pages have data.
  const replies = ["Sounds interesting, can you send more details?", "Not right now, maybe next quarter.", "I am not the right person, try our COO.", "No thanks, we already use something similar."]
  for (let i = 0; i < ids.length; i++) {
    const daysAgo = 1 + (i % 14)
    const [c] = await sql`SELECT email FROM contacts WHERE id = ${ids[i]}`
    const opened = i % 2 === 0
    const clicked = i % 5 === 0
    const replied = i % 6 === 0
    const sentAt = Date.now() - daysAgo * 86_400_000
    const hoursAfter = (h: number) => new Date(sentAt + h * 3_600_000).toISOString()
    const [m] = await sql`
      INSERT INTO messages (direction, contact_id, sequence_id, node_id, to_email, from_email, subject, body_text, status, header_message_id, sent_at, open_count, click_count, first_open_at, first_click_at, replied_at)
      VALUES ('out', ${ids[i]}, ${seq.id}, 'e1', ${c.email}, 'alex@example.com', 'Quick question', 'Demo email', 'sent', ${`<seed-${i}@example.com>`},
              ${new Date(sentAt).toISOString()}, ${opened ? 1 : 0}, ${clicked ? 1 : 0},
              ${opened ? hoursAfter(2) : null}, ${clicked ? hoursAfter(3) : null}, ${replied ? hoursAfter(5) : null})
      RETURNING id`
    if (replied) {
      const text = replies[(i / 6) % replies.length]
      const intent = ["interested", "not_now", "wrong_person", "not_interested"][(i / 6) % 4]
      await sql`
        INSERT INTO messages (direction, contact_id, sequence_id, to_email, from_email, subject, body_text, status, intent, in_reply_to, sent_at)
        VALUES ('in', ${ids[i]}, ${seq.id}, 'alex@example.com', ${c.email}, 'Re: Quick question', ${text}, 'received', ${intent}, ${`<seed-reply-${i}@example.com>`}, NOW() - make_interval(days => ${daysAgo}) + INTERVAL '5 hours')`
      await sql`UPDATE contacts SET replied_at = NOW() - make_interval(days => ${daysAgo}) + INTERVAL '5 hours' WHERE id = ${ids[i]}`
    }
    void m
  }
  console.log(`Seeded ${ids.length} contacts, 2 templates and the sequence "${seq.name}" (a draft). Add a mailbox to send for real.`)
}

main().catch((e) => { console.error(e); process.exitCode = 1 }).finally(() => closeDb())
