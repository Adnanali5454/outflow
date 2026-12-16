import { z } from "zod"

import { sql } from "@/lib/db"
import { isTimeZone } from "@/lib/sequence/schedule"

/**
 * Workspace settings, kept in the settings table as JSON. Every email's footer comes from here: the law in
 * most countries (CAN-SPAM, CASL, the UK and EU rules) asks a commercial email to say who sent it, give a postal
 * address and offer a working unsubscribe, so the footer cannot be switched off.
 */
export const Settings = z.object({
  /** The name in the footer, usually your company. */
  sender_name: z.string().trim().max(120).default(""),
  /** A postal address for the footer. */
  postal_address: z.string().trim().max(300).default(""),
  /** One line under it on why the person is hearing from you. */
  footer_note: z.string().trim().max(200).default(""),
  /** Count opens with a 1x1 image. Clicks, replies and bounces are counted either way. */
  track_opens: z.boolean().default(true),
  /** Where alerts go (a reply, a first click, a paused mailbox). Empty: ALERT_EMAIL, else no alerts. */
  alert_email: z.string().trim().max(254).default(""),
  alert_on_reply: z.boolean().default(true),
  alert_on_click: z.boolean().default(false),
  /** Time zone for people whose own is not known, and for "today" in daily caps. */
  default_timezone: z.string().trim().max(64).refine((t) => t === "" || isTimeZone(t), "Unknown time zone").default(""),
})
export type Settings = z.infer<typeof Settings>

export async function getSetting<T>(key: string): Promise<T | null> {
  const rows = await sql`SELECT value FROM settings WHERE key = ${key}`
  return rows[0] ? (rows[0].value as T) : null
}

export async function setSetting(key: string, value: unknown): Promise<void> {
  await sql`
    INSERT INTO settings (key, value, updated_at) VALUES (${key}, ${JSON.stringify(value)}::jsonb, NOW())
    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`
}

export async function getSettings(): Promise<Settings> {
  const parsed = Settings.safeParse((await getSetting<Partial<Settings>>("workspace")) ?? {})
  return parsed.success ? parsed.data : Settings.parse({})
}

export async function saveSettings(input: unknown): Promise<Settings> {
  const s = Settings.parse(input)
  await setSetting("workspace", s)
  return s
}

/** The time zone used when nothing more specific is known. */
export function workspaceTimeZone(s: Settings): string {
  return s.default_timezone || process.env.DEFAULT_TIMEZONE || "UTC"
}

/** What still stops the first send: the footer needs a name and a postal address. */
export function sendingBlockers(s: Settings): string[] {
  const out: string[] = []
  if (!s.sender_name) out.push("Add your company or sender name in Settings (it goes in every footer).")
  if (!s.postal_address) out.push("Add a postal address in Settings (the law in most countries requires one in commercial email).")
  return out
}
