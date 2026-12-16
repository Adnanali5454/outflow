"use client"
import Link from "next/link"
import { useCallback, useEffect, useState } from "react"
import { AlertTriangle, CheckCircle2, Circle, Loader2, Play } from "lucide-react"
import { toast } from "sonner"

import { api, compact } from "@/components/app/api"
import { PageHeader } from "@/components/app/page-header"
import { StatusBadge } from "@/components/app/status-badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"

interface Mailbox { id: string; from_email: string; status: string; paused_reason: string | null; sent_today: number; cap_today: number; warmup: boolean; last_error: string | null; imap_error: string | null; has_imap: boolean }
interface Overview {
  days: number
  totals: { sent: number; opened: number; clicked: number; replied: number; bounced: number }
  daily: { day: string; sent: number; replied: number }[]
  people: { contacts: number; in_sequences: number; unhandled_replies: number; suppressed: number }
  intents: { intent: string; n: number }[]
  mailboxes: Mailbox[]
  setup: { blockers: string[]; has_mailbox: boolean; has_sequence: boolean }
}

const pct = (n: number, d: number) => (d ? `${Math.round((n / d) * 1000) / 10}%` : "—")

export default function OverviewPage() {
  const [data, setData] = useState<Overview | null>(null)
  const [days, setDays] = useState(30)
  const [running, setRunning] = useState(false)
  const load = useCallback(() => api<Overview>(`/api/admin/stats?days=${days}`).then(setData).catch((e) => toast.error(e.message)), [days])
  useEffect(() => { load() }, [load])

  async function runNow() {
    setRunning(true)
    try {
      const r = await api<{ run: { sent: number; failed: number }; inbox: { replies: number; bounces: number } }>("/api/admin/run", { method: "POST" })
      toast.success(`Sent ${r.run.sent}${r.run.failed ? `, ${r.run.failed} failed` : ""}. Read ${r.inbox.replies} new replies and ${r.inbox.bounces} bounces.`)
      load()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setRunning(false)
    }
  }

  if (!data) return <div className="space-y-4"><Skeleton className="h-10 w-64" /><Skeleton className="h-28" /><Skeleton className="h-64" /></div>
  const t = data.totals
  const steps = [
    { done: data.setup.has_mailbox, text: "Connect a mailbox", href: "/admin/mailboxes" },
    { done: !data.setup.blockers.some((b) => /name|address/i.test(b)), text: "Add your sender name and postal address (they go in every footer)", href: "/admin/settings" },
    { done: data.people.contacts > 0, text: "Import or add contacts", href: "/admin/contacts" },
    { done: data.setup.has_sequence, text: "Build a sequence", href: "/admin/sequences" },
  ]
  const setupDone = steps.every((s) => s.done) && data.setup.blockers.length === 0
  const maxDay = Math.max(1, ...data.daily.map((d) => d.sent))

  return (
    <div className="space-y-6">
      <PageHeader
        title="Overview"
        description={`The last ${data.days} days of sending.`}
        actions={
          <>
            <select className="h-9 rounded-md border bg-background px-2 text-sm" value={days} onChange={(e) => setDays(Number(e.target.value))} aria-label="Period">
              {[7, 30, 90].map((d) => <option key={d} value={d}>{d} days</option>)}
            </select>
            <Button onClick={runNow} disabled={running}>{running ? <Loader2 className="size-4 animate-spin" /> : <Play className="size-4" />}Run now</Button>
          </>
        }
      />

      {!setupDone && (
        <Card>
          <CardHeader><CardTitle>Get ready to send</CardTitle><CardDescription>Nothing goes out until these are done.</CardDescription></CardHeader>
          <CardContent className="space-y-2">
            {steps.map((s) => (
              <Link key={s.text} href={s.href} className="flex items-center gap-2 text-sm hover:underline">
                {s.done ? <CheckCircle2 className="size-4 text-emerald-600" /> : <Circle className="size-4 text-muted-foreground" />}{s.text}
              </Link>
            ))}
            {data.setup.blockers.map((b) => <p key={b} className="flex items-center gap-2 text-sm text-amber-700"><AlertTriangle className="size-4" />{b}</p>)}
          </CardContent>
        </Card>
      )}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {[
          { label: "Sent", value: compact(t.sent), sub: `${compact(data.people.in_sequences)} people in sequences` },
          { label: "Opened", value: pct(t.opened, t.sent), sub: `${compact(t.opened)} people (machine opens left out)` },
          { label: "Clicked", value: pct(t.clicked, t.sent), sub: `${compact(t.clicked)} people` },
          { label: "Replied", value: pct(t.replied, t.sent), sub: `${compact(data.people.unhandled_replies)} waiting in the inbox` },
          { label: "Bounced", value: pct(t.bounced, t.sent), sub: `${compact(data.people.suppressed)} on do-not-contact` },
        ].map((k) => (
          <Card key={k.label}><CardContent className="p-4">
            <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{k.label}</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums">{k.value}</p>
            <p className="mt-1 text-xs text-muted-foreground">{k.sub}</p>
          </CardContent></Card>
        ))}
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader><CardTitle>Emails sent per day</CardTitle><CardDescription>The dark part of each bar is the emails that got a reply.</CardDescription></CardHeader>
          <CardContent>
            {data.daily.length === 0 ? <p className="text-sm text-muted-foreground">Nothing sent in this period yet.</p> : (
              <div className="flex h-40 items-end gap-1" role="img" aria-label="Emails sent per day">
                {data.daily.map((d) => (
                  <div key={d.day} className="group relative flex h-full flex-1 flex-col justify-end" title={`${d.day}: ${d.sent} sent, ${d.replied} replied`}>
                    <div className="flex flex-col justify-end rounded-t bg-primary/25" style={{ height: `${(d.sent / maxDay) * 100}%` }}>
                      <div className="rounded-t bg-primary" style={{ height: `${d.sent ? (d.replied / d.sent) * 100 : 0}%` }} />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>Replies by meaning</CardTitle><CardDescription>Labelled from the words in each reply.</CardDescription></CardHeader>
          <CardContent className="space-y-2">
            {data.intents.length === 0 ? <p className="text-sm text-muted-foreground">No replies yet.</p> : data.intents.map((i) => (
              <Link key={i.intent} href={`/admin/inbox?intent=${i.intent}`} className="flex items-center justify-between text-sm hover:underline">
                <StatusBadge status={i.intent} /><span className="tabular-nums">{i.n}</span>
              </Link>
            ))}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader><CardTitle>Mailboxes today</CardTitle><CardDescription>Each mailbox sends up to its cap for the day. With warm-up on, the cap grows over the first weeks.</CardDescription></CardHeader>
        <CardContent className="space-y-3">
          {data.mailboxes.length === 0 ? <p className="text-sm text-muted-foreground">No mailbox yet. <Link className="underline" href="/admin/mailboxes">Connect one</Link>.</p> : data.mailboxes.map((m) => (
            <div key={m.id} className="space-y-1">
              <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <span className="flex items-center gap-2 font-medium">{m.from_email}<StatusBadge status={m.status} />{m.warmup && <span className="text-xs text-muted-foreground">warming up</span>}</span>
                <span className="tabular-nums text-muted-foreground">{m.sent_today} / {m.cap_today}</span>
              </div>
              <div className="h-1.5 overflow-hidden rounded bg-muted"><div className="h-full bg-primary" style={{ width: `${Math.min(100, (m.sent_today / Math.max(1, m.cap_today)) * 100)}%` }} /></div>
              {(m.paused_reason || m.last_error || m.imap_error) && <p className="text-xs text-amber-700">{m.paused_reason || m.last_error || m.imap_error}</p>}
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  )
}
