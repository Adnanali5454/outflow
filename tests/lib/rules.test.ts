import { describe, expect, it } from "vitest"
import { clampScore, firedRules, higherStage, isMachineOpen, isScannerClick, isStopRequest, type ScoreRule } from "@/lib/rules"

const rule = (over: Partial<ScoreRule>): ScoreRule => ({ id: 1, name: "r", event: "clicked", url_contains: null, points: 5, stage_to: null, once: false, max_times: null, active: true, ...over })

describe("higherStage", () => {
  it("only moves forward and ignores unknown stages", () => {
    expect(higherStage("lead", "opportunity")).toBe("opportunity")
    expect(higherStage("customer", "lead")).toBeNull()
    expect(higherStage(null, "lead")).toBe("lead")
    expect(higherStage("lead", "vip")).toBeNull()
    expect(higherStage("lead", "lead")).toBeNull()
  })
})

describe("machine opens and scanner clicks", () => {
  it("treats instant, proxy and Apple-range opens as machines", () => {
    expect(isMachineOpen({ msSinceSent: 500 })).toBe(true)
    expect(isMachineOpen({ ua: "Mozilla/5.0 (via ggpht.com GoogleImageProxy)", msSinceSent: 60_000 })).toBe(true)
    expect(isMachineOpen({ ip: "17.58.1.2", msSinceSent: 60_000 })).toBe(true)
    expect(isMachineOpen({ ua: "Mozilla/5.0 (Macintosh)", ip: "203.0.113.5", msSinceSent: 60_000 })).toBe(false)
  })
  it("treats security scanners and instant clicks as machines unless a person already opened", () => {
    expect(isScannerClick({ ua: "Mimecast", msSinceSent: 99_000 })).toBe(true)
    expect(isScannerClick({ msSinceSent: 1000 })).toBe(true)
    expect(isScannerClick({ msSinceSent: 1000, alreadyOpenedByHuman: true })).toBe(false)
    expect(isScannerClick({ ua: "Mozilla/5.0", msSinceSent: 99_000 })).toBe(false)
  })
})

describe("firedRules", () => {
  it("matches event, url and limits", () => {
    const rules = [rule({ id: 1 }), rule({ id: 2, url_contains: "pricing" }), rule({ id: 3, once: true }), rule({ id: 4, max_times: 2 }), rule({ id: 5, active: false }), rule({ id: 6, event: "opened" })]
    const ids = (r: ReturnType<typeof firedRules>) => r.map((f) => f.rule.id)
    expect(ids(firedRules(rules, { type: "clicked", url: "https://example.com/PRICING" }, {}))).toEqual([1, 2, 3, 4])
    expect(ids(firedRules(rules, { type: "clicked", url: "https://example.com/blog" }, { 3: 1, 4: 2 }))).toEqual([1])
  })
  it("clamps scores to 0..100", () => {
    expect(clampScore(-5)).toBe(0)
    expect(clampScore(140)).toBe(100)
    expect(clampScore(42.6)).toBe(43)
  })
})

describe("isStopRequest", () => {
  it("recognises requests to stop, as whole words", () => {
    for (const t of ["STOP", "unsubscribe.", "Remove me", "please stop emailing me", "remove me from your list"]) expect(isStopRequest(t)).toBe(true)
    for (const t of ["unstoppable growth", "When does the event end, and can I bring a friend?", "Let's not stop here"]) expect(isStopRequest(t)).toBe(false)
  })
})
