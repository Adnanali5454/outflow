/**
 * Walks one person through a sequence until they must wait, finish, or stop.
 *
 * The engine decides; everything that touches the world (sending, contacts, alerts, the clock) is passed in as
 * `Effects`, so the rules (sending hours, the daily cap, retries, waits, branches) are tested with fakes and the
 * real effects live in lib/sequence/effects.ts.
 */
import { nextNode, SENDING, startNode, type Condition, type SequenceGraph, type SequenceNode, type SequenceSettings } from "./graph"
import { addDuration, isInWindow, nextAtHour, nextWindowStart, splitBucket, timezoneFor } from "./schedule"

export interface EnrollmentState {
  id: string
  sequenceId: string
  contactId: string
  email: string
  /** The person's fields for merge fields and conditions, plus the engine's own bookkeeping under keys starting with _. */
  data: Record<string, unknown>
  currentNode: string | null
}

export type SendResult =
  | { ok: true; messageId: string }
  | { ok: false; reason: "suppressed" | "invalid_address" | "no_mailbox" | "rate_limited" | "blocked" | "error" | "skipped"; detail?: string }

export interface MessageStats { opened: boolean; clicked: boolean; replied: boolean }

export interface Effects {
  now(): Date
  send(en: EnrollmentState, node: SequenceNode): Promise<SendResult>
  sentToday(sequenceId: string, tz: string): Promise<number>
  /** What happened to the last email this person was sent in the sequence. */
  stats(en: EnrollmentState): Promise<MessageStats>
  setStage(en: EnrollmentState, stage: string): Promise<void>
  addScore(en: EnrollmentState, points: number): Promise<void>
  addTag(en: EnrollmentState, tag: string): Promise<void>
  notify(en: EnrollmentState, message: string): Promise<void>
  webhook(en: EnrollmentState, url: string): Promise<void>
  /** Optional: told about each step as the person passes it ("sent" after an email went out, "wait" when a wait starts). The rehearsal uses it to write its timeline. */
  trace?(node: SequenceNode, what: "step" | "sent" | "wait"): void
}

export interface Outcome {
  state: "active" | "done" | "stopped" | "failed"
  currentNode: string | null
  nextRunAt: Date | null
  data: Record<string, unknown>
  reason?: string
}

export const MAX_HOPS = 25
export const MAX_ATTEMPTS = 3
const DEFAULT_WINDOW = { from: 9, to: 17 }
/** How often a wait for an open, click or reply looks again. */
export const EVENT_POLL_MINUTES = 15

const str = (v: unknown): string => (v === null || v === undefined ? "" : String(v)).trim()

export function evaluate(c: Condition, data: Record<string, unknown>, stats: MessageStats): boolean {
  if (c.kind === "message") return stats[c.event]
  const have = str(data[c.field]).toLowerCase()
  const want = str(c.value).toLowerCase()
  switch (c.op) {
    case "eq": return have === want
    case "neq": return have !== want
    case "in": return want.split(",").map((x) => x.trim()).includes(have)
    case "contains": return want !== "" && have.includes(want)
    case "empty": return have === ""
    case "not_empty": return have !== ""
  }
  return false
}

export async function advance(en: EnrollmentState, seq: { graph: SequenceGraph; settings: SequenceSettings }, fx: Effects): Promise<Outcome> {
  const data: Record<string, unknown> = { ...en.data }
  const now = () => fx.now()
  const tz = timezoneFor({ timezone: data.timezone, country: data.country }, seq.settings.default_timezone)
  const window = {
    fromHour: seq.settings.send_from_hour ?? DEFAULT_WINDOW.from,
    toHour: seq.settings.send_to_hour ?? DEFAULT_WINDOW.to,
    skipWeekends: seq.settings.skip_weekends ?? true,
    tz,
  }
  const at = (node: SequenceNode | null) => node?.id ?? null
  let node: SequenceNode | null = en.currentNode ? (seq.graph.nodes.find((n) => n.id === en.currentNode) ?? null) : startNode(seq.graph)
  if (!node) return { state: "done", currentNode: null, nextRunAt: null, data }

  for (let hop = 0; hop < MAX_HOPS && node; hop++) {
    const here: SequenceNode = node
    const stay = (when: Date): Outcome => ({ state: "active", currentNode: at(here), nextRunAt: when, data })

    if (SENDING.includes(here.type)) {
      const t = now()
      if (!isInWindow(t, window)) return stay(nextWindowStart(t, window))
      const cap = seq.settings.daily_cap
      if (cap && (await fx.sentToday(en.sequenceId, tz)) >= cap) return stay(nextAtHour(t, window.fromHour, tz))
      const r = await fx.send({ ...en, data }, here)
      if (r.ok) {
        data._last_message_id = r.messageId
        data._attempts = 0
        fx.trace?.(here, "sent")
        node = nextNode(seq.graph, here.id)
        continue
      }
      if (r.reason === "skipped") { node = nextNode(seq.graph, here.id); continue }
      if (r.reason === "suppressed") return { state: "stopped", currentNode: at(here), nextRunAt: null, data, reason: r.detail ? `suppressed: ${r.detail}` : "suppressed" }
      if (r.reason === "rate_limited") return stay(addDuration(t, 3, "minutes"))
      if (r.reason === "no_mailbox") return stay(addDuration(t, 30, "minutes"))
      const attempts = Number(data._attempts ?? 0) + 1
      data._attempts = attempts
      if (r.reason === "invalid_address" || attempts >= MAX_ATTEMPTS) {
        return { state: "failed", currentNode: at(here), nextRunAt: null, data, reason: `${r.reason}${r.detail ? `: ${r.detail}` : ""}`.slice(0, 300) }
      }
      return stay(addDuration(t, 30 * attempts, "minutes"))
    }

    if (here.type !== "wait") fx.trace?.(here, "step")
    switch (here.type) {
      case "wait": {
        const w = here.config.wait ?? {}
        const t = now()
        const state = data._wait as { node: string; until: string; event?: string; since: string } | undefined
        if (!state || state.node !== here.id) {
          let until = w.value ? addDuration(t, w.value, w.unit ?? "hours") : t
          if (w.until_hour !== undefined) until = nextAtHour(w.value ? new Date(until.getTime() - 1) : t, w.until_hour, tz)
          if (w.until_event) until = addDuration(t, w.timeout_value ?? 1, w.timeout_unit ?? "days")
          data._wait = { node: here.id, until: until.toISOString(), event: w.until_event, since: t.toISOString() }
          fx.trace?.(here, "wait")
          if (until <= t) { delete data._wait; node = nextNode(seq.graph, here.id); continue }
          return stay(w.until_event ? new Date(Math.min(until.getTime(), t.getTime() + EVENT_POLL_MINUTES * 60_000)) : until)
        }
        const until = new Date(state.until)
        if (state.event) {
          const s = await fx.stats({ ...en, data })
          if (s[state.event as keyof MessageStats]) { delete data._wait; node = nextNode(seq.graph, here.id); continue }
        }
        if (t >= until) { delete data._wait; node = nextNode(seq.graph, here.id); continue }
        return stay(state.event ? new Date(Math.min(until.getTime(), t.getTime() + EVENT_POLL_MINUTES * 60_000)) : until)
      }
      case "if": {
        const stats = here.config.condition?.kind === "message" ? await fx.stats({ ...en, data }) : { opened: false, clicked: false, replied: false }
        const yes = here.config.condition ? evaluate(here.config.condition, data, stats) : false
        node = nextNode(seq.graph, here.id, yes ? "yes" : "no")
        continue
      }
      case "split": {
        node = nextNode(seq.graph, here.id, splitBucket(en.id) < (here.config.percent_a ?? 50) ? "a" : "b")
        continue
      }
      case "set_stage": await fx.setStage({ ...en, data }, here.config.stage ?? "lead"); break
      case "add_score": await fx.addScore({ ...en, data }, here.config.points ?? 0); break
      case "add_tag": await fx.addTag({ ...en, data }, here.config.tag ?? ""); break
      case "notify": await fx.notify({ ...en, data }, here.config.message ?? "").catch(() => {}); break
      case "webhook": await fx.webhook({ ...en, data }, here.config.url ?? "").catch(() => {}); break
      case "stop": return { state: "done", currentNode: at(here), nextRunAt: null, data }
    }
    node = nextNode(seq.graph, here.id)
  }
  if (!node) return { state: "done", currentNode: null, nextRunAt: null, data }
  // Hop limit reached (a long chain of instant steps): carry on at the next run.
  return { state: "active", currentNode: at(node), nextRunAt: now(), data }
}
