/**
 * The shape of a sequence and the checks that make one safe to run. Browser-safe (no server imports): the
 * canvas in the admin and the runner both use it. A sequence is a graph of steps; the runner walks it per person.
 */
export type NodeType = "email" | "wait" | "if" | "split" | "set_stage" | "add_score" | "add_tag" | "notify" | "webhook" | "stop"

export interface WaitConfig {
  /** Wait this long ... */
  value?: number
  unit?: "minutes" | "hours" | "days"
  /** ... then until this hour of the day in the person's time zone (0 to 23). */
  until_hour?: number
  /** Or until this happens to the last email (checked as time passes), with a longest wait. */
  until_event?: "opened" | "clicked" | "replied"
  timeout_value?: number
  timeout_unit?: "minutes" | "hours" | "days"
}

export type Condition =
  | { kind: "field"; field: string; op: "eq" | "neq" | "in" | "contains" | "empty" | "not_empty"; value?: string }
  | { kind: "message"; event: "opened" | "clicked" | "replied" }

export interface SequenceNode {
  id: string
  type: NodeType
  position?: { x: number; y: number }
  config: {
    template_id?: string
    subject?: string
    /** The body in Outflow's light Markdown (see lib/render.ts). */
    body?: string
    /** Send as a reply in the same thread as the previous email ("Re: " subject, In-Reply-To). */
    same_thread?: boolean
    wait?: WaitConfig
    condition?: Condition
    percent_a?: number
    stage?: string
    points?: number
    tag?: string
    message?: string
    url?: string
  }
}

export interface SequenceEdge {
  id?: string
  from: string
  to: string
  /** "yes" or "no" out of an if; "a" or "b" out of a split. Nothing for an ordinary step. */
  label?: "yes" | "no" | "a" | "b"
}

export interface SequenceGraph {
  nodes: SequenceNode[]
  edges: SequenceEdge[]
}

export interface SequenceSettings {
  /** The most emails this sequence sends in a day, across everyone in it. */
  daily_cap?: number
  send_from_hour?: number
  send_to_hour?: number
  skip_weekends?: boolean
  stop_on_reply?: boolean
  /** Used when the person's time zone is not known. */
  default_timezone?: string
}

export const NODE_LABEL: Record<NodeType, string> = {
  email: "Send email", wait: "Wait", if: "If / else", split: "Split test", set_stage: "Change stage",
  add_score: "Add score", add_tag: "Add tag", notify: "Alert me", webhook: "Call a webhook", stop: "Stop",
}

export const STAGES = ["subscriber", "lead", "marketing_qualified", "sales_qualified", "opportunity", "customer"] as const

export const STAGE_LABEL: Record<string, string> = {
  subscriber: "Subscriber", lead: "Lead", marketing_qualified: "Marketing qualified", sales_qualified: "Sales qualified",
  opportunity: "Opportunity", customer: "Customer",
}

/** Steps that send something to the person: these obey the daily cap, the sending hours and the do-not-contact list. */
export const SENDING: NodeType[] = ["email"]

const outgoing = (g: SequenceGraph, id: string) => g.edges.filter((e) => e.from === id)

/** The step a person starts at: the one nothing leads to. */
export function startNode(g: SequenceGraph): SequenceNode | null {
  const targets = new Set(g.edges.map((e) => e.to))
  return g.nodes.find((n) => !targets.has(n.id)) ?? null
}

export function nextNode(g: SequenceGraph, from: string, label?: SequenceEdge["label"]): SequenceNode | null {
  const edges = outgoing(g, from)
  const e = label ? edges.find((x) => x.label === label) : edges.find((x) => !x.label) ?? edges[0]
  return e ? (g.nodes.find((n) => n.id === e.to) ?? null) : null
}

/** A graph from loosely typed JSON (a saved row, a request body): unknown step types and broken shapes are dropped. */
export function coerceGraph(raw: unknown): SequenceGraph {
  const r = (raw ?? {}) as { nodes?: unknown; edges?: unknown }
  const types = Object.keys(NODE_LABEL)
  const nodes = (Array.isArray(r.nodes) ? r.nodes : [])
    .filter((n): n is SequenceNode => !!n && typeof n === "object" && typeof (n as SequenceNode).id === "string" && types.includes((n as SequenceNode).type))
    .slice(0, 200)
    .map((n) => ({ id: n.id.slice(0, 64), type: n.type, config: n.config && typeof n.config === "object" ? n.config : {}, ...(n.position ? { position: { x: Number(n.position.x) || 0, y: Number(n.position.y) || 0 } } : {}) }))
  const edges = (Array.isArray(r.edges) ? r.edges : [])
    .filter((e): e is SequenceEdge => !!e && typeof (e as SequenceEdge).from === "string" && typeof (e as SequenceEdge).to === "string")
    .slice(0, 400)
    .map((e) => ({ ...(e.id ? { id: String(e.id).slice(0, 80) } : {}), from: e.from, to: e.to, ...(["yes", "no", "a", "b"].includes(e.label ?? "") ? { label: e.label } : {}) }))
  return { nodes, edges }
}

/** What is wrong with a sequence, in words for the admin. An empty list means it can be switched on. */
export function validateGraph(g: SequenceGraph): string[] {
  const errors: string[] = []
  if (!g.nodes.length) return ["Add at least one step."]
  const ids = new Set(g.nodes.map((n) => n.id))
  if (ids.size !== g.nodes.length) errors.push("Two steps share the same id.")
  for (const e of g.edges) {
    if (!ids.has(e.from) || !ids.has(e.to)) errors.push("A connection points at a step that is not there.")
    if (e.from === e.to) errors.push("A step cannot lead to itself.")
  }
  const targets = new Set(g.edges.map((e) => e.to))
  const starts = g.nodes.filter((n) => !targets.has(n.id))
  if (starts.length === 0) errors.push("The steps form a loop with no start.")
  if (starts.length > 1) errors.push("More than one step has nothing leading to it. Join them or remove the extra one.")
  const first = starts.length === 1 ? starts[0] : null
  if (first?.type === "email" && first.config.same_thread && !first.config.template_id && !first.config.subject?.trim()) errors.push("The first email cannot be a reply in the same thread: there is nothing to reply to yet. Give it a subject.")
  // No loops: a person could be stuck receiving email forever.
  const state = new Map<string, number>()
  const visit = (id: string): boolean => {
    if (state.get(id) === 1) return true
    if (state.get(id) === 2) return false
    state.set(id, 1)
    for (const e of outgoing(g, id)) if (ids.has(e.to) && visit(e.to)) return true
    state.set(id, 2)
    return false
  }
  if (g.nodes.some((n) => visit(n.id))) errors.push("Steps must not loop back: a person would go round forever.")
  for (const n of g.nodes) {
    const label = `"${NODE_LABEL[n.type]}"`
    const out = outgoing(g, n.id)
    const c = n.config
    if (n.type === "email" && !c.template_id && !(c.subject?.trim() || c.same_thread) ) errors.push(`${label} needs a template, or a subject and a body.`)
    if (n.type === "email" && !c.template_id && !c.body?.trim()) errors.push(`${label} needs a template, or a subject and a body.`)
    if (n.type === "wait") {
      const w = c.wait
      if (!w || (!w.value && w.until_hour === undefined && !w.until_event)) errors.push(`${label} needs a time or an event to wait for.`)
      if (w?.until_event && !w.timeout_value) errors.push(`${label} waiting for an event needs a longest wait, so nobody waits forever.`)
      if (w?.until_hour !== undefined && (w.until_hour < 0 || w.until_hour > 23)) errors.push(`${label}: the hour must be between 0 and 23.`)
    }
    if (n.type === "if") {
      if (!c.condition) errors.push(`${label} needs a condition.`)
      if (!out.some((e) => e.label === "yes") || !out.some((e) => e.label === "no")) errors.push(`${label} needs both a Yes and a No connection.`)
    }
    if (n.type === "split") {
      const p = c.percent_a
      if (p === undefined || p <= 0 || p >= 100) errors.push(`${label} needs a share for A between 1 and 99.`)
      if (!out.some((e) => e.label === "a") || !out.some((e) => e.label === "b")) errors.push(`${label} needs both an A and a B connection.`)
    }
    if (n.type === "set_stage" && !(STAGES as readonly string[]).includes(c.stage ?? "")) errors.push(`${label} needs a stage.`)
    if (n.type === "add_score" && !c.points) errors.push(`${label} needs the points to add or take away.`)
    if (n.type === "add_tag" && !c.tag?.trim()) errors.push(`${label} needs a tag.`)
    if (n.type === "notify" && !c.message?.trim()) errors.push(`${label} needs the message.`)
    if (n.type === "webhook" && !/^https:\/\//i.test(c.url ?? "")) errors.push(`${label} needs an https address.`)
    if (n.type === "stop" && out.length) errors.push(`${label} must be the end: nothing can follow it.`)
    if (n.type !== "if" && n.type !== "split" && out.length > 1) errors.push(`${label} can lead to only one next step.`)
  }
  return [...new Set(errors)]
}

/** The template ids a sequence uses, for "where is this template used" and for deleting safely. */
export function templateIds(g: SequenceGraph): string[] {
  return [...new Set(g.nodes.map((n) => n.config.template_id).filter((x): x is string => !!x))]
}
