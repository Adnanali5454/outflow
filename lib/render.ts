/**
 * Turns a template into the message that is sent. Templates are written in a light Markdown (below) so that
 * cold email looks like a person typed it, not like a newsletter. Then: blocks shown only to some people, merge
 * fields with fallbacks, links wrapped so clicks are counted, the open pixel, and the footer every email
 * carries (who sent it, a postal address, how to unsubscribe). Pure, so it is tested without a server.
 *
 * Light Markdown:
 *   a blank line starts a new paragraph; a single line break stays a line break
 *   **bold**, *italic* or _italic_
 *   [link text](https://example.com), and bare https:// addresses become links
 *   lines starting "- " or "* " make a bulleted list, "1. " a numbered one
 * Anything else, including HTML, is shown as typed (escaped), so a template can never inject markup.
 */
export type MergeData = Record<string, string | number | null | undefined>

export const escapeHtml = (s: string): string => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")

/** {{field}} or {{field|fallback}}. A field with no value and no fallback becomes nothing, never the word "undefined". */
export function mergeFields(text: string, data: MergeData, opts: { html?: boolean } = {}): string {
  return text.replace(/\{\{\s*([a-z0-9_]+)\s*(?:\|([^}]*))?\}\}/gi, (_m, name: string, fallback?: string) => {
    const v = data[name.toLowerCase()]
    const out = v !== null && v !== undefined && String(v).trim() !== "" ? String(v) : (fallback ?? "").trim()
    return opts.html ? escapeHtml(out) : out
  })
}

/** The merge fields a template uses, for the editor's "fields used" hint and for warnings about missing data. */
export function fieldsUsed(text: string): string[] {
  const out = new Set<string>()
  for (const m of text.matchAll(/\{\{\s*#?if\s+([a-z0-9_]+)|\{\{\s*([a-z0-9_]+)\s*(?:\|[^}]*)?\}\}/gi)) out.add((m[1] ?? m[2]).toLowerCase())
  return [...out]
}

/**
 * {{#if country=India}}...{{/if}}, {{#if level!=staff}}...{{/if}}, {{#if country in India,Nepal}}...{{/if}}.
 * The block stays when the person's field matches (case does not matter), and is removed otherwise. No nesting.
 */
export function applyConditions(text: string, data: MergeData): string {
  return text.replace(/\{\{#if\s+([a-z0-9_]+)\s*(=|!=|\s+in\s+)\s*([^}]*)\}\}([\s\S]*?)\{\{\/if\}\}/gi, (_m, field: string, op: string, value: string, body: string) => {
    const have = String(data[field.toLowerCase()] ?? "").trim().toLowerCase()
    const want = value.trim().toLowerCase()
    const hit = op.trim() === "in" ? want.split(",").map((x) => x.trim()).includes(have) : have === want
    return (op.trim() === "!=" ? !hit : hit) ? body : ""
  })
}

const LINK = /\[([^\]\n]+)\]\((https?:\/\/[^\s)]+|\{\{[^}]+\}\}[^\s)]*)\)/g
const BARE_URL = /(^|[\s(])(https?:\/\/[^\s<>()]+[^\s<>().,;:!?'"])/g

/** Inline Markdown on one escaped line: links first (kept out of the emphasis rules), then bold and italic. */
function inline(raw: string): string {
  const slots: string[] = []
  const keep = (html: string) => `\u0000${slots.push(html) - 1}\u0000`
  let s = raw.replace(LINK, (_m, label: string, url: string) => keep(`<a href="${escapeHtml(url)}" style="color:#1a56db">${emphasis(escapeHtml(label))}</a>`))
  s = s.replace(BARE_URL, (_m, pre: string, url: string) => pre + keep(`<a href="${escapeHtml(url)}" style="color:#1a56db">${escapeHtml(url)}</a>`))
  s = emphasis(escapeHtml(s))
  return s.replace(/\u0000(\d+)\u0000/g, (_m, i: string) => slots[Number(i)])
}

function emphasis(s: string): string {
  return s
    .replace(/\*\*(?=\S)([^*]*?\S)\*\*/g, "<strong>$1</strong>")
    .replace(/(^|[^\w*])\*(?=\S)([^*]*?\S)\*(?!\w)/g, "$1<em>$2</em>")
    .replace(/(^|[^\w])_(?=\S)([^_]*?\S)_(?!\w)/g, "$1<em>$2</em>")
}

const BULLET = /^\s*[-*]\s+/
const NUMBERED = /^\s*\d{1,3}[.)]\s+/

export const BODY_STYLE = "font:15px/1.6 -apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;color:#111"

/** Light Markdown to email HTML: plain paragraphs, no images, no colours beyond the link blue. */
export function markdownToHtml(md: string): string {
  const blocks = md.replace(/\r\n?/g, "\n").trim().split(/\n\s*\n/)
  const html = blocks.map((block) => {
    const lines = block.split("\n")
    if (lines.every((l) => BULLET.test(l))) return `<ul style="margin:0 0 14px;padding-left:22px">${lines.map((l) => `<li>${inline(l.replace(BULLET, ""))}</li>`).join("")}</ul>`
    if (lines.every((l) => NUMBERED.test(l))) return `<ol style="margin:0 0 14px;padding-left:22px">${lines.map((l) => `<li>${inline(l.replace(NUMBERED, ""))}</li>`).join("")}</ol>`
    return `<p style="margin:0 0 14px">${lines.map(inline).join("<br>")}</p>`
  })
  return `<div style="${BODY_STYLE}">${html.join("")}</div>`
}

/** Light Markdown to the plain-text part: links become "text (address)", emphasis marks go. */
export function markdownToText(md: string): string {
  return md
    .replace(/\r\n?/g, "\n")
    .replace(LINK, (_m, label: string, url: string) => (label.trim() === url ? url : `${label} (${url})`))
    .replace(/\*\*(?=\S)([^*]*?\S)\*\*/g, "$1")
    .replace(/(^|[^\w*])\*(?=\S)([^*]*?\S)\*(?!\w)/g, "$1$2")
    .replace(/(^|[^\w])_(?=\S)([^_]*?\S)_(?!\w)/g, "$1$2")
    .replace(/^\s*\*\s+/gm, "- ")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
}

export interface WrappedLinks {
  html: string
  links: { idx: number; url: string }[]
}

/** Points every ordinary link at the tracking address. mailto:, tel:, anchors and anything marked data-notrack are left alone. */
export function wrapLinks(html: string, trackUrl: (idx: number) => string): WrappedLinks {
  const links: { idx: number; url: string }[] = []
  const out = html.replace(/<a\b([^>]*?)\bhref\s*=\s*("([^"]*)"|'([^']*)')([^>]*)>/gi, (whole, pre: string, _q: string, dq: string | undefined, sq: string | undefined, post: string) => {
    const url = (dq ?? sq ?? "").trim().replace(/&amp;/g, "&")
    if (!/^https?:\/\//i.test(url) || /data-notrack/i.test(pre + post)) return whole
    const existing = links.find((l) => l.url === url)
    const idx = existing ? existing.idx : links.push({ idx: links.length, url }) - 1
    return `<a${pre}href="${trackUrl(idx)}"${post}>`
  })
  return { html: out, links }
}

export function injectPixel(html: string, pixelUrl: string): string {
  const img = `<img src="${pixelUrl}" width="1" height="1" alt="" style="display:block;border:0;width:1px;height:1px" />`
  return /<\/body>/i.test(html) ? html.replace(/<\/body>/i, () => `${img}</body>`) : html + img
}

export interface Footer {
  senderName: string
  postalAddress: string
  unsubscribeUrl: string
  /** One line on why the person is getting this. */
  note?: string
}

export const FOOTER_MARK = "data-outflow-footer"
export const DEFAULT_FOOTER_NOTE = "You are receiving this because of your work."

/** The footer every email carries; a template cannot leave it out. */
export function footerHtml(f: Footer): string {
  const lines = [escapeHtml(f.senderName), f.postalAddress ? escapeHtml(f.postalAddress) : "", `${escapeHtml(f.note || DEFAULT_FOOTER_NOTE)} <a data-notrack href="${escapeHtml(f.unsubscribeUrl)}" style="color:#777">Unsubscribe</a>`].filter(Boolean)
  return `<div ${FOOTER_MARK} style="margin-top:28px;padding-top:14px;border-top:1px solid #e5e5e5;font:12px/1.5 Arial,sans-serif;color:#777">${lines.join("<br>")}</div>`
}

export function footerText(f: Footer): string {
  return `\n\n--\n${f.senderName}${f.postalAddress ? `\n${f.postalAddress}` : ""}\nUnsubscribe: ${f.unsubscribeUrl}`
}

export interface BuildInput {
  subject: string
  /** The body in light Markdown. */
  body: string
  data: MergeData
  footer: Footer
  trackUrl: (idx: number) => string
  pixelUrl: string
  /** Count opens and clicks. Off for a test send; the footer always stays. */
  track?: boolean
  /** Count opens with a pixel. Some senders turn this off for deliverability while still counting clicks. */
  pixel?: boolean
}
export interface BuiltEmail { subject: string; html: string; text: string; links: { idx: number; url: string }[] }

export function buildEmail(i: BuildInput): BuiltEmail {
  const data = Object.fromEntries(Object.entries(i.data).map(([k, v]) => [k.toLowerCase(), v]))
  const subject = mergeFields(applyConditions(i.subject, data), data).replace(/\s+/g, " ").trim()
  const body = applyConditions(i.body, data)
  let html = `<!doctype html><html><body>${mergeFields(markdownToHtml(body), data, { html: true })}${footerHtml(i.footer)}</body></html>`
  let links: { idx: number; url: string }[] = []
  if (i.track !== false) {
    const wrapped = wrapLinks(html, i.trackUrl)
    html = i.pixel === false ? wrapped.html : injectPixel(wrapped.html, i.pixelUrl)
    links = wrapped.links
  }
  const text = mergeFields(markdownToText(body), data) + footerText(i.footer)
  return { subject, html, text, links }
}

/** "Re: " in front of the subject, once, for a follow-up in the same thread. */
export const replySubject = (s: string): string => (/^re:\s/i.test(s.trim()) ? s.trim() : `Re: ${s.trim()}`)

/** Words that push a cold email into spam folders. Returned for the template editor to warn about, never used to block a send. */
const SPAMMY = ["free", "guarantee", "guaranteed", "act now", "limited time", "click here", "buy now", "winner", "risk-free", "100%", "no obligation", "urgent", "cash", "earn money", "$$$", "!!!"]
export function spamWords(text: string): string[] {
  const t = text.toLowerCase()
  return SPAMMY.filter((w) => (/^[a-z -]+$/.test(w) ? new RegExp(`(^|[^a-z])${w}([^a-z]|$)`).test(t) : t.includes(w)))
}
