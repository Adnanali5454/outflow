"use client"
import Link from "next/link"
import { useRouter, useSearchParams } from "next/navigation"
import { Suspense, useCallback, useEffect, useState } from "react"
import { Check, Inbox, RotateCcw } from "lucide-react"
import { toast } from "sonner"

import { api, when } from "@/components/app/api"
import { PageHeader } from "@/components/app/page-header"
import { StatusBadge } from "@/components/app/status-badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import { cn } from "@/lib/utils"

interface Reply {
  id: string; from_email: string; subject: string | null; body_text: string | null; intent: string | null; status: string; handled_at: string | null; received_at: string | null
  contact_id: string | null; sequence_id: string | null; first_name: string | null; last_name: string | null; company: string | null; sequence_name: string | null; mailbox: string | null
}

const FILTERS = [{ key: "open", label: "To handle" }, { key: "handled", label: "Handled" }, { key: "all", label: "All" }] as const
const INTENTS = ["interested", "question", "not_now", "wrong_person", "not_interested", "other"]

export default function InboxPage() {
  return <Suspense><InboxInner /></Suspense>
}

function InboxInner() {
  const router = useRouter()
  const params = useSearchParams()
  const filter = params.get("filter") ?? "open"
  const intent = params.get("intent") ?? ""
  const [rows, setRows] = useState<Reply[] | null>(null)
  const [open, setOpen] = useState<string | null>(null)

  const load = useCallback(() => {
    const q = new URLSearchParams({ filter, ...(intent ? { intent } : {}) })
    api<Reply[]>(`/api/admin/inbox?${q}`).then(setRows).catch((e) => toast.error(e.message))
  }, [filter, intent])
  useEffect(() => { load() }, [load])

  const go = (next: Record<string, string>) => {
    const q = new URLSearchParams({ filter, ...(intent ? { intent } : {}), ...next })
    for (const [k, v] of [...q.entries()]) if (!v) q.delete(k)
    router.replace(`/admin/inbox?${q}`)
  }

  async function mark(id: string, handled: boolean) {
    try {
      await api(`/api/admin/inbox/${id}`, { method: "PATCH", json: { handled } })
      setRows((r) => r?.filter((x) => filter === "all" || x.id !== id).map((x) => (x.id === id ? { ...x, handled_at: handled ? new Date().toISOString() : null } : x)) ?? null)
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  return (
    <div>
      <PageHeader title="Inbox" description="Replies read from your mailboxes. A reply stops that person's sequence; answer it from your own mail app." />
      <div className="mb-4 flex flex-wrap items-center gap-2">
        {FILTERS.map((f) => (
          <Button key={f.key} size="sm" variant={filter === f.key ? "default" : "outline"} onClick={() => go({ filter: f.key })}>{f.label}</Button>
        ))}
        <select className="h-8 rounded-md border bg-background px-2 text-sm" value={intent} onChange={(e) => go({ intent: e.target.value })} aria-label="Meaning">
          <option value="">Any meaning</option>
          {INTENTS.map((i) => <option key={i} value={i}>{i.replace("_", " ")}</option>)}
        </select>
      </div>
      {!rows ? <Skeleton className="h-64" /> : rows.length === 0 ? (
        <Card><CardContent className="flex flex-col items-center gap-2 py-16 text-center text-sm text-muted-foreground"><Inbox className="size-8" />Nothing here. Replies show up after the mailboxes are read (every few minutes, or with Run now on the overview).</CardContent></Card>
      ) : (
        <Card className="divide-y">
          {rows.map((r) => {
            const name = [r.first_name, r.last_name].filter(Boolean).join(" ")
            return (
              <div key={r.id} className={cn("p-4", r.handled_at && "opacity-70")}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <button type="button" className="min-w-0 flex-1 text-left" onClick={() => setOpen(open === r.id ? null : r.id)} aria-expanded={open === r.id}>
                    <div className="flex flex-wrap items-center gap-2 text-sm">
                      <span className="font-medium">{name || r.from_email}</span>
                      {name && <span className="text-muted-foreground">{r.from_email}</span>}
                      {r.company && <span className="text-muted-foreground">· {r.company}</span>}
                      <StatusBadge status={r.status === "auto_reply" ? "auto_reply" : r.intent ?? "other"} />
                    </div>
                    <p className="mt-1 truncate text-sm">{r.subject || "(no subject)"}</p>
                    <p className={cn("mt-1 whitespace-pre-wrap text-sm text-muted-foreground", open !== r.id && "line-clamp-2")}>{r.body_text}</p>
                  </button>
                  <div className="flex shrink-0 flex-col items-end gap-2 text-xs text-muted-foreground">
                    <span>{when(r.received_at)}</span>
                    {r.sequence_name && r.sequence_id && <Link className="hover:underline" href={`/admin/sequences/${r.sequence_id}`}>{r.sequence_name}</Link>}
                    <div className="flex gap-1">
                      {r.contact_id && <Button asChild size="sm" variant="ghost"><Link href={`/admin/contacts/${r.contact_id}`}>Contact</Link></Button>}
                      {r.handled_at ? (
                        <Button size="sm" variant="outline" onClick={() => mark(r.id, false)}><RotateCcw className="size-3.5" />Reopen</Button>
                      ) : (
                        <Button size="sm" variant="outline" onClick={() => mark(r.id, true)}><Check className="size-3.5" />Handled</Button>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            )
          })}
        </Card>
      )}
    </div>
  )
}
