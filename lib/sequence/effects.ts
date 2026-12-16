/**
 * The real effects behind the sequence engine: sending through your mailboxes, updating the contact, alerting
 * you, calling a webhook. The engine (engine.ts) decides; this file only acts.
 */
import { sql } from "@/lib/db"
import { clampScore, higherStage } from "@/lib/rules"
import { notifyOwner } from "@/lib/notify"
import { mergeFields } from "@/lib/render"
import { sendEmail } from "@/lib/send"
import { assertPublicUrl } from "@/lib/url-guard"
import type { Effects, EnrollmentState } from "./engine"
import type { SequenceNode } from "./graph"

const merge = (text: string, en: EnrollmentState) => mergeFields(text, { ...(en.data as Record<string, string>), email: en.email })

export function makeEffects(seq: { id: string; name: string; mailboxId: string | null }): Effects {
  async function loadTemplate(id: string | undefined) {
    if (!id) return null
    const [t] = await sql`SELECT id, subject, body FROM templates WHERE id = ${id}`
    return t ?? null
  }

  return {
    now: () => new Date(),

    async send(en: EnrollmentState, node: SequenceNode) {
      const t = await loadTemplate(node.config.template_id)
      if (node.config.template_id && !t) return { ok: false, reason: "blocked", detail: "the template used by this step was deleted" }
      const previous = node.config.same_thread ? (en.data._last_message_id as string | undefined) : undefined
      const r = await sendEmail({
        to: en.email,
        subject: t ? String(t.subject) : (node.config.subject ?? ""),
        body: t ? String(t.body) : (node.config.body ?? ""),
        data: en.data as Record<string, string>,
        contactId: en.contactId, enrollmentId: en.id, sequenceId: en.sequenceId, nodeId: node.id, templateId: t ? String(t.id) : null,
        mailboxId: seq.mailboxId, replyToMessageId: previous ?? null,
      })
      return r.ok ? { ok: true, messageId: r.messageId } : { ok: false, reason: r.reason, detail: r.detail }
    },

    async sentToday(sequenceId, tz) {
      const [r] = await sql`
        SELECT COUNT(*)::int AS n FROM messages
         WHERE sequence_id = ${sequenceId} AND direction = 'out' AND status = 'sent' AND NOT test
           AND sent_at >= (date_trunc('day', NOW() AT TIME ZONE ${tz}) AT TIME ZONE ${tz})`
      return Number(r?.n ?? 0)
    },

    async stats(en) {
      const id = en.data._last_message_id
      if (!id) return { opened: false, clicked: false, replied: false }
      const [m] = await sql`SELECT first_open_at, first_click_at, replied_at FROM messages WHERE id = ${String(id)}`
      return { opened: !!m?.first_open_at, clicked: !!m?.first_click_at, replied: !!m?.replied_at }
    },

    async setStage(en, stage) {
      // A sequence can move someone forward through the stages, never back.
      const [c] = await sql`SELECT stage FROM contacts WHERE id = ${en.contactId}`
      const moved = c ? higherStage(String(c.stage), stage) : null
      if (moved) {
        await sql`UPDATE contacts SET stage = ${moved}, updated_at = NOW() WHERE id = ${en.contactId}`
        await sql`INSERT INTO score_log (contact_id, points, stage_to, reason) VALUES (${en.contactId}, 0, ${moved}, 'Sequence step')`
      }
    },

    async addScore(en, points) {
      const [c] = await sql`SELECT score FROM contacts WHERE id = ${en.contactId}`
      if (!c) return
      await sql`UPDATE contacts SET score = ${clampScore(Number(c.score) + points)}, updated_at = NOW() WHERE id = ${en.contactId}`
      await sql`INSERT INTO score_log (contact_id, points, reason) VALUES (${en.contactId}, ${points}, 'Sequence step')`
    },

    async addTag(en, tag) {
      await sql`UPDATE contacts SET tags = tags || ${tag}::text, updated_at = NOW() WHERE id = ${en.contactId} AND NOT (${tag} = ANY(tags))`
    },

    async notify(en, message) {
      await notifyOwner(`${seq.name}: ${merge(message, en).slice(0, 80)}`, [merge(message, en), `Contact: ${en.email}`], `/admin/contacts/${en.contactId}`)
    },

    async webhook(en, url) {
      await assertPublicUrl(url)
      await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json", "User-Agent": "Outflow-Webhook/1.0" },
        body: JSON.stringify({ event: "sequence.step", sequence_id: en.sequenceId, sequence_name: seq.name, enrollment_id: en.id, contact_id: en.contactId, email: en.email, data: Object.fromEntries(Object.entries(en.data).filter(([k]) => !k.startsWith("_"))) }),
        signal: AbortSignal.timeout(8000),
        redirect: "error",
      })
    },
  }
}
