/**
 * When an email may go out: inside the sending hours in the recipient's own time zone, skipping weekends if
 * asked. Pure, so it is tested with fixed clocks. Uses the platform's Intl time zone data.
 */
const COUNTRY_TZ: Record<string, string> = {
  "united states": "America/New_York", usa: "America/New_York", us: "America/New_York", canada: "America/Toronto", mexico: "America/Mexico_City",
  brazil: "America/Sao_Paulo", argentina: "America/Argentina/Buenos_Aires", "united kingdom": "Europe/London", uk: "Europe/London", ireland: "Europe/Dublin",
  germany: "Europe/Berlin", france: "Europe/Paris", spain: "Europe/Madrid", italy: "Europe/Rome", netherlands: "Europe/Amsterdam", belgium: "Europe/Brussels",
  switzerland: "Europe/Zurich", austria: "Europe/Vienna", sweden: "Europe/Stockholm", norway: "Europe/Oslo", denmark: "Europe/Copenhagen", finland: "Europe/Helsinki",
  poland: "Europe/Warsaw", portugal: "Europe/Lisbon", greece: "Europe/Athens", turkey: "Europe/Istanbul", "south africa": "Africa/Johannesburg", nigeria: "Africa/Lagos",
  kenya: "Africa/Nairobi", egypt: "Africa/Cairo", "united arab emirates": "Asia/Dubai", uae: "Asia/Dubai", "saudi arabia": "Asia/Riyadh", israel: "Asia/Jerusalem",
  india: "Asia/Kolkata", pakistan: "Asia/Karachi", bangladesh: "Asia/Dhaka", singapore: "Asia/Singapore", malaysia: "Asia/Kuala_Lumpur", indonesia: "Asia/Jakarta",
  philippines: "Asia/Manila", thailand: "Asia/Bangkok", vietnam: "Asia/Ho_Chi_Minh", china: "Asia/Shanghai", "hong kong": "Asia/Hong_Kong", japan: "Asia/Tokyo",
  "south korea": "Asia/Seoul", australia: "Australia/Sydney", "new zealand": "Pacific/Auckland",
}

/** True when `tz` is an IANA time zone this runtime knows. */
export function isTimeZone(tz: string | null | undefined): boolean {
  if (!tz || typeof tz !== "string" || tz.length > 64) return false
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz })
    return true
  } catch {
    return false
  }
}

/** The person's own time zone when it is known and valid, else one from their country, else the fallback, else UTC. */
export function timezoneFor(person: { timezone?: unknown; country?: unknown }, fallback?: string | null): string {
  if (typeof person.timezone === "string" && isTimeZone(person.timezone)) return person.timezone
  const byCountry = COUNTRY_TZ[String(person.country ?? "").trim().toLowerCase()]
  if (byCountry) return byCountry
  return fallback && isTimeZone(fallback) ? fallback : "UTC"
}

interface Local { hour: number; minute: number; weekday: number; y: number; m: number; d: number }

/** The clock on the wall in a time zone: weekday 0 is Sunday. */
export function localParts(at: Date, tz: string): Local {
  const f = new Intl.DateTimeFormat("en-US", { timeZone: tz, hour12: false, year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", weekday: "short" })
  const p = Object.fromEntries(f.formatToParts(at).map((x) => [x.type, x.value]))
  const wd = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(String(p.weekday))
  return { hour: Number(p.hour) % 24, minute: Number(p.minute), weekday: wd, y: Number(p.year), m: Number(p.month), d: Number(p.day) }
}

export interface Window { fromHour: number; toHour: number; skipWeekends: boolean; tz: string }

export function isInWindow(at: Date, w: Window): boolean {
  const l = localParts(at, w.tz)
  if (w.skipWeekends && (l.weekday === 0 || l.weekday === 6)) return false
  return l.hour >= w.fromHour && l.hour < w.toHour
}

/** The next moment at or after `at` that is inside the window (at itself when it already is). Searches in 15-minute steps, at most 10 days ahead. */
export function nextWindowStart(at: Date, w: Window): Date {
  if (isInWindow(at, w)) return at
  const start = Math.ceil(at.getTime() / (15 * 60_000)) * 15 * 60_000
  for (let t = start; t < at.getTime() + 10 * 86_400_000; t += 15 * 60_000) {
    if (t > at.getTime() && isInWindow(new Date(t), w)) return new Date(t)
  }
  return new Date(at.getTime() + 24 * 3_600_000)
}

const UNIT_MS = { minutes: 60_000, hours: 3_600_000, days: 86_400_000 } as const

export function addDuration(at: Date, value: number, unit: keyof typeof UNIT_MS): Date {
  return new Date(at.getTime() + Math.max(0, value) * (UNIT_MS[unit] ?? UNIT_MS.hours))
}

/** The next time the clock in `tz` shows this hour (on the hour), strictly after `at`. */
export function nextAtHour(at: Date, hour: number, tz: string): Date {
  for (let t = Math.ceil((at.getTime() + 1) / 60_000) * 60_000; t < at.getTime() + 49 * 3_600_000; t += 60_000) {
    const l = localParts(new Date(t), tz)
    if (l.hour === hour && l.minute === 0) return new Date(t)
  }
  return new Date(at.getTime() + 24 * 3_600_000)
}

/** A person's share of a split, stable for the same enrollment: the same person never flips between A and B. */
export function splitBucket(enrollmentId: string): number {
  let h = 2166136261
  for (let i = 0; i < enrollmentId.length; i++) h = Math.imul(h ^ enrollmentId.charCodeAt(i), 16777619)
  return (h >>> 0) % 100
}
