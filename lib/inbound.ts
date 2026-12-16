/**
 * What an email that arrives in a sending mailbox is: a person's reply, an automatic reply (out of office),
 * a bounce notice, a spam complaint from a feedback loop, or a request to stop. Pure, so it is tested with plain objects. The mailbox reader
 * (lib/imap-poll.ts) parses the mail and asks this.
 */
import { isStopRequest } from "@/lib/rules"

export type InboundKind = "reply" | "auto_reply" | "bounce" | "complaint" | "stop"

export interface InboundMail {
  from: string
  subject: string
  text: string
  /** Lower-cased header name to value. */
  headers: Record<string, string>
}

const BOUNCE_SENDER = /^(mailer-daemon|postmaster|mail delivery (sub)?system|no-?reply@.*(google|outlook|microsoft|zoho))/i
const BOUNCE_SUBJECT = /undeliver|delivery (status )?(notification|failure|failed)|returned mail|mail delivery failed|failure notice|could not be delivered|address not found|message not delivered/i
const AUTO_SUBJECT = /^(automatic reply|auto(matic)?[ -]?reply|autoreply|out of (the )?office|away from (the )?office|on (annual )?leave|vacation reply)\b/i

export function classifyInbound(m: InboundMail): InboundKind {
  const from = m.from.toLowerCase()
  const h = m.headers
  // A spam complaint forwarded by a mailbox provider's feedback loop (ARF, RFC 5965).
  if (/report-type\s*=\s*"?feedback-report/i.test(h["content-type"] ?? "") || /^feedback-type:\s*abuse/im.test(m.text)) return "complaint"
  if (BOUNCE_SENDER.test(from) || /^mailer-daemon@|^postmaster@/.test(from) || BOUNCE_SUBJECT.test(m.subject) || /multipart\/report/i.test(h["content-type"] ?? "") && /delivery-status/i.test(h["content-type"] ?? "")) return "bounce"
  const auto = (h["auto-submitted"] ?? "").toLowerCase()
  if ((auto && auto !== "no") || /^(bulk|auto_reply|junk)$/i.test(h["precedence"] ?? "") || h["x-autoreply"] || h["x-autorespond"] || AUTO_SUBJECT.test(m.subject.trim())) return "auto_reply"
  if (isStopRequest(replyBody(m.text).slice(0, 400)) || isStopRequest(m.subject.replace(/^re:\s*/i, ""))) return "stop"
  return "reply"
}

/** The address a bounce is about, from the notice's body ("Final-Recipient: rfc822; name@x.com", or the first address after "to" or "for"). */
export function bounceRecipient(text: string): string | null {
  const final = text.match(/(?:final-recipient|original-recipient|original-rcpt-to):\s*(?:rfc822;)?\s*<?([^\s<>;]+@[^\s<>;]+)>?/i)
  if (final) return final[1].toLowerCase()
  const hit = text.match(/(?:to|for|recipient|address)[:\s]+<?([a-z0-9._%+'-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,})>?/i)
  return hit ? hit[1].toLowerCase() : null
}

/** Permanent failures (the address does not exist) end sending to it; temporary ones (mailbox full) do not. */
export function isHardBounce(text: string): boolean {
  if (/(?:^|\s)(?:status|diagnostic-code):[^\n]*\b5\.\d\.\d\b/i.test(text) || /\b55[0-4]\b[ -]/.test(text) || /user unknown|no such user|does not exist|address rejected|mailbox unavailable|recipient (address )?rejected|invalid (recipient|address)/i.test(text)) return true
  if (/\b4\.\d\.\d\b|mailbox (is )?full|over quota|temporar|try again later/i.test(text)) return false
  return true // an unexplained bounce is treated as final: continuing to send to it hurts the sender's reputation
}

/** The part of a reply the person wrote: everything above the quoted original and the signature separator. */
export function replyBody(text: string): string {
  const lines = text.replace(/\r\n/g, "\n").split("\n")
  const out: string[] = []
  for (const line of lines) {
    if (/^>/.test(line)) break
    if (/^on .{5,120} wrote:\s*$/i.test(line.trim()) || /^-{2,}\s*(original message|forwarded message)/i.test(line.trim()) || /^from:\s.+@/i.test(line.trim()) && out.length > 0) break
    if (/^--\s*$/.test(line)) break
    out.push(line)
  }
  return out.join("\n").trim() || text.trim().slice(0, 2000)
}

export type ReplyIntent = "interested" | "not_now" | "not_interested" | "wrong_person" | "question" | "other"

export const INTENT_LABEL: Record<ReplyIntent, string> = {
  interested: "Interested",
  not_now: "Not now",
  not_interested: "Not interested",
  wrong_person: "Wrong person",
  question: "Has a question",
  other: "Reply",
}

const WRONG_PERSON = /(wrong (person|contact|address)|not the right (person|contact)|no longer (work|with|at)|left (the )?(company|organi[sz]ation)|not (my|the) (area|department|responsibility)|you should (speak|talk|write|reach out) to|please (contact|reach out to|write to) [a-z]+ (at|on|\w+@))/i
const NOT_NOW = /(not (right )?now|at the moment|at this time|right now|maybe later|some other time|next (quarter|year|month)|check back|circle back|reach out (again )?(in|after)|get back to (you|me) (in|after|later)|busy (right now|this)|call me (in|after|next))/i
const NOT_INTERESTED = /(not interested|no,? thanks?|no thank you|don'?t need|do not need|no need|already (have|use|work with)|we'?re (all )?set|not looking|not a (fit|priority)|pass on this|please don'?t)/i
const INTERESTED = /(interested|sounds (good|great|interesting)|let'?s (talk|chat|connect|schedule|set up|catch up)|send (me )?(more|some|the|your)?\s?(details|info|information|pricing|proposal|deck|brochure)|tell me more|call me|give me a call|when (can|are you|could)|i('| a)?m available|happy to (talk|chat|connect|meet)|would love|keen to|pricing|how much|what.?s the (price|cost)|demo|book a (call|time|slot))/i

/** What a person's reply means, from their own words. Pure and rule-based: the same text always gives the same label. */
export function replyIntent(text: string): ReplyIntent {
  const t = replyBody(text).slice(0, 700)
  if (!t.trim()) return "other"
  if (WRONG_PERSON.test(t)) return "wrong_person"
  if (NOT_NOW.test(t)) return "not_now"
  if (NOT_INTERESTED.test(t)) return "not_interested"
  if (INTERESTED.test(t)) return "interested"
  if (t.includes("?")) return "question"
  return "other"
}
