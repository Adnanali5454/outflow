import { describe, expect, it } from "vitest"
import { emailDomain, normalizeDomain, normalizeEmail } from "@/lib/addr"
import { signToken, verifyToken } from "@/lib/tokens"
import { dailyCap, mailboxVerdict, workspaceVerdict } from "@/lib/warmup"
import { cleanTags, fieldKey, mapHeaders, mergeData, rowToContact } from "@/lib/contact-fields"
import { assertPublicUrl, isPrivateAddress } from "@/lib/url-guard"

describe("addresses", () => {
  it("normalises emails and domains", () => {
    expect(normalizeEmail("  Ana@Example.COM ")).toBe("ana@example.com")
    expect(normalizeEmail("not-an-email")).toBeNull()
    expect(normalizeEmail("a@b")).toBeNull()
    expect(emailDomain("x@Sub.Example.com")).toBe("sub.example.com")
    expect(normalizeDomain("@www.Example.com")).toBe("example.com")
    expect(normalizeDomain("localhost")).toBeNull()
  })
})

describe("tokens", () => {
  const id = "123e4567-e89b-12d3-a456-426614174000"
  it("round-trips each kind", () => {
    expect(verifyToken(signToken({ kind: "o", messageId: id }, "s3cret"), "s3cret")).toEqual({ kind: "o", messageId: id })
    expect(verifyToken(signToken({ kind: "c", messageId: id, idx: 4 }, "s3cret"), "s3cret")).toEqual({ kind: "c", messageId: id, idx: 4 })
    expect(verifyToken(signToken({ kind: "u", messageId: id }, "s3cret"), "s3cret")).toEqual({ kind: "u", messageId: id })
  })
  it("rejects tampering, another key and junk", () => {
    const t = signToken({ kind: "c", messageId: id, idx: 1 }, "s3cret")
    expect(verifyToken(t, "other")).toBeNull()
    expect(verifyToken(t.replace(".1.", ".2."), "s3cret")).toBeNull()
    expect(verifyToken("u" + t.slice(1), "s3cret")).toBeNull()
    expect(verifyToken("garbage", "s3cret")).toBeNull()
    expect(verifyToken(t, "")).toBeNull()
    expect(() => signToken({ kind: "o", messageId: "nope" }, "s3cret")).toThrow()
    expect(() => signToken({ kind: "o", messageId: id }, "")).toThrow()
  })
})

describe("warm-up and health", () => {
  const start = new Date("2026-12-01T00:00:00Z")
  const day = (n: number) => new Date(start.getTime() + n * 86_400_000)
  it("ramps up over three weeks and never exceeds the set limit", () => {
    expect(dailyCap({ startedAt: start, dailyLimit: 50, warmup: true }, day(0))).toBe(20)
    expect(dailyCap({ startedAt: start, dailyLimit: 50, warmup: true }, day(7))).toBe(30)
    expect(dailyCap({ startedAt: start, dailyLimit: 50, warmup: true }, day(14))).toBe(45)
    expect(dailyCap({ startedAt: start, dailyLimit: 50, warmup: true }, day(30))).toBe(50)
    expect(dailyCap({ startedAt: start, dailyLimit: 10, warmup: true }, day(0))).toBe(10)
    expect(dailyCap({ startedAt: start, dailyLimit: 80, warmup: false }, day(0))).toBe(80)
  })
  it("pauses a mailbox on a complaint or a bounce rate of 2% over enough sends", () => {
    expect(mailboxVerdict({ sent: 10, bounced: 0, complaints: 1 }).pause).toBe(true)
    expect(mailboxVerdict({ sent: 24, bounced: 5, complaints: 0 }).pause).toBe(false)
    expect(mailboxVerdict({ sent: 50, bounced: 1, complaints: 0 }).pause).toBe(true)
    expect(mailboxVerdict({ sent: 100, bounced: 1, complaints: 0 }).pause).toBe(false)
  })
  it("pauses the workspace above 4%", () => {
    expect(workspaceVerdict({ sent: 100, bounced: 4, complaints: 0 }).pause).toBe(false)
    expect(workspaceVerdict({ sent: 100, bounced: 5, complaints: 0 }).pause).toBe(true)
    expect(workspaceVerdict({ sent: 10, bounced: 5, complaints: 0 }).pause).toBe(false)
  })
})

describe("contact fields", () => {
  it("maps CSV headers, keeps unknown ones as custom fields and skips duplicates", () => {
    expect(mapHeaders(["E-mail Address", "First Name", "Company Name", "Industry", "email", "???"])).toEqual([
      { to: "email" }, { to: "first_name" }, { to: "company" }, { to: "field", key: "industry" }, { to: "skip" }, { to: "skip" },
    ])
    expect(fieldKey("Deal Size ($)")).toBe("deal_size")
    expect(fieldKey("123")).toBeNull()
  })
  it("turns a row into a contact, splitting a full name", () => {
    const map = mapHeaders(["Name", "Email", "Tags", "Plan"])
    expect(rowToContact(["Ana Maria Silva", "ana@example.com", "VIP; Q1 list", "pro"], map)).toEqual({ email: "ana@example.com", first_name: "Ana", last_name: "Maria Silva", tags: ["vip", "q1-list"], fields: { plan: "pro" } })
  })
  it("cleans tags", () => {
    expect(cleanTags("A, a, b c,,!!")).toEqual(["a", "b-c"])
  })
  it("builds merge data with built-ins winning over custom fields", () => {
    const d = mergeData({ email: "a@example.com", first_name: "Ana", last_name: "Silva", company: "Acme", title: "", website: "", timezone: null, country: "", fields: { plan: "pro", Company: "evil", nested: { x: 1 } } })
    expect(d.full_name).toBe("Ana Silva")
    expect(d.company).toBe("Acme")
    expect(d.plan).toBe("pro")
    expect(d.nested).toBeUndefined()
  })
})

describe("url guard", () => {
  it("knows private addresses, including IPv4-mapped IPv6 in hex", () => {
    for (const ip of ["10.0.0.1", "127.0.0.1", "169.254.169.254", "172.20.1.1", "192.168.1.1", "100.64.0.1", "::1", "fd00::1", "fe80::1", "::ffff:127.0.0.1", "::ffff:7f00:1"]) expect(isPrivateAddress(ip)).toBe(true)
    for (const ip of ["8.8.8.8", "203.0.113.9", "2606:4700::1111"]) expect(isPrivateAddress(ip)).toBe(false)
  })
  it("refuses private, credentialed and non-http URLs", async () => {
    await expect(assertPublicUrl("http://127.0.0.1/x")).rejects.toThrow()
    await expect(assertPublicUrl("http://[::ffff:127.0.0.1]/x")).rejects.toThrow()
    await expect(assertPublicUrl("http://localhost:3000")).rejects.toThrow()
    await expect(assertPublicUrl("https://user:pw@8.8.8.8/")).rejects.toThrow()
    await expect(assertPublicUrl("ftp://8.8.8.8/")).rejects.toThrow()
    await expect(assertPublicUrl("not a url")).rejects.toThrow()
    await expect(assertPublicUrl("https://8.8.8.8/hook")).resolves.toBeInstanceOf(URL)
  })
})
