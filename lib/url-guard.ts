/**
 * A guard for the "Call a webhook" step: only http(s) addresses that resolve to public IPs, so a sequence
 * cannot be pointed at this server's own network (SSRF). ALLOW_PRIVATE_HOSTS=true lifts it for local testing.
 */
import { lookup } from "node:dns/promises"
import { isIP } from "node:net"

export class BlockedHostError extends Error {}

function privateV4(ip: string): boolean {
  const [a, b] = ip.split(".").map(Number)
  return (
    a === 10 || a === 127 || a === 0 ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 100 && b >= 64 && b <= 127) ||
    a >= 224
  )
}

function privateV6(ip: string): boolean {
  const v = ip.toLowerCase()
  if (v === "::1" || v === "::") return true
  if (v.startsWith("fc") || v.startsWith("fd") || v.startsWith("fe80")) return true
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(v)
  if (mapped) return privateV4(mapped[1])
  // IPv4-mapped in hex form, which is how URL() normalises [::ffff:127.0.0.1] (to [::ffff:7f00:1]).
  const hex = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(v)
  if (hex) {
    const hi = parseInt(hex[1], 16)
    const lo = parseInt(hex[2], 16)
    return privateV4(`${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`)
  }
  return false
}

export function isPrivateAddress(ip: string): boolean {
  const kind = isIP(ip)
  return kind === 4 ? privateV4(ip) : kind === 6 ? privateV6(ip) : false
}

export const allowPrivateHosts = () => process.env.ALLOW_PRIVATE_HOSTS === "true"

export async function assertPublicUrl(raw: string): Promise<URL> {
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    throw new BlockedHostError(`Not a valid URL: ${raw}`)
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new BlockedHostError("Only http and https URLs can be called")
  if (url.username || url.password) throw new BlockedHostError("URLs with credentials are not allowed")
  if (allowPrivateHosts()) return url
  const host = url.hostname.replace(/^\[|\]$/g, "")
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".internal")) throw new BlockedHostError(`Refusing private host ${host}`)
  const addrs = isIP(host) ? [{ address: host }] : await lookup(host, { all: true }).catch(() => [])
  if (addrs.length === 0) throw new BlockedHostError(`Cannot resolve ${host}`)
  if (addrs.some((a) => isPrivateAddress(a.address))) throw new BlockedHostError(`Refusing private address for ${host}`)
  return url
}
