"use client"
import Link from "next/link"
import { useParams } from "next/navigation"
import { useCallback, useEffect, useState } from "react"
import { ArrowLeft, Loader2, Square, UserPlus } from "lucide-react"
import { toast } from "sonner"

import { api, when } from "@/components/app/api"
import { SequenceEditor, type SequenceData } from "@/components/app/sequence-editor"
import { StatusBadge } from "@/components/app/status-badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Skeleton } from "@/components/ui/skeleton"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Textarea } from "@/components/ui/textarea"

interface Enrollment { id: string; contact_id: string; email: string; first_name: string; last_name: string; company: string; state: string; current_node: string | null; next_run_at: string | null; reason: string | null; source: string; started_at: string }
interface EnrollResult { enrolled: number; skippedSuppressed: number; skippedAlready: number; skippedMissing: number }

export default function SequencePage() {
  const { id } = useParams<{ id: string }>()
  const [seq, setSeq] = useState<SequenceData | null>(null)
  const [templates, setTemplates] = useState<{ id: string; name: string }[]>([])
  const [mailboxes, setMailboxes] = useState<{ id: string; from_email: string }[]>([])
  const [version, setVersion] = useState(0)

  const load = useCallback(() => {
    Promise.all([
      api<SequenceData>(`/api/admin/sequences/${id}`),
      api<{ id: string; name: string }[]>("/api/admin/templates"),
      api<{ id: string; from_email: string }[]>("/api/admin/mailboxes"),
    ]).then(([s, t, m]) => { setSeq(s); setTemplates(t); setMailboxes(m); setVersion((v) => v + 1) }).catch((e) => toast.error(e.message))
  }, [id])
  useEffect(() => { load() }, [load])

  if (!seq) return <Skeleton className="h-[600px]" />
  const states = seq.stats.states
  return (
    <div className="space-y-4">
      <Link href="/admin/sequences" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:underline"><ArrowLeft className="size-4" />Sequences</Link>
      <Tabs defaultValue="canvas">
        <TabsList>
          <TabsTrigger value="canvas">Canvas</TabsTrigger>
          <TabsTrigger value="people">People ({Object.values(states).reduce((a, b) => a + b, 0)})</TabsTrigger>
        </TabsList>
        <TabsContent value="canvas" className="mt-4">
          <SequenceEditor key={version} sequence={seq} templates={templates} mailboxes={mailboxes} onChanged={load} />
        </TabsContent>
        <TabsContent value="people" className="mt-4">
          <People sequenceId={seq.id} states={states} onChanged={load} />
        </TabsContent>
      </Tabs>
    </div>
  )
}

function People({ sequenceId, states, onChanged }: { sequenceId: string; states: Record<string, number>; onChanged: () => void }) {
  const [state, setState] = useState("active")
  const [rows, setRows] = useState<Enrollment[] | null>(null)
  const [tag, setTag] = useState("")
  const [emails, setEmails] = useState("")
  const [busy, setBusy] = useState(false)
  const load = useCallback(() => api<Enrollment[]>(`/api/admin/sequences/${sequenceId}/enrollments?state=${state}`).then(setRows).catch((e) => toast.error(e.message)), [sequenceId, state])
  useEffect(() => { load() }, [load])

  async function enroll(json: unknown) {
    setBusy(true)
    try {
      const r = await api<EnrollResult>(`/api/admin/sequences/${sequenceId}/enroll`, { method: "POST", json })
      toast.success(`Enrolled ${r.enrolled}. Skipped: ${r.skippedSuppressed} on do-not-contact, ${r.skippedAlready} already in it.`)
      setTag(""); setEmails("")
      load(); onChanged()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  async function stop(e: Enrollment) {
    await api(`/api/admin/enrollments/${e.id}/stop`, { method: "POST" }).then(() => { load(); onChanged() }).catch((err) => toast.error(err.message))
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
      <Card>
        <CardHeader className="flex-row flex-wrap items-center gap-2 space-y-0">
          {["active", "done", "stopped", "failed", "all"].map((s) => (
            <Button key={s} size="sm" variant={state === s ? "default" : "outline"} onClick={() => setState(s)}>{s}{s !== "all" && states[s] ? ` (${states[s]})` : ""}</Button>
          ))}
        </CardHeader>
        <CardContent>
          {!rows ? <Skeleton className="h-40" /> : rows.length === 0 ? <p className="text-sm text-muted-foreground">Nobody here.</p> : (
            <div className="divide-y text-sm">
              {rows.map((e) => (
                <div key={e.id} className="flex items-center justify-between gap-3 py-2">
                  <div className="min-w-0">
                    <Link href={`/admin/contacts/${e.contact_id}`} className="font-medium hover:underline">{[e.first_name, e.last_name].filter(Boolean).join(" ") || e.email}</Link>
                    <span className="ml-2 text-xs text-muted-foreground">{e.email}{e.company ? ` · ${e.company}` : ""}</span>
                    <p className="text-xs text-muted-foreground">
                      <StatusBadge status={e.state} className="mr-1" />
                      {e.state === "active" ? `next step ${when(e.next_run_at)}` : e.reason} · added {when(e.started_at)} ({e.source})
                    </p>
                  </div>
                  {e.state === "active" && <Button size="sm" variant="outline" onClick={() => stop(e)}><Square className="size-3.5" />Stop</Button>}
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
      <div className="space-y-4">
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-sm">Add everyone with a tag</CardTitle></CardHeader>
          <CardContent className="flex gap-2">
            <Input value={tag} onChange={(e) => setTag(e.target.value)} placeholder="tag" aria-label="Tag" />
            <Button onClick={() => enroll({ tag })} disabled={busy || !tag.trim()}>{busy ? <Loader2 className="size-4 animate-spin" /> : <UserPlus className="size-4" />}Add</Button>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-sm">Add by email</CardTitle></CardHeader>
          <CardContent className="space-y-2">
            <Textarea rows={4} className="font-mono text-xs" value={emails} onChange={(e) => setEmails(e.target.value)} placeholder="name@example.com, other@example.com" aria-label="Email addresses" />
            <Button variant="outline" onClick={() => enroll({ emails: emails.split(/[\s,;]+/).filter((x) => x.includes("@")) })} disabled={busy || !emails.includes("@")}>Add them</Button>
            <p className="text-xs text-muted-foreground">New addresses become contacts. People on the do-not-contact list are skipped. Nothing is sent while the sequence is off.</p>
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
