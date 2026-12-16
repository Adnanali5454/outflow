"use client"
import Link from "next/link"
import { useParams, useRouter } from "next/navigation"
import { useCallback, useEffect, useState } from "react"
import { ArrowLeft, Ban, Loader2, Square, Trash2 } from "lucide-react"
import { toast } from "sonner"

import { api, when } from "@/components/app/api"
import { PageHeader } from "@/components/app/page-header"
import { StatusBadge } from "@/components/app/status-badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Skeleton } from "@/components/ui/skeleton"
import { STAGE_LABEL, STAGES } from "@/lib/sequence/graph"

interface Detail {
  id: string; email: string; first_name: string; last_name: string; company: string; title: string; website: string; country: string; timezone: string | null
  tags: string[]; fields: Record<string, string>; stage: string; score: number; source: string | null; unsubscribed_at: string | null; bounced_at: string | null; replied_at: string | null; created_at: string
  enrollments: { id: string; sequence_id: string; sequence_name: string; state: string; next_run_at: string | null; reason: string | null; started_at: string }[]
  messages: { id: string; direction: string; subject: string; status: string; intent: string | null; sent_at: string | null; created_at: string; open_count: number; click_count: number; replied_at: string | null; bounced_at: string | null; error: string | null }[]
  events: { type: string; url: string | null; machine: boolean; created_at: string }[]
  score_log: { points: number; stage_to: string | null; reason: string; created_at: string }[]
}

export default function ContactPage() {
  const { id } = useParams<{ id: string }>()
  const router = useRouter()
  const [c, setC] = useState<Detail | null>(null)
  const [form, setForm] = useState<Record<string, string>>({})
  const [saving, setSaving] = useState(false)

  const load = useCallback(() => api<Detail>(`/api/admin/contacts/${id}`).then((d) => {
    setC(d)
    setForm({ email: d.email, first_name: d.first_name, last_name: d.last_name, company: d.company, title: d.title, website: d.website, country: d.country, timezone: d.timezone ?? "", tags: (d.tags ?? []).join(", "), stage: d.stage })
  }).catch((e) => toast.error(e.message)), [id])
  useEffect(() => { load() }, [load])

  async function save(e: React.FormEvent) {
    e.preventDefault()
    setSaving(true)
    try {
      await api(`/api/admin/contacts/${id}`, { method: "PATCH", json: { ...form, timezone: form.timezone || null, tags: form.tags.split(",").map((t) => t.trim()).filter(Boolean) } })
      toast.success("Saved")
      load()
    } catch (err) {
      toast.error((err as Error).message)
    } finally {
      setSaving(false)
    }
  }
  async function stop(enrollmentId: string) {
    await api(`/api/admin/enrollments/${enrollmentId}/stop`, { method: "POST" }).then(load).catch((e) => toast.error(e.message))
  }
  async function block() {
    if (!c || !confirm(`Put ${c.email} on the do-not-contact list? Every sequence for this person stops.`)) return
    await api("/api/admin/suppressions", { method: "POST", json: { kind: "email", value: c.email, reason: "blocked from contact page" } }).then(load).catch((e) => toast.error(e.message))
  }
  async function remove() {
    if (!c || !confirm(`Delete ${c.email} and all their history?`)) return
    await api(`/api/admin/contacts/${id}`, { method: "DELETE" }).then(() => router.push("/admin/contacts")).catch((e) => toast.error(e.message))
  }

  if (!c) return <Skeleton className="h-96" />
  const name = [c.first_name, c.last_name].filter(Boolean).join(" ")
  const field = (k: string, label: string) => <div className="space-y-1.5"><Label htmlFor={k}>{label}</Label><Input id={k} value={form[k] ?? ""} onChange={(e) => setForm({ ...form, [k]: e.target.value })} /></div>

  return (
    <div className="space-y-6">
      <Link href="/admin/contacts" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:underline"><ArrowLeft className="size-4" />Contacts</Link>
      <PageHeader
        title={name || c.email}
        description={`${c.email} · ${STAGE_LABEL[c.stage] ?? c.stage} · score ${c.score}${c.source ? ` · came from ${c.source}` : ""}`}
        actions={<>
          <Button variant="outline" onClick={block}><Ban className="size-4" />Do not contact</Button>
          <Button variant="ghost" onClick={remove}><Trash2 className="size-4" />Delete</Button>
        </>}
      />
      <div className="flex flex-wrap gap-2 text-sm">
        {c.unsubscribed_at && <span className="text-rose-700">Unsubscribed {when(c.unsubscribed_at)}</span>}
        {c.bounced_at && <span className="text-rose-700">Bounced {when(c.bounced_at)}</span>}
        {c.replied_at && <span className="text-emerald-700">Replied {when(c.replied_at)}</span>}
      </div>
      <div className="grid gap-6 lg:grid-cols-[1fr_1.2fr]">
        <Card>
          <CardHeader><CardTitle>Details</CardTitle></CardHeader>
          <CardContent>
            <form onSubmit={save} className="grid gap-3 sm:grid-cols-2">
              <div className="sm:col-span-2">{field("email", "Email")}</div>
              {field("first_name", "First name")}{field("last_name", "Last name")}{field("company", "Company")}{field("title", "Job title")}
              {field("website", "Website")}{field("country", "Country")}{field("timezone", "Time zone (e.g. Europe/London)")}
              <div className="space-y-1.5"><Label htmlFor="stage">Stage</Label>
                <select id="stage" className="h-9 w-full rounded-md border bg-background px-2 text-sm" value={form.stage} onChange={(e) => setForm({ ...form, stage: e.target.value })}>
                  {STAGES.map((s) => <option key={s} value={s}>{STAGE_LABEL[s]}</option>)}
                </select>
              </div>
              <div className="sm:col-span-2">{field("tags", "Tags, comma separated")}</div>
              {Object.keys(c.fields ?? {}).length > 0 && (
                <div className="space-y-1 text-sm sm:col-span-2">
                  <p className="font-medium">Custom fields</p>
                  {Object.entries(c.fields).map(([k, v]) => <p key={k}><span className="text-muted-foreground">{`{{${k}}}`}</span> {v}</p>)}
                </div>
              )}
              <div className="sm:col-span-2"><Button type="submit" disabled={saving}>{saving && <Loader2 className="size-4 animate-spin" />}Save</Button></div>
            </form>
          </CardContent>
        </Card>
        <div className="space-y-6">
          <Card>
            <CardHeader><CardTitle>Sequences</CardTitle></CardHeader>
            <CardContent className="space-y-2 text-sm">
              {c.enrollments.length === 0 ? <p className="text-muted-foreground">Not in any sequence.</p> : c.enrollments.map((e) => (
                <div key={e.id} className="flex items-center justify-between gap-2">
                  <div>
                    <Link className="font-medium hover:underline" href={`/admin/sequences/${e.sequence_id}`}>{e.sequence_name}</Link> <StatusBadge status={e.state} />
                    <p className="text-xs text-muted-foreground">{e.state === "active" ? `next step ${when(e.next_run_at)}` : e.reason}</p>
                  </div>
                  {e.state === "active" && <Button size="sm" variant="outline" onClick={() => stop(e.id)}><Square className="size-3.5" />Stop</Button>}
                </div>
              ))}
            </CardContent>
          </Card>
          <Card>
            <CardHeader><CardTitle>Emails</CardTitle></CardHeader>
            <CardContent className="divide-y text-sm">
              {c.messages.length === 0 ? <p className="text-muted-foreground">No emails yet.</p> : c.messages.map((m) => (
                <div key={m.id} className="py-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate">{m.direction === "in" ? "← " : "→ "}{m.subject || "(no subject)"}</span>
                    <StatusBadge status={m.direction === "in" ? m.intent ?? m.status : m.status} />
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {when(m.sent_at ?? m.created_at)}
                    {m.direction === "out" && m.status === "sent" && ` · ${m.open_count} opens · ${m.click_count} clicks`}
                    {m.bounced_at && " · bounced"}{m.error && ` · ${m.error}`}
                  </p>
                </div>
              ))}
            </CardContent>
          </Card>
          <Card>
            <CardHeader><CardTitle>Activity and score</CardTitle></CardHeader>
            <CardContent className="space-y-1 text-sm">
              {c.score_log.map((s, i) => <p key={`s${i}`}><span className={s.points >= 0 ? "text-emerald-700" : "text-rose-700"}>{s.points >= 0 ? "+" : ""}{s.points}</span> {s.reason}{s.stage_to && ` → ${STAGE_LABEL[s.stage_to]}`} <span className="text-xs text-muted-foreground">{when(s.created_at)}</span></p>)}
              {c.events.map((e, i) => <p key={`e${i}`} className="text-muted-foreground">{e.type}{e.machine && " (by a machine, not counted)"}{e.url && ` ${e.url}`} <span className="text-xs">{when(e.created_at)}</span></p>)}
              {c.events.length === 0 && c.score_log.length === 0 && <p className="text-muted-foreground">Nothing yet.</p>}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  )
}
