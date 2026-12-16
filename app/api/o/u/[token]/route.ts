import { sql } from "@/lib/db"
import { recordEngagement } from "@/lib/engage"
import { escapeHtml, publicPage } from "@/lib/public-page"
import { trackingSecret, verifyToken } from "@/lib/tokens"

export const dynamic = "force-dynamic"
export const runtime = "nodejs"

type Ctx = { params: Promise<{ token: string }> }

async function lookup(token: string) {
  const data = verifyToken(token, trackingSecret())
  if (data?.kind !== "u") return null
  const [m] = await sql`SELECT id, to_email FROM messages WHERE id = ${data.messageId} AND direction = 'out'`
  return m ? { messageId: m.id as string, email: m.to_email as string } : null
}

/**
 * GET shows a confirm button and changes nothing, because mail scanners follow every link in a message.
 * Only the POST (the button, or a mail app's RFC 8058 one-click request) unsubscribes.
 */
export async function GET(_request: Request, { params }: Ctx) {
  const { token } = await params
  const m = await lookup(token)
  if (!m) return publicPage("Link not found", "<p>This unsubscribe link is not valid. Reply to the email and ask to be removed, and it will be done by hand.</p>", 404)
  return publicPage(
    "Unsubscribe",
    `<p>Stop all emails to <strong>${escapeHtml(m.email)}</strong>?</p><form method="post"><button type="submit">Unsubscribe</button></form>`,
  )
}

export async function POST(_request: Request, { params }: Ctx) {
  const { token } = await params
  const m = await lookup(token)
  if (!m) return publicPage("Link not found", "<p>This unsubscribe link is not valid.</p>", 404)
  await recordEngagement({ type: "unsubscribed", messageId: m.messageId })
  return publicPage("You are unsubscribed", `<p>${escapeHtml(m.email)} will not get any more emails from us.</p>`)
}
