"use client"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useEffect, useState } from "react"
import { Copy, Loader2, Plus, Sparkles, Trash2 } from "lucide-react"
import { toast } from "sonner"

import { api, timeAgo } from "@/components/app/api"
import { PageHeader } from "@/components/app/page-header"
import { StatusBadge } from "@/components/app/status-badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"

interface Seq { id: string; name: string; description: string; status: string; paused_reason: string | null; steps: number; active: number; enrolled: number; sent: number; replied: number; auto_tag: string | null; updated_at: string }
interface Starter { key: string; name: string; description: string }

export default function SequencesPage() {
  const router = useRouter()
  const [data, setData] = useState<{ sequences: Seq[]; starters: Starter[] } | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const load = () => api<{ sequences: Seq[]; starters: Starter[] }>("/api/admin/sequences").then(setData).catch((e) => toast.error(e.message))
  useEffect(() => { load() }, [])

  async function create(json: unknown, key: string) {
    setBusy(key)
    try {
      const s = await api<{ id: string }>("/api/admin/sequences", { method: "POST", json })
      router.push(`/admin/sequences/${s.id}`)
    } catch (e) {
      toast.error((e as Error).message)
      setBusy(null)
    }
  }
  async function duplicate(s: Seq) {
    await api<{ id: string }>(`/api/admin/sequences/${s.id}/duplicate`, { method: "POST" }).then(() => { toast.success("Copied as a draft"); load() }).catch((e) => toast.error(e.message))
  }
  async function remove(s: Seq) {
    if (!confirm(`Delete "${s.name}"? Everyone in it stops, and its email history stays on the contacts.`)) return
    await api(`/api/admin/sequences/${s.id}`, { method: "DELETE" }).then(load).catch((e) => toast.error(e.message))
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Sequences"
        description="A sequence is a path of emails, waits and branches that each person walks at their own pace. It stops for a person when they reply, unsubscribe or bounce."
        actions={<Button onClick={() => create({ name: "New sequence" }, "blank")} disabled={!!busy}>{busy === "blank" ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4" />}New sequence</Button>}
      />
      {!data ? <Skeleton className="h-64" /> : (
        <>
          {data.sequences.length === 0 ? (
            <Card><CardContent className="py-10 text-center text-sm text-muted-foreground">No sequences yet. Start from a blank canvas, or from one of the starters below.</CardContent></Card>
          ) : (
            <div className="grid gap-3">
              {data.sequences.map((s) => (
                <Card key={s.id}><CardContent className="flex flex-wrap items-center justify-between gap-4 p-4">
                  <div className="min-w-0">
                    <Link href={`/admin/sequences/${s.id}`} className="flex items-center gap-2 font-medium hover:underline">{s.name}<StatusBadge status={s.status} /></Link>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {s.steps} steps · {s.active} active of {s.enrolled} enrolled · {s.sent} sent · {s.replied} replied
                      {s.auto_tag && ` · adds people tagged "${s.auto_tag}"`} · edited {timeAgo(s.updated_at)}
                    </p>
                    {s.paused_reason && <p className="mt-1 text-xs text-amber-700">{s.paused_reason}</p>}
                  </div>
                  <div className="flex gap-1">
                    <Button size="sm" variant="outline" asChild><Link href={`/admin/sequences/${s.id}`}>Open</Link></Button>
                    <Button size="icon" variant="ghost" onClick={() => duplicate(s)} aria-label="Duplicate"><Copy className="size-4" /></Button>
                    <Button size="icon" variant="ghost" onClick={() => remove(s)} aria-label="Delete"><Trash2 className="size-4" /></Button>
                  </div>
                </CardContent></Card>
              ))}
            </div>
          )}
          <div>
            <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold"><Sparkles className="size-4" />Starters</h2>
            <div className="grid gap-3 md:grid-cols-3">
              {data.starters.map((st) => (
                <Card key={st.key}>
                  <CardHeader><CardTitle className="text-base">{st.name}</CardTitle><CardDescription>{st.description}</CardDescription></CardHeader>
                  <CardContent><Button size="sm" variant="outline" disabled={!!busy} onClick={() => create({ starter: st.key }, st.key)}>{busy === st.key && <Loader2 className="size-4 animate-spin" />}Use this</Button></CardContent>
                </Card>
              ))}
            </div>
          </div>
        </>
      )}
    </div>
  )
}
