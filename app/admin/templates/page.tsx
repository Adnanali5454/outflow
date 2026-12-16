"use client"
import { useEffect, useState } from "react"
import { Loader2, Plus, Trash2 } from "lucide-react"
import { toast } from "sonner"

import { api, timeAgo } from "@/components/app/api"
import { EmailPreview, WRITING_HELP } from "@/components/app/email-preview"
import { PageHeader } from "@/components/app/page-header"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Skeleton } from "@/components/ui/skeleton"
import { Textarea } from "@/components/ui/textarea"
import { cn } from "@/lib/utils"

interface Template { id: string; name: string; subject: string; body: string; updated_at: string; sent: number; replied: number; used_by: { id: string; name: string }[] }
type Draft = { id: string | null; name: string; subject: string; body: string }

export default function TemplatesPage() {
  const [list, setList] = useState<Template[] | null>(null)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [saving, setSaving] = useState(false)
  const load = () => api<Template[]>("/api/admin/templates").then(setList).catch((e) => toast.error(e.message))
  useEffect(() => { load() }, [])

  async function save() {
    if (!draft) return
    setSaving(true)
    try {
      const json = { name: draft.name, subject: draft.subject, body: draft.body }
      const t = await api<Template>(draft.id ? `/api/admin/templates/${draft.id}` : "/api/admin/templates", { method: draft.id ? "PUT" : "POST", json })
      setDraft({ ...draft, id: t.id })
      toast.success("Template saved. Sequences that use it send the new text from their next email.")
      load()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  async function remove(t: Template) {
    if (!confirm(`Delete "${t.name}"?`)) return
    try {
      await api(`/api/admin/templates/${t.id}`, { method: "DELETE" })
      if (draft?.id === t.id) setDraft(null)
      load()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  return (
    <div>
      <PageHeader title="Templates" description="Reusable emails. A sequence step can use a template or its own text." actions={<Button onClick={() => setDraft({ id: null, name: "", subject: "", body: "" })}><Plus className="size-4" />New template</Button>} />
      <div className="grid gap-6 lg:grid-cols-[280px_1fr]">
        <Card className="h-fit"><CardContent className="p-2">
          {!list ? <Skeleton className="h-40" /> : list.length === 0 ? <p className="p-3 text-sm text-muted-foreground">No templates yet.</p> : list.map((t) => (
            <button key={t.id} type="button" onClick={() => setDraft({ id: t.id, name: t.name, subject: t.subject, body: t.body })}
              className={cn("w-full rounded-md p-3 text-left text-sm hover:bg-muted", draft?.id === t.id && "bg-muted")}>
              <p className="font-medium">{t.name}</p>
              <p className="truncate text-xs text-muted-foreground">{t.subject || "(no subject)"}</p>
              <p className="mt-1 text-xs text-muted-foreground">{t.sent} sent · {t.replied} replied · {t.used_by.length ? `in ${t.used_by.length} sequence(s)` : "not in a sequence"} · {timeAgo(t.updated_at)}</p>
            </button>
          ))}
        </CardContent></Card>
        {!draft ? (
          <Card><CardContent className="py-16 text-center text-sm text-muted-foreground">Pick a template on the left, or start a new one.</CardContent></Card>
        ) : (
          <div className="grid gap-6 xl:grid-cols-2">
            <Card><CardContent className="space-y-4 p-4">
              <div className="space-y-1.5"><Label htmlFor="t-name">Name (only you see it)</Label><Input id="t-name" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} /></div>
              <div className="space-y-1.5"><Label htmlFor="t-subject">Subject</Label><Input id="t-subject" value={draft.subject} onChange={(e) => setDraft({ ...draft, subject: e.target.value })} placeholder="Quick question about {{company}}" /></div>
              <div className="space-y-1.5"><Label htmlFor="t-body">Body</Label><Textarea id="t-body" rows={14} className="font-mono text-sm" value={draft.body} onChange={(e) => setDraft({ ...draft, body: e.target.value })} /></div>
              <p className="text-xs text-muted-foreground">{WRITING_HELP}</p>
              <div className="flex justify-between">
                {draft.id ? <Button variant="ghost" onClick={() => { const t = list?.find((x) => x.id === draft.id); if (t) remove(t) }}><Trash2 className="size-4" />Delete</Button> : <span />}
                <Button onClick={save} disabled={saving || !draft.name.trim()}>{saving && <Loader2 className="size-4 animate-spin" />}Save</Button>
              </div>
            </CardContent></Card>
            <EmailPreview subject={draft.subject} body={draft.body} />
          </div>
        )}
      </div>
    </div>
  )
}
