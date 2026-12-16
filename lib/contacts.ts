/**
 * Contacts: the people you write to. One row per email address (case does not matter). Importing or adding
 * an address that exists fills in the blanks and never wipes a value you already have.
 */
import { sql } from "@/lib/db"
import { normalizeEmail } from "@/lib/addr"
import { cleanTags, fieldKey, mapHeaders, rowToContact, type ContactInput } from "@/lib/contact-fields"
import { parseCsv } from "@/lib/csv"
import { isTimeZone } from "@/lib/sequence/schedule"
import { suppressedAmong } from "@/lib/suppression"

function clean(c: ContactInput) {
  const fields: Record<string, string> = {}
  for (const [k, v] of Object.entries(c.fields ?? {})) {
    const key = fieldKey(k)
    if (key && v !== undefined && v !== null && String(v).trim()) fields[key] = String(v).trim().slice(0, 500)
  }
  const s = (v: string | undefined, n = 200) => (v ?? "").trim().slice(0, n)
  return {
    first_name: s(c.first_name, 100), last_name: s(c.last_name, 100), company: s(c.company), title: s(c.title), website: s(c.website, 300),
    timezone: c.timezone && isTimeZone(c.timezone.trim()) ? c.timezone.trim() : null, country: s(c.country, 80), tags: cleanTags(c.tags ?? []), fields,
  }
}

/** Create or fill in a contact. Returns its id and whether it was new. */
export async function upsertContact(input: ContactInput, source = "manual"): Promise<{ id: string; created: boolean }> {
  const email = normalizeEmail(input.email)
  if (!email) throw Object.assign(new Error(`"${String(input.email).slice(0, 80)}" is not a valid email address.`), { status: 400 })
  const c = clean(input)
  const [row] = await sql`
    INSERT INTO contacts (email, first_name, last_name, company, title, website, timezone, country, tags, fields, source)
    VALUES (${email}, ${c.first_name}, ${c.last_name}, ${c.company}, ${c.title}, ${c.website}, ${c.timezone}, ${c.country}, ${c.tags}::text[], ${JSON.stringify(c.fields)}::jsonb, ${source})
    ON CONFLICT ((LOWER(email))) DO UPDATE SET
      first_name = CASE WHEN contacts.first_name = '' THEN EXCLUDED.first_name ELSE contacts.first_name END,
      last_name = CASE WHEN contacts.last_name = '' THEN EXCLUDED.last_name ELSE contacts.last_name END,
      company = CASE WHEN contacts.company = '' THEN EXCLUDED.company ELSE contacts.company END,
      title = CASE WHEN contacts.title = '' THEN EXCLUDED.title ELSE contacts.title END,
      website = CASE WHEN contacts.website = '' THEN EXCLUDED.website ELSE contacts.website END,
      timezone = COALESCE(contacts.timezone, EXCLUDED.timezone),
      country = CASE WHEN contacts.country = '' THEN EXCLUDED.country ELSE contacts.country END,
      tags = ARRAY(SELECT DISTINCT unnest(contacts.tags || EXCLUDED.tags)),
      fields = EXCLUDED.fields || contacts.fields,
      updated_at = NOW()
    RETURNING id, (xmax = 0) AS created`
  return { id: String(row.id), created: Boolean(row.created) }
}

export interface ImportResult { rows: number; created: number; updated: number; invalid: number; duplicates: number; suppressed: number; columns: { header: string; to: string }[] }

export const MAX_IMPORT_ROWS = 20_000

/** Import a CSV with a header row. Columns are matched by name; unknown ones become custom fields. */
export async function importCsv(text: string, opts: { tag?: string; source?: string } = {}): Promise<ImportResult> {
  const rows = parseCsv(text)
  if (rows.length < 2) throw Object.assign(new Error("The file needs a header row and at least one contact."), { status: 400 })
  if (rows.length - 1 > MAX_IMPORT_ROWS) throw Object.assign(new Error(`Import at most ${MAX_IMPORT_ROWS.toLocaleString("en")} rows at a time.`), { status: 400 })
  const map = mapHeaders(rows[0])
  if (!map.some((m) => m.to === "email")) throw Object.assign(new Error('No email column found. Name one column "Email".'), { status: 400 })
  const extra = cleanTags(opts.tag ? [opts.tag] : [])
  const out: ImportResult = {
    rows: rows.length - 1, created: 0, updated: 0, invalid: 0, duplicates: 0, suppressed: 0,
    columns: rows[0].map((h, i) => ({ header: h, to: map[i].to === "field" ? `custom field "${(map[i] as { key: string }).key}"` : map[i].to })),
  }
  const seen = new Set<string>()
  const people = rows.slice(1).map((r) => rowToContact(r, map))
  const blocked = await suppressedAmong(people.map((p) => p.email))
  for (const p of people) {
    const email = normalizeEmail(p.email)
    if (!email) { out.invalid++; continue }
    if (seen.has(email)) { out.duplicates++; continue }
    seen.add(email)
    if (blocked.has(email)) out.suppressed++ // imported anyway, so you can see them; no sequence will write to them
    const r = await upsertContact({ ...p, email, tags: [...(p.tags ?? []), ...extra] }, opts.source ?? "import")
    if (r.created) out.created++
    else out.updated++
  }
  return out
}

export interface ContactFilter { q?: string; tag?: string; stage?: string; status?: "all" | "reachable" | "replied" | "unsubscribed" | "bounced" }

function where(f: ContactFilter) {
  const q = f.q?.trim().toLowerCase() || null
  return {
    q, tag: f.tag?.trim().toLowerCase() || null, stage: f.stage || null, status: f.status && f.status !== "all" ? f.status : null,
  }
}

export async function listContacts(f: ContactFilter & { limit?: number; offset?: number }): Promise<{ rows: Record<string, unknown>[]; total: number }> {
  const w = where(f)
  const limit = Math.min(Math.max(f.limit ?? 50, 1), 500)
  const [r] = await sql`
    WITH f AS (
      SELECT * FROM contacts
       WHERE (${w.q}::text IS NULL OR LOWER(email) LIKE '%' || ${w.q} || '%' OR LOWER(first_name || ' ' || last_name) LIKE '%' || ${w.q} || '%' OR LOWER(company) LIKE '%' || ${w.q} || '%')
         AND (${w.tag}::text IS NULL OR ${w.tag} = ANY(tags))
         AND (${w.stage}::text IS NULL OR stage = ${w.stage})
         AND (${w.status}::text IS NULL
              OR (${w.status} = 'reachable' AND unsubscribed_at IS NULL AND bounced_at IS NULL)
              OR (${w.status} = 'replied' AND replied_at IS NOT NULL)
              OR (${w.status} = 'unsubscribed' AND unsubscribed_at IS NOT NULL)
              OR (${w.status} = 'bounced' AND bounced_at IS NOT NULL)))
    SELECT (SELECT COUNT(*) FROM f)::int AS total,
           (SELECT COALESCE(json_agg(x), '[]'::json) FROM (SELECT * FROM f ORDER BY created_at DESC, id LIMIT ${limit} OFFSET ${Math.max(f.offset ?? 0, 0)}) x) AS rows`
  return { rows: r.rows as Record<string, unknown>[], total: Number(r.total) }
}

/** The ids matching a filter, for "select everything that matches" actions (tag, enroll, delete). */
export async function contactIdsMatching(f: ContactFilter, max = 20_000): Promise<string[]> {
  const out: string[] = []
  for (let offset = 0; offset < max; offset += 500) {
    const { rows } = await listContacts({ ...f, limit: 500, offset })
    out.push(...rows.map((r) => String(r.id)))
    if (rows.length < 500) break
  }
  return out.slice(0, max)
}

export async function allTags(): Promise<{ tag: string; n: number }[]> {
  const rows = await sql`SELECT t AS tag, COUNT(*)::int AS n FROM contacts, unnest(tags) AS t GROUP BY t ORDER BY n DESC, t LIMIT 200`
  return rows.map((r) => ({ tag: String(r.tag), n: Number(r.n) }))
}

export async function getContact(id: string) {
  const [c] = await sql`SELECT * FROM contacts WHERE id = ${id}`
  if (!c) return null
  const enrollments = await sql`
    SELECT e.id, e.sequence_id, s.name AS sequence_name, e.state, e.current_node, e.next_run_at, e.reason, e.started_at, e.finished_at
      FROM enrollments e JOIN sequences s ON s.id = e.sequence_id WHERE e.contact_id = ${id} ORDER BY e.started_at DESC`
  const messages = await sql`
    SELECT id, direction, subject, status, intent, sent_at, created_at, open_count, click_count, replied_at, bounced_at, error
      FROM messages WHERE contact_id = ${id} AND NOT test ORDER BY created_at DESC LIMIT 100`
  const events = await sql`SELECT type, url, machine, created_at FROM events WHERE contact_id = ${id} ORDER BY created_at DESC LIMIT 100`
  const score = await sql`SELECT points, stage_to, reason, created_at FROM score_log WHERE contact_id = ${id} ORDER BY created_at DESC LIMIT 50`
  return { ...c, enrollments, messages, events, score_log: score }
}

export async function updateContact(id: string, patch: Partial<ContactInput> & { stage?: string; tags?: string[] }) {
  const [cur] = await sql`SELECT * FROM contacts WHERE id = ${id}`
  if (!cur) return null
  let email = String(cur.email)
  if (patch.email !== undefined) {
    const e = normalizeEmail(patch.email)
    if (!e) throw Object.assign(new Error("Enter a valid email address."), { status: 400 })
    email = e
  }
  const c = clean({ ...cur, ...patch, email, fields: patch.fields ?? (cur.fields as Record<string, string>), tags: patch.tags ?? (cur.tags as string[]) } as ContactInput)
  try {
    const [row] = await sql`
      UPDATE contacts SET email = ${email}, first_name = ${c.first_name}, last_name = ${c.last_name}, company = ${c.company}, title = ${c.title},
             website = ${c.website}, timezone = ${c.timezone}, country = ${c.country}, tags = ${c.tags}::text[], fields = ${JSON.stringify(c.fields)}::jsonb,
             stage = ${patch.stage ?? cur.stage}, updated_at = NOW()
       WHERE id = ${id} RETURNING *`
    return row
  } catch (e) {
    if ((e as { code?: string }).code === "23505") throw Object.assign(new Error("Another contact already has that email address."), { status: 409 })
    throw e
  }
}

export async function deleteContacts(ids: string[]): Promise<number> {
  if (!ids.length) return 0
  const rows = await sql`DELETE FROM contacts WHERE id = ANY(${ids}::uuid[]) RETURNING id`
  return rows.length
}

export async function tagContacts(ids: string[], tag: string, remove = false): Promise<number> {
  const [t] = cleanTags([tag])
  if (!t || !ids.length) return 0
  const rows = remove
    ? await sql`UPDATE contacts SET tags = array_remove(tags, ${t}), updated_at = NOW() WHERE id = ANY(${ids}::uuid[]) AND ${t} = ANY(tags) RETURNING id`
    : await sql`UPDATE contacts SET tags = tags || ${t}::text, updated_at = NOW() WHERE id = ANY(${ids}::uuid[]) AND NOT (${t} = ANY(tags)) RETURNING id`
  return rows.length
}

export async function exportContacts(f: ContactFilter): Promise<Record<string, unknown>[]> {
  const out: Record<string, unknown>[] = []
  for (let offset = 0; ; offset += 500) {
    const { rows } = await listContacts({ ...f, limit: 500, offset })
    out.push(...rows)
    if (rows.length < 500) return out
  }
}
