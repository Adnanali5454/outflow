import { describe, expect, it } from "vitest"
import { bounceRecipient, classifyInbound, isHardBounce, replyBody, replyIntent } from "@/lib/inbound"

const mail = (over: Partial<Parameters<typeof classifyInbound>[0]>) => ({ from: "ana@example.com", subject: "Re: Hello", text: "Thanks!", headers: {}, ...over })

describe("classifyInbound", () => {
  it("spots bounces by sender, subject and report type", () => {
    expect(classifyInbound(mail({ from: "MAILER-DAEMON@mx.example.com" }))).toBe("bounce")
    expect(classifyInbound(mail({ subject: "Undeliverable: Hello" }))).toBe("bounce")
    expect(classifyInbound(mail({ headers: { "content-type": "multipart/report; report-type=delivery-status" } }))).toBe("bounce")
  })
  it("spots spam complaints from a feedback loop", () => {
    expect(classifyInbound(mail({ headers: { "content-type": 'multipart/report; report-type="feedback-report"' } }))).toBe("complaint")
    expect(classifyInbound(mail({ text: "Feedback-Type: abuse\nUser-Agent: x" }))).toBe("complaint")
  })
  it("spots automatic replies by header and subject", () => {
    expect(classifyInbound(mail({ headers: { "auto-submitted": "auto-replied" } }))).toBe("auto_reply")
    expect(classifyInbound(mail({ headers: { "auto-submitted": "no" } }))).toBe("reply")
    expect(classifyInbound(mail({ subject: "Out of office: back Monday" }))).toBe("auto_reply")
    expect(classifyInbound(mail({ headers: { precedence: "bulk" } }))).toBe("auto_reply")
  })
  it("spots a stop request above the quoted text only", () => {
    expect(classifyInbound(mail({ text: "unsubscribe\n\nOn Mon, 1 Dec 2026 at 10:00 Sam wrote:\n> hi" }))).toBe("stop")
    expect(classifyInbound(mail({ text: "Sounds good\n\nOn Mon, 1 Dec 2026 at 10:00 Sam wrote:\n> reply STOP to unsubscribe" }))).toBe("reply")
  })
})

describe("bounces", () => {
  it("finds the failed address", () => {
    expect(bounceRecipient("Final-Recipient: rfc822; Gone@Example.com\nStatus: 5.1.1")).toBe("gone@example.com")
    expect(bounceRecipient("Your message to <x.y@example.org> could not be delivered")).toBe("x.y@example.org")
    expect(bounceRecipient("nothing here")).toBeNull()
  })
  it("tells hard from soft bounces, treating unexplained ones as hard", () => {
    expect(isHardBounce("Status: 5.1.1 user unknown")).toBe(true)
    expect(isHardBounce("550 5.1.1 address rejected")).toBe(true)
    expect(isHardBounce("Status: 4.2.2 mailbox full")).toBe(false)
    expect(isHardBounce("Please try again later")).toBe(false)
    expect(isHardBounce("Something went wrong")).toBe(true)
  })
})

describe("replyBody and replyIntent", () => {
  it("keeps only what the person wrote", () => {
    expect(replyBody("Yes please\n--\nAna\nCEO")).toBe("Yes please")
    expect(replyBody("Sure\n> quoted")).toBe("Sure")
    expect(replyBody("Ok then\nOn Tue, 2 Dec 2026, 09:00 Sam <s@example.com> wrote:\nold")).toBe("Ok then")
  })
  it("labels intent from the person's own words", () => {
    expect(replyIntent("Sounds interesting, can you send me pricing?")).toBe("interested")
    expect(replyIntent("Not right now, maybe next quarter.")).toBe("not_now")
    expect(replyIntent("No thanks, we already use a tool for this.")).toBe("not_interested")
    expect(replyIntent("I left the company last year, you should speak to Priya.")).toBe("wrong_person")
    expect(replyIntent("Who gave you my address?")).toBe("question")
    expect(replyIntent("Noted.")).toBe("other")
    expect(replyIntent("")).toBe("other")
  })
  it("ignores words in the quoted original", () => {
    expect(replyIntent("Who is this?\n\nOn Mon, 1 Dec 2026 at 10:00 Sam wrote:\n> are you interested in a demo")).toBe("question")
  })
})
