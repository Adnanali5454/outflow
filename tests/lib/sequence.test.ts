import { describe, expect, it } from "vitest"
import { coerceGraph, nextNode, startNode, templateIds, validateGraph, type SequenceGraph, type SequenceNode } from "@/lib/sequence/graph"
import { addDuration, isInWindow, isTimeZone, localParts, nextAtHour, nextWindowStart, splitBucket, timezoneFor } from "@/lib/sequence/schedule"
import { advance, evaluate, MAX_ATTEMPTS, type Effects, type EnrollmentState, type SendResult } from "@/lib/sequence/engine"
import { dryRun } from "@/lib/sequence/dryrun"
import { STARTERS } from "@/lib/sequence/starters"

const email = (id: string, extra: Partial<SequenceNode["config"]> = {}): SequenceNode => ({ id, type: "email", config: { subject: "Hi", body: "Hello", ...extra } })

describe("graph", () => {
  const g: SequenceGraph = { nodes: [email("a"), { id: "i", type: "if", config: { condition: { kind: "message", event: "opened" } } }, email("y"), email("n")], edges: [{ from: "a", to: "i" }, { from: "i", to: "y", label: "yes" }, { from: "i", to: "n", label: "no" }] }
  it("finds the start and follows labels", () => {
    expect(startNode(g)?.id).toBe("a")
    expect(nextNode(g, "i", "yes")?.id).toBe("y")
    expect(nextNode(g, "i", "no")?.id).toBe("n")
    expect(nextNode(g, "y")).toBeNull()
    expect(validateGraph(g)).toEqual([])
  })
  it("catches loops, missing branches, two starts and broken steps", () => {
    expect(validateGraph({ nodes: [], edges: [] })).toEqual(["Add at least one step."])
    expect(validateGraph({ nodes: [email("a"), email("b")], edges: [{ from: "a", to: "b" }, { from: "b", to: "a" }] }).join(" ")).toMatch(/loop/)
    expect(validateGraph({ nodes: [email("a"), email("b")], edges: [] }).join(" ")).toMatch(/More than one step/)
    expect(validateGraph({ nodes: [email("a"), { id: "i", type: "if", config: { condition: { kind: "message", event: "opened" } } }, email("y")], edges: [{ from: "a", to: "i" }, { from: "i", to: "y", label: "yes" }] }).join(" ")).toMatch(/Yes and a No/)
    expect(validateGraph({ nodes: [{ id: "w", type: "wait", config: { wait: { until_event: "opened" } } }], edges: [] }).join(" ")).toMatch(/longest wait/)
    expect(validateGraph({ nodes: [{ id: "h", type: "webhook", config: { url: "http://example.com" } }], edges: [] }).join(" ")).toMatch(/https/)
    expect(validateGraph({ nodes: [{ id: "s", type: "stop", config: {} }, email("b")], edges: [{ from: "s", to: "b" }] }).join(" ")).toMatch(/must be the end/)
    expect(validateGraph({ nodes: [email("a", { subject: "", same_thread: true })], edges: [] }).join(" ")).toMatch(/nothing to reply to/)
    expect(validateGraph({ nodes: [email("a", { body: "" })], edges: [] }).join(" ")).toMatch(/needs a template/)
  })
  it("coerces loose JSON and lists templates", () => {
    const c = coerceGraph({ nodes: [{ id: "a", type: "email", config: { template_id: "t1" } }, { id: "x", type: "hack" }, null], edges: [{ from: "a", to: "b", label: "maybe" }, { from: 1 }] })
    expect(c.nodes.map((n) => n.id)).toEqual(["a"])
    expect(c.edges).toEqual([{ from: "a", to: "b" }])
    expect(templateIds(c)).toEqual(["t1"])
    expect(coerceGraph(null)).toEqual({ nodes: [], edges: [] })
  })
  it("ships starters that validate", () => {
    for (const s of STARTERS) expect(validateGraph(s.graph), s.key).toEqual([])
  })
})

describe("schedule", () => {
  it("resolves time zones from the person, the country, the fallback, then UTC", () => {
    expect(isTimeZone("Asia/Kolkata")).toBe(true)
    expect(isTimeZone("Mars/Base")).toBe(false)
    expect(timezoneFor({ timezone: "Europe/Paris" })).toBe("Europe/Paris")
    expect(timezoneFor({ timezone: "nope", country: "India" })).toBe("Asia/Kolkata")
    expect(timezoneFor({}, "Asia/Tokyo")).toBe("Asia/Tokyo")
    expect(timezoneFor({}, "bad")).toBe("UTC")
  })
  const w = { fromHour: 9, toHour: 17, skipWeekends: true, tz: "Asia/Kolkata" }
  it("knows the sending window in the person's own time", () => {
    // Wed 16 Dec 2026, 04:00 UTC = 09:30 IST
    expect(isInWindow(new Date("2026-12-16T04:00:00Z"), w)).toBe(true)
    expect(isInWindow(new Date("2026-12-16T12:00:00Z"), w)).toBe(false) // 17:30 IST
    expect(isInWindow(new Date("2026-12-19T05:00:00Z"), w)).toBe(false) // Saturday
    expect(isInWindow(new Date("2026-12-19T05:00:00Z"), { ...w, skipWeekends: false })).toBe(true)
  })
  it("finds the next window start, skipping the weekend", () => {
    const fri = new Date("2026-12-18T12:00:00Z") // Fri 17:30 IST
    const next = nextWindowStart(fri, w)
    const l = localParts(next, w.tz)
    expect(l.weekday).toBe(1)
    expect(l.hour).toBe(9)
    const inside = new Date("2026-12-16T05:00:00Z")
    expect(nextWindowStart(inside, w)).toBe(inside)
  })
  it("adds durations and finds the next hour on the clock", () => {
    expect(addDuration(new Date("2026-12-16T00:00:00Z"), 3, "days").toISOString()).toBe("2026-12-19T00:00:00.000Z")
    expect(addDuration(new Date("2026-12-16T00:00:00Z"), -5, "hours").toISOString()).toBe("2026-12-16T00:00:00.000Z")
    expect(nextAtHour(new Date("2026-12-16T05:00:00Z"), 10, "UTC").toISOString()).toBe("2026-12-16T10:00:00.000Z")
    expect(nextAtHour(new Date("2026-12-16T10:00:00Z"), 10, "UTC").toISOString()).toBe("2026-12-17T10:00:00.000Z")
  })
  it("splits people stably and roughly evenly", () => {
    expect(splitBucket("abc")).toBe(splitBucket("abc"))
    let a = 0
    for (let i = 0; i < 2000; i++) if (splitBucket(`id-${i}`) < 50) a++
    expect(a).toBeGreaterThan(850)
    expect(a).toBeLessThan(1150)
  })
})

describe("evaluate", () => {
  const s = { opened: true, clicked: false, replied: false }
  it("checks fields and message events", () => {
    expect(evaluate({ kind: "field", field: "country", op: "eq", value: "india" }, { country: "India" }, s)).toBe(true)
    expect(evaluate({ kind: "field", field: "country", op: "in", value: "Nepal, India" }, { country: "india" }, s)).toBe(true)
    expect(evaluate({ kind: "field", field: "title", op: "contains", value: "" }, { title: "CEO" }, s)).toBe(false)
    expect(evaluate({ kind: "field", field: "title", op: "empty" }, {}, s)).toBe(true)
    expect(evaluate({ kind: "field", field: "title", op: "neq", value: "x" }, { title: "x" }, s)).toBe(false)
    expect(evaluate({ kind: "message", event: "opened" }, {}, s)).toBe(true)
    expect(evaluate({ kind: "message", event: "clicked" }, {}, s)).toBe(false)
  })
})

function fakes(start: string, results: SendResult[] = [], opts: { sentToday?: number; stats?: { opened: boolean; clicked: boolean; replied: boolean } } = {}) {
  let clock = new Date(start)
  const log: string[] = []
  let n = 0
  const fx: Effects = {
    now: () => clock,
    async send(_en, node) { const r = results.shift() ?? { ok: true, messageId: `m${++n}` }; log.push(`send:${node.id}:${r.ok ? "ok" : r.reason}`); return r },
    sentToday: async () => opts.sentToday ?? 0,
    stats: async () => opts.stats ?? { opened: false, clicked: false, replied: false },
    setStage: async (_e, s) => void log.push(`stage:${s}`),
    addScore: async (_e, p) => void log.push(`score:${p}`),
    addTag: async (_e, t) => void log.push(`tag:${t}`),
    notify: async () => { log.push("notify"); throw new Error("alert channel down") },
    webhook: async () => void log.push("webhook"),
  }
  return { fx, log, set: (iso: string) => { clock = new Date(iso) } }
}
const person = (data: Record<string, unknown> = {}): EnrollmentState => ({ id: "en-1", sequenceId: "s1", contactId: "c1", email: "ana@example.com", data: { timezone: "UTC", ...data }, currentNode: null })
const settings = { send_from_hour: 9, send_to_hour: 17, skip_weekends: true, daily_cap: 10 }

describe("advance", () => {
  const line: SequenceGraph = {
    nodes: [email("e1"), { id: "t", type: "add_tag", config: { tag: "contacted" } }, { id: "n", type: "notify", config: { message: "x" } }, { id: "w", type: "wait", config: { wait: { value: 2, unit: "days" } } }, email("e2"), { id: "st", type: "set_stage", config: { stage: "lead" } }],
    edges: [{ from: "e1", to: "t" }, { from: "t", to: "n" }, { from: "n", to: "w" }, { from: "w", to: "e2" }, { from: "e2", to: "st" }],
  }
  it("sends, runs instant steps, survives a failing alert and stops at a wait", async () => {
    const f = fakes("2026-12-16T10:00:00Z")
    const out = await advance(person(), { graph: line, settings }, f.fx)
    expect(f.log).toEqual(["send:e1:ok", "tag:contacted", "notify"])
    expect(out.state).toBe("active")
    expect(out.currentNode).toBe("w")
    expect(out.nextRunAt?.toISOString()).toBe("2026-12-18T10:00:00.000Z")
    expect(out.data._last_message_id).toBe("m1")
    f.set("2026-12-18T10:00:00Z")
    const out2 = await advance({ ...person(), data: out.data, currentNode: out.currentNode }, { graph: line, settings }, f.fx)
    expect(f.log.slice(3)).toEqual(["send:e2:ok", "stage:lead"])
    expect(out2.state).toBe("done")
    expect(out2.data._wait).toBeUndefined()
  })
  it("waits for the sending window and for tomorrow when the cap is reached", async () => {
    const early = fakes("2026-12-16T06:00:00Z")
    const a = await advance(person(), { graph: line, settings }, early.fx)
    expect(early.log).toEqual([])
    expect(a.nextRunAt?.toISOString()).toBe("2026-12-16T09:00:00.000Z")
    const capped = fakes("2026-12-16T10:00:00Z", [], { sentToday: 10 })
    const b = await advance(person(), { graph: line, settings }, capped.fx)
    expect(capped.log).toEqual([])
    expect(b.nextRunAt?.toISOString()).toBe("2026-12-17T09:00:00.000Z")
  })
  it("stops on suppression, fails on a bad address, and retries errors up to the limit", async () => {
    const s = await advance(person(), { graph: line, settings }, fakes("2026-12-16T10:00:00Z", [{ ok: false, reason: "suppressed", detail: "unsubscribed" }]).fx)
    expect(s).toMatchObject({ state: "stopped", reason: "suppressed: unsubscribed" })
    const bad = await advance(person(), { graph: line, settings }, fakes("2026-12-16T10:00:00Z", [{ ok: false, reason: "invalid_address" }]).fx)
    expect(bad.state).toBe("failed")
    let en = person()
    let out
    for (let i = 1; i <= MAX_ATTEMPTS; i++) {
      out = await advance(en, { graph: line, settings }, fakes("2026-12-16T10:00:00Z", [{ ok: false, reason: "error", detail: "smtp 421" }]).fx)
      en = { ...en, data: out.data, currentNode: out.currentNode }
      if (i < MAX_ATTEMPTS) expect(out.state).toBe("active")
    }
    expect(out!.state).toBe("failed")
    expect(out!.reason).toBe("error: smtp 421")
  })
  it("moves on when a send is skipped and backs off when rate limited or with no mailbox", async () => {
    const skip = fakes("2026-12-16T10:00:00Z", [{ ok: false, reason: "skipped" }])
    const a = await advance(person(), { graph: line, settings }, skip.fx)
    expect(a.currentNode).toBe("w")
    const rl = await advance(person(), { graph: line, settings }, fakes("2026-12-16T10:00:00Z", [{ ok: false, reason: "rate_limited" }]).fx)
    expect(rl.nextRunAt?.toISOString()).toBe("2026-12-16T10:03:00.000Z")
    const nm = await advance(person(), { graph: line, settings }, fakes("2026-12-16T10:00:00Z", [{ ok: false, reason: "no_mailbox" }]).fx)
    expect(nm.nextRunAt?.toISOString()).toBe("2026-12-16T10:30:00.000Z")
  })
  it("polls an event wait, then moves on when the event happens or the wait runs out", async () => {
    const g: SequenceGraph = { nodes: [{ id: "w", type: "wait", config: { wait: { until_event: "clicked", timeout_value: 1, timeout_unit: "days" } } }, { id: "t", type: "add_tag", config: { tag: "clicked" } }], edges: [{ from: "w", to: "t" }] }
    const f = fakes("2026-12-16T10:00:00Z")
    const a = await advance(person(), { graph: g, settings }, f.fx)
    expect(a.nextRunAt?.toISOString()).toBe("2026-12-16T10:15:00.000Z")
    const clicked = fakes("2026-12-16T10:15:00Z", [], { stats: { opened: true, clicked: true, replied: false } })
    const b = await advance({ ...person(), data: a.data, currentNode: a.currentNode }, { graph: g, settings }, clicked.fx)
    expect(clicked.log).toEqual(["tag:clicked"])
    expect(b.state).toBe("done")
    const late = fakes("2026-12-17T10:00:00Z")
    const c = await advance({ ...person(), data: a.data, currentNode: a.currentNode }, { graph: g, settings }, late.fx)
    expect(c.state).toBe("done")
  })
  it("branches on a split by a stable bucket", async () => {
    const g: SequenceGraph = { nodes: [{ id: "s", type: "split", config: { percent_a: 50 } }, { id: "a", type: "add_tag", config: { tag: "A" } }, { id: "b", type: "add_tag", config: { tag: "B" } }], edges: [{ from: "s", to: "a", label: "a" }, { from: "s", to: "b", label: "b" }] }
    const f = fakes("2026-12-16T10:00:00Z")
    await advance(person(), { graph: g, settings }, f.fx)
    expect(f.log).toEqual([splitBucket("en-1") < 50 ? "tag:A" : "tag:B"])
  })
})

describe("dryRun", () => {
  const starter = STARTERS.find((s) => s.key === "three-touch")!
  it("rehearses the three-touch starter without sending", async () => {
    const r = await dryRun(starter.graph, starter.settings, { start: new Date("2026-12-16T10:00:00Z") })
    expect(r.ended).toBe("finished")
    expect(r.emailsPerPerson).toBe(3)
    const sends = r.steps.filter((s) => s.type === "email")
    expect(sends).toHaveLength(3)
    expect(new Date(sends[1].at).getTime()).toBeGreaterThan(new Date(sends[0].at).getTime() + 3 * 86_400_000 - 1)
    for (const s of sends) expect([0, 6]).not.toContain(new Date(s.at).getUTCDay())
  })
  it("takes the branch the pretend person earns", async () => {
    const click = STARTERS.find((s) => s.key === "click-branch")!
    const yes = await dryRun(click.graph, click.settings, { start: new Date("2026-12-16T10:00:00Z"), behaviour: "clicks" })
    const no = await dryRun(click.graph, click.settings, { start: new Date("2026-12-16T10:00:00Z"), behaviour: "ignores" })
    expect(yes.steps.map((s) => s.node)).toContain("e2")
    expect(no.steps.map((s) => s.node)).toContain("e3")
    expect(no.steps.map((s) => s.node)).not.toContain("e2")
  })
})
