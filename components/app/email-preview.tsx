"use client"
import { useEffect, useState } from "react"
import { AlertTriangle, Loader2, Send } from "lucide-react"
import { toast } from "sonner"

import { api } from "@/components/app/api"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"

interface Preview { subject: string; html: string; text: string; fields_used: string[]; missing_fields: string[]; spam_words: string[] }

/** Live preview of a subject and body as an example person gets it, with warnings and a test send. */
export function EmailPreview({ subject, body }: { subject: string; body: string }) {
  const [p, setP] = useState<Preview | null>(null)
  const [to, setTo] = useState("")
  const [sending, setSending] = useState(false)

  useEffect(() => {
    const t = setTimeout(() => {
      api<Preview>("/api/admin/preview", { method: "POST", json: { subject, body } }).then(setP).catch(() => {})
    }, 400)
    return () => clearTimeout(t)
  }, [subject, body])

  async function sendTest(e: React.FormEvent) {
    e.preventDefault()
    setSending(true)
    try {
      const r = await api<{ from: string }>("/api/admin/preview", { method: "POST", json: { subject, body, send_to: to } })
      toast.success(`Test sent from ${r.from}. Tests are not tracked or counted.`)
    } catch (err) {
      toast.error((err as Error).message)
    } finally {
      setSending(false)
    }
  }

  return (
    <div className="space-y-3">
      <div className="overflow-hidden rounded-lg border bg-background">
        <div className="border-b px-4 py-2 text-sm"><span className="text-muted-foreground">Subject: </span><span className="font-medium">{p?.subject || "(no subject)"}</span></div>
        <iframe title="Email preview" sandbox="" className="h-80 w-full bg-white" srcDoc={p?.html ?? ""} />
      </div>
      <p className="text-xs text-muted-foreground">Shown for an example person (Alex Rivera at Example Co). Links are not tracked in the preview.</p>
      {p && p.fields_used.length > 0 && <p className="text-xs text-muted-foreground">Fields used: {p.fields_used.join(", ")}</p>}
      {p && p.spam_words.length > 0 && (
        <p className="flex items-start gap-1.5 text-xs text-amber-700"><AlertTriangle className="mt-0.5 size-3.5 shrink-0" />Words that spam filters dislike: {p.spam_words.join(", ")}</p>
      )}
      <form onSubmit={sendTest} className="flex gap-2">
        <Input type="email" required value={to} onChange={(e) => setTo(e.target.value)} placeholder="Send a test to you@example.com" aria-label="Test address" />
        <Button type="submit" variant="outline" disabled={sending}>{sending ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />}Test</Button>
      </form>
    </div>
  )
}

export const WRITING_HELP = "Plain text with light Markdown: a blank line starts a paragraph, **bold**, *italic*, [link text](https://...), and lines starting with - for a list. Merge fields: {{first_name}}, {{company|your team}} (with a fallback). Show a line to some people only: {{#if country=India}}...{{/if}}."
