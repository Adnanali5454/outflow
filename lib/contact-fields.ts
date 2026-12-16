/**
 * Contact fields: the built-in columns, how CSV headers map onto them, and the merge data a template sees.
 * Pure, so it is shared by the importer, the API and the tests.
 */
export const BUILT_IN = ["email", "first_name", "last_name", "company", "title", "website", "timezone", "country"] as const
export type BuiltIn = (typeof BUILT_IN)[number]

const ALIASES: Record<string, BuiltIn | "tags" | "full_name"> = {
  email: "email", emailaddress: "email", mail: "email", workemail: "email", businessemail: "email",
  firstname: "first_name", first: "first_name", givenname: "first_name", fname: "first_name",
  lastname: "last_name", last: "last_name", surname: "last_name", familyname: "last_name", lname: "last_name",
  name: "full_name", fullname: "full_name", contactname: "full_name",
  company: "company", companyname: "company", organization: "company", organisation: "company", account: "company", employer: "company",
  title: "title", jobtitle: "title", position: "title", role: "title", designation: "title",
  website: "website", url: "website", companywebsite: "website", domain: "website", companydomain: "website",
  timezone: "timezone", tz: "timezone", timezonename: "timezone",
  country: "country", countryname: "country", location: "country",
  tags: "tags", tag: "tags", labels: "tags",
}

const squash = (h: string) => h.toLowerCase().replace(/[^a-z0-9]/g, "")

/** A safe key for a custom field: lower-case letters, digits and underscores. */
export function fieldKey(h: string): string | null {
  const k = h.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 40)
  return /^[a-z][a-z0-9_]*$/.test(k) ? k : null
}

export type ColumnTarget = { to: BuiltIn | "tags" | "full_name" } | { to: "field"; key: string } | { to: "skip" }

/** What each CSV column becomes. Unknown columns are kept as custom fields, usable as {{merge_fields}}. */
export function mapHeaders(headers: string[]): ColumnTarget[] {
  const seen = new Set<string>()
  return headers.map((h) => {
    const alias = ALIASES[squash(h)]
    const target: ColumnTarget = alias ? { to: alias } : fieldKey(h) ? { to: "field", key: fieldKey(h)! } : { to: "skip" }
    const id = target.to === "field" ? `field:${target.key}` : target.to
    if (target.to !== "skip" && seen.has(id)) return { to: "skip" }
    seen.add(id)
    return target
  })
}

export interface ContactInput {
  email: string
  first_name?: string
  last_name?: string
  company?: string
  title?: string
  website?: string
  timezone?: string | null
  country?: string
  tags?: string[]
  fields?: Record<string, string>
}

export function cleanTag(t: string): string | null {
  const v = t.trim().toLowerCase().replace(/\s+/g, "-").slice(0, 40)
  return /^[a-z0-9][a-z0-9_.:-]*$/.test(v) ? v : null
}

export function cleanTags(tags: unknown): string[] {
  const list = Array.isArray(tags) ? tags : typeof tags === "string" ? tags.split(/[;,|]/) : []
  return [...new Set(list.map((t) => cleanTag(String(t))).filter((t): t is string => !!t))].slice(0, 30)
}

/** One CSV row to a contact, using the column map. A "Name" column fills first and last name when those are empty. */
export function rowToContact(row: string[], map: ColumnTarget[]): ContactInput {
  const c: ContactInput = { email: "", fields: {}, tags: [] }
  let full = ""
  map.forEach((t, i) => {
    const v = (row[i] ?? "").trim()
    if (!v || t.to === "skip") return
    if (t.to === "field") c.fields![t.key] = v.slice(0, 500)
    else if (t.to === "tags") c.tags = cleanTags(v)
    else if (t.to === "full_name") full = v
    else (c as unknown as Record<string, string>)[t.to] = v.slice(0, 300)
  })
  if (full && !c.first_name && !c.last_name) {
    const [first, ...rest] = full.split(/\s+/)
    c.first_name = first
    c.last_name = rest.join(" ")
  }
  return c
}

export interface ContactRow {
  email: string; first_name: string; last_name: string; company: string; title: string; website: string
  timezone: string | null; country: string; fields: Record<string, unknown>; stage?: string; score?: number
}

/** What a template can use: {{first_name}}, {{company}}, {{full_name}}, any custom field, and so on. */
export function mergeData(c: ContactRow): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [k, v] of Object.entries(c.fields ?? {})) if (v !== null && v !== undefined && typeof v !== "object") out[k.toLowerCase()] = String(v)
  return {
    ...out,
    email: c.email, first_name: c.first_name, last_name: c.last_name, full_name: [c.first_name, c.last_name].filter(Boolean).join(" "),
    company: c.company, title: c.title, website: c.website, country: c.country, timezone: c.timezone ?? "",
  }
}
