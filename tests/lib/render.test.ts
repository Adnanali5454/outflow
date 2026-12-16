import { describe, expect, it } from "vitest"
import { applyConditions, buildEmail, fieldsUsed, markdownToHtml, markdownToText, mergeFields, replySubject, spamWords, wrapLinks, FOOTER_MARK } from "@/lib/render"

const footer = { senderName: "Example Ltd", postalAddress: "1 Example Street, Example City", unsubscribeUrl: "https://app.example.com/api/o/u/tok" }

describe("mergeFields", () => {
  it("fills fields, uses fallbacks and never prints undefined", () => {
    expect(mergeFields("Hi {{first_name}}", { first_name: "Ana" })).toBe("Hi Ana")
    expect(mergeFields("Hi {{first_name|there}}", {})).toBe("Hi there")
    expect(mergeFields("Hi {{first_name}}!", { first_name: "  " })).toBe("Hi !")
    expect(mergeFields("{{ Company }}", { company: "Acme" })).toBe("Acme")
  })
  it("escapes values in HTML mode", () => {
    expect(mergeFields("{{company}}", { company: "<b>A&B</b>" }, { html: true })).toBe("&lt;b&gt;A&amp;B&lt;/b&gt;")
  })
})

describe("fieldsUsed", () => {
  it("lists merge fields and condition fields once", () => {
    expect(fieldsUsed("Hi {{first_name|x}} {{first_name}} {{#if country=India}}a{{/if}}").sort()).toEqual(["country", "first_name"])
  })
})

describe("applyConditions", () => {
  const t = "A{{#if country=India}}[in]{{/if}}B{{#if level!=staff}}[ns]{{/if}}C{{#if country in India, Nepal}}[sa]{{/if}}"
  it("keeps or removes blocks by the person's field, ignoring case", () => {
    expect(applyConditions(t, { country: "india", level: "staff" })).toBe("A[in]BC[sa]")
    expect(applyConditions(t, { country: "Nepal", level: "lead" })).toBe("AB[ns]C[sa]")
    expect(applyConditions(t, {})).toBe("AB[ns]C")
  })
})

describe("markdownToHtml", () => {
  it("makes paragraphs, line breaks, emphasis and lists", () => {
    const h = markdownToHtml("Hi **there**\nline two\n\n- one\n- two\n\n1. a\n2. b")
    expect(h).toContain("<strong>there</strong><br>line two")
    expect(h).toContain("<ul")
    expect(h).toContain("<li>one</li><li>two</li>")
    expect(h).toContain("<ol")
  })
  it("turns links and bare addresses into anchors and escapes HTML", () => {
    const h = markdownToHtml("See [the doc](https://example.com/a_b_c) or https://example.com/x. <script>x</script>")
    expect(h).toContain('<a href="https://example.com/a_b_c"')
    expect(h).toContain(">the doc</a>")
    expect(h).toContain('<a href="https://example.com/x"')
    expect(h).not.toContain("<script>")
    expect(h).toContain("&lt;script&gt;")
  })
  it("does not italicise underscores inside words or links", () => {
    expect(markdownToHtml("snake_case_word")).not.toContain("<em>")
  })
})

describe("markdownToText", () => {
  it("writes links as text (address) and drops emphasis marks", () => {
    expect(markdownToText("Read [this](https://example.com) **now** and *soon*")).toBe("Read this (https://example.com) now and soon")
  })
})

describe("wrapLinks", () => {
  it("wraps http links once per address and leaves mailto and notrack links", () => {
    const html = '<a href="https://a.example">1</a><a href="https://a.example">2</a><a href="mailto:x@example.com">m</a><a data-notrack href="https://u.example">u</a><a href=\'https://b.example?x=1&amp;y=2\'>b</a>'
    const w = wrapLinks(html, (i) => `T${i}`)
    expect(w.links).toEqual([{ idx: 0, url: "https://a.example" }, { idx: 1, url: "https://b.example?x=1&y=2" }])
    expect(w.html.match(/href="T0"/g)).toHaveLength(2)
    expect(w.html).toContain("mailto:x@example.com")
    expect(w.html).toContain('href="https://u.example"')
  })
})

describe("buildEmail", () => {
  const base = { subject: "Hello {{company|there}}", body: "Hi {{first_name}}, see [site](https://example.com).", data: { First_Name: "Ana", company: "Acme" }, footer, trackUrl: (i: number) => `https://app.example.com/c/${i}`, pixelUrl: "https://app.example.com/o.gif" }
  it("merges, tracks links, adds the pixel and always the footer", () => {
    const e = buildEmail(base)
    expect(e.subject).toBe("Hello Acme")
    expect(e.html).toContain("Hi Ana")
    expect(e.html).toContain('href="https://app.example.com/c/0"')
    expect(e.html).toContain("o.gif")
    expect(e.html).toContain(FOOTER_MARK)
    expect(e.html).toContain('href="https://app.example.com/api/o/u/tok"')
    expect(e.links).toEqual([{ idx: 0, url: "https://example.com" }])
    expect(e.text).toContain("site (https://example.com)")
    expect(e.text).toContain("Unsubscribe: https://app.example.com/api/o/u/tok")
    expect(e.text).toContain("1 Example Street")
  })
  it("tracks nothing on a test send but keeps the footer", () => {
    const e = buildEmail({ ...base, track: false })
    expect(e.html).not.toContain("o.gif")
    expect(e.html).toContain('href="https://example.com"')
    expect(e.links).toEqual([])
    expect(e.html).toContain(FOOTER_MARK)
  })
  it("can count clicks without a pixel", () => {
    const e = buildEmail({ ...base, pixel: false })
    expect(e.html).not.toContain("o.gif")
    expect(e.links).toHaveLength(1)
  })
  it("cannot inject markup through a merge field", () => {
    const e = buildEmail({ ...base, data: { first_name: '<img src=x onerror="a">' } })
    expect(e.html).not.toContain("<img src=x")
  })
})

describe("replySubject and spamWords", () => {
  it("adds Re: once", () => {
    expect(replySubject("Hello")).toBe("Re: Hello")
    expect(replySubject("RE: Hello")).toBe("RE: Hello")
  })
  it("flags spammy words as whole words only", () => {
    expect(spamWords("Get it FREE now!!!")).toEqual(expect.arrayContaining(["free", "!!!"]))
    expect(spamWords("freedom of choice")).toEqual([])
  })
})
