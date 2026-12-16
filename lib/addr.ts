/**
 * Email addresses as the do-not-contact list, the contacts table and the message log compare them:
 * trimmed and lower-cased. Pure.
 */
export function normalizeEmail(raw: string | null | undefined): string | null {
  const e = (raw ?? "").trim().toLowerCase()
  return e.length <= 254 && /^[a-z0-9._%+'-]+@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/.test(e) ? e : null
}

/** The domain part of an address, or null. */
export function emailDomain(raw: string | null | undefined): string | null {
  const e = normalizeEmail(raw)
  return e ? e.slice(e.indexOf("@") + 1) : null
}

/** A domain as the do-not-contact list stores it: lower-case, no leading "@" or "www.". */
export function normalizeDomain(raw: string | null | undefined): string | null {
  const d = (raw ?? "").trim().toLowerCase().replace(/^@/, "").replace(/^www\./, "")
  return /^[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/.test(d) && d.length <= 253 ? d : null
}
