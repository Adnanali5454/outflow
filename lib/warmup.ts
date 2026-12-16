/**
 * Mailbox health rules. Pure, so they are tested with plain numbers.
 *
 * A new mailbox sends a few emails a day and climbs over three weeks (the warm-up ramp), because a mailbox that
 * suddenly sends a hundred cold emails is what spam filters look for. A mailbox pauses itself on a spam
 * complaint or a bounce rate over 2%; the whole workspace pauses its sequences when bounces pass 4% across
 * every mailbox, which almost always means a bad list.
 */
export const RAMP: { fromDay: number; perDay: number }[] = [
  { fromDay: 0, perDay: 20 },
  { fromDay: 7, perDay: 30 },
  { fromDay: 14, perDay: 45 },
  { fromDay: 21, perDay: 60 },
]

/** Today's limit for a mailbox: the ramp step for its age, never above the limit you set. Without warm-up, just your limit. */
export function dailyCap(m: { startedAt: Date; dailyLimit: number; warmup: boolean }, now: Date = new Date()): number {
  if (!m.warmup) return m.dailyLimit
  const days = Math.max(0, Math.floor((now.getTime() - m.startedAt.getTime()) / 86_400_000))
  let cap = RAMP[0].perDay
  for (const step of RAMP) if (days >= step.fromDay) cap = step.perDay
  return Math.min(cap, m.dailyLimit)
}

export const MAILBOX_BOUNCE_LIMIT = 0.02
export const MAILBOX_MIN_SENDS = 25
export const WORKSPACE_BOUNCE_LIMIT = 0.04
export const WORKSPACE_MIN_SENDS = 20

export interface Window { sent: number; bounced: number; complaints: number }
export type Verdict = { pause: false } | { pause: true; reason: string }

const pct = (n: number) => Math.round(n * 1000) / 10

/** One mailbox, over the last seven days. */
export function mailboxVerdict(w: Window): Verdict {
  if (w.complaints > 0) return { pause: true, reason: `${w.complaints} spam complaint${w.complaints > 1 ? "s" : ""} in the last 7 days` }
  if (w.sent >= MAILBOX_MIN_SENDS && w.bounced / w.sent >= MAILBOX_BOUNCE_LIMIT) {
    return { pause: true, reason: `bounce rate ${pct(w.bounced / w.sent)}% over ${w.sent} emails (limit ${MAILBOX_BOUNCE_LIMIT * 100}%)` }
  }
  return { pause: false }
}

/** Every mailbox together, over the last 200 emails. */
export function workspaceVerdict(w: Window): Verdict {
  if (w.complaints > 0) return { pause: true, reason: `${w.complaints} spam complaint${w.complaints > 1 ? "s" : ""}` }
  if (w.sent >= WORKSPACE_MIN_SENDS && w.bounced / w.sent > WORKSPACE_BOUNCE_LIMIT) {
    return { pause: true, reason: `bounce rate ${pct(w.bounced / w.sent)}% over the last ${w.sent} emails (limit ${WORKSPACE_BOUNCE_LIMIT * 100}%)` }
  }
  return { pause: false }
}
