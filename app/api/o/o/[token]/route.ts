import { recordEngagement } from "@/lib/engage"
import { getClientIp } from "@/lib/rate-limit"
import { trackingSecret, verifyToken } from "@/lib/tokens"

export const dynamic = "force-dynamic"
export const runtime = "nodejs"

// A transparent 1x1 GIF. It is returned for every request, valid or not, so the pixel never shows as broken.
const GIF = Buffer.from("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7", "base64")

/** Open pixel. Records an open (machine opens such as Apple Mail Privacy Protection are logged but not counted). */
export async function GET(request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  const data = verifyToken(token.replace(/\.gif$/, ""), trackingSecret())
  if (data?.kind === "o") {
    await recordEngagement({ type: "opened", messageId: data.messageId, ua: request.headers.get("user-agent"), ip: getClientIp(request) }).catch((err) => console.error("[open]", err))
  }
  return new Response(new Uint8Array(GIF), { headers: { "Content-Type": "image/gif", "Cache-Control": "no-store, no-cache, must-revalidate, private", Pragma: "no-cache" } })
}
