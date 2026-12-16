/**
 * What an engagement event is worth. Pure: which opens and clicks are real people, which rules fire,
 * how a stage may move. The database side is lib/engage.ts.
 */
import { STAGES } from "@/lib/sequence/graph"

export const LIFECYCLE = STAGES
export const lifecycleRank = (s: string | null | undefined): number => Math.max(0, LIFECYCLE.indexOf((s ?? "subscriber") as (typeof LIFECYCLE)[number]))

/** A stage only moves forward on its own; going back is a person's decision in the CRM. */
export function higherStage(current: string | null | undefined, candidate: string | null | undefined): string | null {
  if (!candidate || !(LIFECYCLE as readonly string[]).includes(candidate)) return null
  return lifecycleRank(candidate) > lifecycleRank(current) ? candidate : null
}

const MACHINE_OPEN_UA = /GoogleImageProxy|YahooMailProxy|ggpht\.com|MailPrivacyProtection|Outlook-iOS-Android\/prefetch|BingPreview|Slackbot|facebookexternalhit|HeadlessChrome|python-requests|curl\/|Go-http-client|Java\//i
const SCANNER_CLICK_UA = /Barracuda|Proofpoint|Mimecast|SafeLinks|Symantec|TrendMicro|Trend Micro|Forcepoint|Cisco|IronPort|FireEye|Mailguard|Kaspersky|BitDefender|Sophos|Zscaler|python-requests|curl\/|Go-http-client|Java\/|HeadlessChrome|Microsoft Office|ms-office|WinHttp|okhttp|Apache-HttpClient/i

export interface OpenFacts { ua?: string | null; ip?: string | null; msSinceSent: number }

/** Mail apps that fetch every image themselves (Apple Mail Privacy Protection, Gmail's proxy) make an open that no person made. */
export function isMachineOpen(f: OpenFacts): boolean {
  if (f.msSinceSent >= 0 && f.msSinceSent < 2000) return true // nobody reads a mail within two seconds of it being sent
  if (f.ua && MACHINE_OPEN_UA.test(f.ua)) return true
  if (f.ip && /^17\./.test(f.ip)) return true // Apple's own address range
  return false
}

/** A security scanner opens every link in a message before the person sees it. */
export function isScannerClick(f: { ua?: string | null; msSinceSent: number; alreadyOpenedByHuman?: boolean }): boolean {
  if (f.ua && SCANNER_CLICK_UA.test(f.ua)) return true
  if (f.msSinceSent >= 0 && f.msSinceSent < 3000 && !f.alreadyOpenedByHuman) return true
  return false
}

export interface ScoreRule { id: number; name: string; event: string; url_contains: string | null; points: number; stage_to: string | null; once: boolean; max_times: number | null; active: boolean }
export interface Fired { rule: ScoreRule; points: number; stage_to: string | null }

/** The rules that fire for an event, given how many times each already fired for this contact. */
export function firedRules(rules: ScoreRule[], event: { type: string; url?: string | null }, timesFired: Record<number, number>): Fired[] {
  const out: Fired[] = []
  for (const r of rules) {
    if (!r.active || r.event !== event.type) continue
    if (r.url_contains && !(event.url ?? "").toLowerCase().includes(r.url_contains.toLowerCase())) continue
    const done = timesFired[r.id] ?? 0
    if (r.once && done >= 1) continue
    if (r.max_times !== null && r.max_times !== undefined && done >= r.max_times) continue
    out.push({ rule: r, points: r.points, stage_to: r.stage_to })
  }
  return out
}

export const clampScore = (n: number): number => Math.max(0, Math.min(100, Math.round(n)))

/** Events that end the right to contact: they go on the do-not-contact list. */
export const SUPPRESSING: Record<string, string> = {
  unsubscribed: "unsubscribed",
  bounced: "bounced",
  complaint: "complaint",
}

/** A message that asks to be left alone. Whole words, so "unstoppable" is not a request. */
export function isStopRequest(text: string): boolean {
  return /^\s*(stop|unsubscribe|opt[- ]?out|remove me|do not contact|don'?t contact me|cancel|end|quit)\s*[.!]*\s*$/i.test(text) || /\b(stop (messaging|messages|emailing|texting) me|unsubscribe me|remove me from (your|the) list)\b/i.test(text)
}
