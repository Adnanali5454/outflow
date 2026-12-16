/**
 * A rehearsal: runs one example person through a sequence on a pretend clock, sending nothing, and lists what
 * would happen and when. It uses the real engine with fake effects, so what you see is what the runner would do.
 */
import { advance, type Effects, type EnrollmentState } from "./engine"
import { NODE_LABEL, type SequenceGraph, type SequenceNode, type SequenceSettings } from "./graph"

export interface DryStep { at: string; node: string; type: string; label: string; detail: string }
export interface DryRunResult { steps: DryStep[]; ended: "finished" | "still waiting" | "stopped" | "failed" | "too long"; emailsPerPerson: number }

export type Behaviour = "ignores" | "opens" | "clicks" | "replies"

export interface DryOptions {
  start?: Date
  person?: Record<string, unknown>
  /** Pretend the person does this to each email: nothing, opens it, clicks it, or replies. Decides If branches and event waits. */
  behaviour?: Behaviour
  templateName?: (id: string) => string | undefined
}

const EVENT_WORD = { opened: "open", clicked: "click", replied: "reply" } as const

export function describeNode(n: SequenceNode, templateName?: (id: string) => string | undefined): string {
  const c = n.config
  switch (n.type) {
    case "email":
      if (c.template_id) return `Email "${templateName?.(c.template_id) ?? "saved template"}"`
      return c.same_thread && !c.subject ? "Email in the same thread" : `Email "${c.subject ?? ""}"`
    case "wait": {
      const w = c.wait ?? {}
      if (w.until_event) return `Wait for a ${EVENT_WORD[w.until_event]}, at most ${w.timeout_value ?? 1} ${w.timeout_unit ?? "days"}`
      const parts = [w.value ? `Wait ${w.value} ${w.unit ?? "hours"}` : "Wait"]
      if (w.until_hour !== undefined) parts.push(`${w.value ? "then " : ""}until ${w.until_hour}:00`)
      return parts.join(", ")
    }
    case "if":
      if (c.condition?.kind === "message") return `Did they ${EVENT_WORD[c.condition.event]}?`
      return c.condition ? `If ${c.condition.field} ${c.condition.op} ${c.condition.value ?? ""}`.trim() : "Check a condition"
    case "split": return `Split test, ${c.percent_a}% see A`
    case "set_stage": return `Move to ${c.stage}`
    case "add_score": return `Score ${(c.points ?? 0) > 0 ? "+" : ""}${c.points}`
    case "add_tag": return `Tag "${c.tag}"`
    case "notify": return "Alert you"
    case "webhook": return "Call a webhook"
    case "stop": return "End"
  }
}

export const MAX_REHEARSAL_RUNS = 60

export async function dryRun(graph: SequenceGraph, settings: SequenceSettings, o: DryOptions = {}): Promise<DryRunResult> {
  let clock = o.start ?? new Date()
  const steps: DryStep[] = []
  const beh = o.behaviour ?? "ignores"
  const did = { opened: beh !== "ignores", clicked: beh === "clicks" || beh === "replies", replied: beh === "replies" }
  let sends = 0
  const fx: Effects = {
    now: () => clock,
    async send() { sends++; return { ok: true, messageId: `rehearsal-${sends}` } },
    sentToday: async () => 0,
    stats: async () => did,
    setStage: async () => {},
    addScore: async () => {},
    addTag: async () => {},
    notify: async () => {},
    webhook: async () => {},
    trace(n) { steps.push({ at: clock.toISOString(), node: n.id, type: n.type, label: NODE_LABEL[n.type], detail: describeNode(n, o.templateName) }) },
  }
  let en: EnrollmentState = {
    id: "rehearsal", sequenceId: "rehearsal", contactId: "rehearsal", email: "person@example.com",
    data: { first_name: "Alex", company: "Example Co", timezone: settings.default_timezone ?? "UTC", ...(o.person ?? {}) },
    currentNode: null,
  }
  for (let i = 0; i < MAX_REHEARSAL_RUNS; i++) {
    const out = await advance(en, { graph, settings }, fx)
    en = { ...en, data: out.data, currentNode: out.currentNode }
    if (out.state !== "active") return { steps, ended: out.state === "done" ? "finished" : out.state, emailsPerPerson: sends }
    if (!out.nextRunAt) return { steps, ended: "still waiting", emailsPerPerson: sends }
    // A wait for an event is polled every few minutes for real. When the pretend person never does it, jump
    // straight to the end of the longest wait instead of stepping through every poll.
    const w = out.data._wait as { until?: string; event?: keyof typeof did } | undefined
    const jumpTo = w?.event && !did[w.event] && w.until ? new Date(w.until) : out.nextRunAt
    clock = new Date(Math.max(jumpTo.getTime(), clock.getTime() + 1000))
  }
  return { steps, ended: "too long", emailsPerPerson: sends }
}
