/**
 * recordEngagement: the one place every sign from a person goes through (an open, a click, a reply, a bounce,
 * a complaint, an unsubscribe). It writes the event, updates the message and the contact, applies the score
 * and stage rules, stops sequences when it should, files the address on the do-not-contact list when the event
 * ends the right to write, and fires the webhook.
 */
import { sql } from "@/lib/db"
import { clampScore, firedRules, higherStage, isMachineOpen, isScannerClick, SUPPRESSING, type ScoreRule } from "@/lib/rules"
import { notifyOwner } from "@/lib/notify"
import { getSettings } from "@/lib/settings"
import { suppress } from "@/lib/suppression"
import { sendWebhook } from "@/lib/webhooks"

export type EngagementType = "opened" | "clicked" | "replied" | "bounced" | "complaint" | "unsubscribed"

export interface EngagementInput {
  type: EngagementType
  messageId?: string | null
  contactId?: string | null
  url?: string | null
  ua?: string | null
  ip?: string | null
  /** Seen at, for tests; defaults to now. */
  at?: Date
}

export interface EngagementResult { recorded: boolean; machine: boolean; points: number; stage: string | null }

interface Msg { id: string; to_email: string; sent_at: string | null; first_open_at: string | null; first_click_at: string | null; contact_id: string | null; sequence_id: string | null; test: boolean }

export async function recordEngagement(input: EngagementInput): Promise<EngagementResult> {
  const none: EngagementResult = { recorded: false, machine: false, points: 0, stage: null }
  let msg: Msg | null = null
  if (input.messageId) {
    const [m] = await sql`SELECT id, to_email, sent_at, first_open_at, first_click_at, contact_id, sequence_id, test FROM messages WHERE id = ${input.messageId} AND direction = 'out'`
    if (!m) return none
    msg = m as Msg
    if (msg.test) return none
  }
  const contactId = input.contactId ?? msg?.contact_id ?? null
  if (!msg && !contactId) return none
  const at = input.at ?? new Date()
  const sinceSent = msg?.sent_at ? at.getTime() - new Date(msg.sent_at).getTime() : Number.POSITIVE_INFINITY
  const machine =
    input.type === "opened" ? isMachineOpen({ ua: input.ua, ip: input.ip, msSinceSent: sinceSent })
    : input.type === "clicked" ? isScannerClick({ ua: input.ua, msSinceSent: sinceSent, alreadyOpenedByHuman: !!msg?.first_open_at })
    : false

  await sql`INSERT INTO events (type, contact_id, message_id, url, machine, ua, ip) VALUES (${input.type}, ${contactId}, ${msg?.id ?? null}, ${input.url?.slice(0, 2000) ?? null}, ${machine}, ${input.ua?.slice(0, 300) ?? null}, ${input.ip?.slice(0, 64) ?? null})`

  // The message keeps first-time stamps and counts for the dashboard. Machine events stay in the log but are not counted.
  const firstClick = !machine && input.type === "clicked" && !msg?.first_click_at
  if (msg && !machine) {
    if (input.type === "opened") await sql`UPDATE messages SET open_count = open_count + 1, first_open_at = COALESCE(first_open_at, NOW()) WHERE id = ${msg.id}`
    else if (input.type === "clicked") await sql`UPDATE messages SET click_count = click_count + 1, first_click_at = COALESCE(first_click_at, NOW()), first_open_at = COALESCE(first_open_at, NOW()) WHERE id = ${msg.id}`
    else if (input.type === "replied") await sql`UPDATE messages SET replied_at = COALESCE(replied_at, NOW()) WHERE id = ${msg.id}`
    else if (input.type === "bounced") await sql`UPDATE messages SET bounced_at = COALESCE(bounced_at, NOW()) WHERE id = ${msg.id}`
  }
  if (contactId) {
    if (input.type === "replied") await sql`UPDATE contacts SET replied_at = COALESCE(replied_at, NOW()), updated_at = NOW() WHERE id = ${contactId}`
    if (input.type === "bounced") await sql`UPDATE contacts SET bounced_at = COALESCE(bounced_at, NOW()), updated_at = NOW() WHERE id = ${contactId}`
    if (input.type === "unsubscribed" || input.type === "complaint") await sql`UPDATE contacts SET unsubscribed_at = COALESCE(unsubscribed_at, NOW()), updated_at = NOW() WHERE id = ${contactId}`
  }
  const [contact] = contactId ? await sql`SELECT id, email, first_name, last_name, company, score, stage FROM contacts WHERE id = ${contactId}` : []
  const address = msg?.to_email ?? (contact ? String(contact.email) : null)

  // Ending the right to write: the address goes on the do-not-contact list, which also stops every running sequence.
  const reason = SUPPRESSING[input.type]
  if (reason && address) await suppress("email", address, reason, `event:${input.type}`)
  // A reply ends the sequence too (unless the sequence says otherwise): a person who answered should not get the next automated step.
  if (input.type === "replied" && address) {
    await sql`UPDATE enrollments SET state = 'stopped', reason = 'replied', finished_at = NOW(), next_run_at = NULL
               WHERE state = 'active' AND LOWER(email) = LOWER(${address})
                 AND sequence_id IN (SELECT id FROM sequences WHERE COALESCE((settings->>'stop_on_reply')::boolean, TRUE))`
  }

  const who = contact ? { contact_id: contact.id, email: contact.email, first_name: contact.first_name, last_name: contact.last_name, company: contact.company } : { email: address }
  if (!machine) {
    if (input.type === "clicked" && firstClick) {
      await sendWebhook("link.clicked", { ...who, message_id: msg?.id ?? null, sequence_id: msg?.sequence_id ?? null, url: input.url ?? null })
      if ((await getSettings()).alert_on_click) await notifyOwner(`${address ?? "Someone"} clicked a link`, [`${address} clicked ${input.url ?? "a link"} in your email.`], contactId ? `/admin/contacts/${contactId}` : undefined)
    }
    if (input.type === "unsubscribed") await sendWebhook("contact.unsubscribed", { ...who, message_id: msg?.id ?? null })
    if (input.type === "bounced") await sendWebhook("email.bounced", { ...who, message_id: msg?.id ?? null })
    if (input.type === "complaint") await sendWebhook("email.complained", { ...who, message_id: msg?.id ?? null })
  }

  if (machine || !contact) return { recorded: true, machine, points: 0, stage: null }

  // Score and stage rules.
  const rules = (await sql`SELECT * FROM score_rules WHERE event = ${input.type} AND active`) as ScoreRule[]
  let points = 0
  let stage: string | null = null
  if (rules.length) {
    const counts = await sql`SELECT rule_id, COUNT(*)::int AS n FROM score_log WHERE contact_id = ${contact.id} AND rule_id = ANY(${rules.map((r) => r.id)}::int[]) GROUP BY rule_id`
    const times: Record<number, number> = Object.fromEntries(counts.map((c) => [Number(c.rule_id), Number(c.n)]))
    let current = String(contact.stage ?? "subscriber")
    for (const f of firedRules(rules, { type: input.type, url: input.url }, times)) {
      const moved = higherStage(current, f.stage_to)
      if (moved) { current = moved; stage = moved }
      points += f.points
      await sql`INSERT INTO score_log (contact_id, rule_id, points, stage_to, reason) VALUES (${contact.id}, ${f.rule.id}, ${f.points}, ${moved}, ${(f.rule.name + (input.url ? `: ${input.url}` : "")).slice(0, 200)})`
    }
    if (points !== 0 || stage) await sql`UPDATE contacts SET score = ${clampScore(Number(contact.score ?? 0) + points)}, stage = ${current}, updated_at = NOW() WHERE id = ${contact.id}`
  }
  return { recorded: true, machine, points, stage }
}
