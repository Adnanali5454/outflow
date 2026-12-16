import crypto from "crypto"

/**
 * Outbound webhooks.
 *
 * Set OUTFLOW_WEBHOOK_URL (one URL, or several separated by commas) to receive a JSON POST for each event
 * below. With OUTFLOW_WEBHOOK_SECRET set, each request
 * carries `X-Outflow-Signature: sha256=<hex HMAC of the raw body>` and `X-Outflow-Timestamp`, so the
 * receiver can verify it came from this app.
 *
 * Delivery is best effort: a 5 second timeout, no retries, and a failure never stops sending.
 * Point it at Zapier, Make, n8n, a CRM or your own endpoint.
 */

export type WebhookEvent =
  | "reply.received"
  | "link.clicked"
  | "contact.unsubscribed"
  | "email.bounced"
  | "email.complained"
  | "enrollment.finished"
  | "mailbox.paused"

export const WEBHOOK_EVENTS: WebhookEvent[] = ["reply.received", "link.clicked", "contact.unsubscribed", "email.bounced", "email.complained", "enrollment.finished", "mailbox.paused"]

export function webhookTargets(): string[] {
  return (process.env.OUTFLOW_WEBHOOK_URL || "")
    .split(",")
    .map((u) => u.trim())
    .filter((u) => /^https?:\/\//i.test(u))
}

export function signWebhookBody(body: string, secret: string): string {
  return "sha256=" + crypto.createHmac("sha256", secret).update(body).digest("hex")
}

export async function sendWebhook(event: WebhookEvent, data: Record<string, unknown>): Promise<void> {
  const targets = webhookTargets()
  if (targets.length === 0) return
  const body = JSON.stringify({ event, sent_at: new Date().toISOString(), data })
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "User-Agent": "Outflow-Webhook/1.0",
    "X-Outflow-Event": event,
    "X-Outflow-Timestamp": String(Math.floor(Date.now() / 1000)),
  }
  const secret = process.env.OUTFLOW_WEBHOOK_SECRET
  if (secret) headers["X-Outflow-Signature"] = signWebhookBody(body, secret)

  await Promise.all(
    targets.map(async (url) => {
      try {
        const res = await fetch(url, { method: "POST", headers, body, signal: AbortSignal.timeout(5000) })
        if (!res.ok) console.warn(`[webhook] ${event} -> ${new URL(url).host}: HTTP ${res.status}`)
      } catch (err) {
        console.warn(`[webhook] ${event} -> ${new URL(url).host} failed:`, err instanceof Error ? err.message : err)
      }
    }),
  )
}
