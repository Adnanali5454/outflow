import { sql } from "@/lib/db"
import { recordEngagement } from "@/lib/engage"
import { publicPage } from "@/lib/public-page"
import { getClientIp } from "@/lib/rate-limit"
import { trackingSecret, verifyToken } from "@/lib/tokens"

export const dynamic = "force-dynamic"
export const runtime = "nodejs"

/**
 * Tracked link. Looks the link up by message and number (the URL is never in the token, so this cannot be
 * used as an open redirect), records the click, then sends the person on with a 302.
 */
export async function GET(request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  const data = verifyToken(token, trackingSecret())
  if (data?.kind !== "c") return publicPage("Link not found", "<p>This link is not valid any more.</p>", 404)
  const [link] = await sql`SELECT url FROM message_links WHERE message_id = ${data.messageId} AND idx = ${data.idx ?? 0}`
  const url = (link?.url as string | undefined) ?? ""
  if (!/^https?:\/\//i.test(url)) return publicPage("Link not found", "<p>This link is not valid any more.</p>", 404)
  if (request.method === "GET") {
    await recordEngagement({ type: "clicked", messageId: data.messageId, url, ua: request.headers.get("user-agent"), ip: getClientIp(request) }).catch((err) => console.error("[click]", err))
  }
  return new Response(null, { status: 302, headers: { Location: url, "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } })
}

export const HEAD = async () => new Response(null, { status: 204 })
