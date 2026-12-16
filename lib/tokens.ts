/**
 * Signed tokens for the links inside a message: the open pixel, each tracked link, the unsubscribe link.
 * A token names one message (and one link) and carries a signature, so nobody can unsubscribe another
 * person or run up someone's clicks by guessing an address. Server only.
 */
import { createHmac, timingSafeEqual } from "node:crypto"

export type TokenKind = "o" | "c" | "u"
export interface TokenData {
  kind: TokenKind
  messageId: string
  /** The link's number, for a click. */
  idx?: number
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

const b64 = (b: Buffer) => b.toString("base64url")
const sign = (payload: string, secret: string) => b64(createHmac("sha256", secret).update(payload).digest().subarray(0, 12))

export function signToken(data: TokenData, secret: string): string {
  if (!secret) throw new Error("no OUTFLOW_SECRET configured")
  if (!UUID.test(data.messageId)) throw new Error("bad message id")
  const payload = `${data.kind}.${data.messageId.replace(/-/g, "")}${data.kind === "c" ? `.${data.idx ?? 0}` : ""}`
  return `${payload}.${sign(payload, secret)}`
}

export function verifyToken(token: string, secret: string): TokenData | null {
  if (!secret || typeof token !== "string" || token.length > 120) return null
  const cut = token.lastIndexOf(".")
  if (cut < 0) return null
  const payload = token.slice(0, cut)
  const given = Buffer.from(token.slice(cut + 1))
  const want = Buffer.from(sign(payload, secret))
  if (given.length !== want.length || !timingSafeEqual(given, want)) return null
  const parts = payload.split(".")
  const kind = parts[0] as TokenKind
  if (!["o", "c", "u"].includes(kind) || !/^[0-9a-f]{32}$/.test(parts[1] ?? "")) return null
  const h = parts[1]
  const messageId = `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
  if (kind === "c") {
    const idx = Number(parts[2])
    if (!Number.isInteger(idx) || idx < 0 || idx > 500) return null
    return { kind, messageId, idx }
  }
  return { kind, messageId }
}

/** The key that signs tracking links. Changing it breaks the links in emails already sent (they answer 404). */
export const trackingSecret = (): string => process.env.OUTFLOW_SECRET || process.env.SESSION_SECRET || ""
