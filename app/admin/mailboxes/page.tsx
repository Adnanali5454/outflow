"use client"
import { useEffect, useState } from "react"
import { Loader2, Pause, Pencil, Play, Plug, Plus, Trash2 } from "lucide-react"
import { toast } from "sonner"

import { api, timeAgo } from "@/components/app/api"
import { PageHeader } from "@/components/app/page-header"
import { StatusBadge } from "@/components/app/status-badge"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Skeleton } from "@/components/ui/skeleton"
import { Switch } from "@/components/ui/switch"

interface Mailbox {
  id: string; from_name: string; from_email: string; reply_to: string | null; smtp_host: string; smtp_port: number; smtp_user: string
  imap_host: string | null; imap_port: number; imap_user: string | null; daily_limit: number; warmup: boolean; started_at: string
  status: "active" | "paused"; paused_reason: string | null; imap_checked_at: string | null; imap_error: string | null; last_error: string | null
  has_smtp_password: boolean; has_imap: boolean; sent_today: number; cap_today: number
}
type Form = { from_name: string; from_email: string; reply_to: string; smtp_host: string; smtp_port: number; smtp_user: string; smtp_pass: string; imap_host: string; imap_port: number; imap_user: string; imap_pass: string; daily_limit: number; warmup: boolean }
const EMPTY: Form = { from_name: "", from_email: "", reply_to: "", smtp_host: "", smtp_port: 587, smtp_user: "", smtp_pass: "", imap_host: "", imap_port: 993, imap_user: "", imap_pass: "", daily_limit: 50, warmup: true }

export default function MailboxesPage() {
  const [rows, setRows] = useState<Mailbox[] | null>(null)
  const [editing, setEditing] = useState<{ id: string | null; form: Form } | null>(null)
  const [saving, setSaving] = useState(false)
  const [testing, setTesting] = useState<string | null>(null)
  const load = () => api<Mailbox[]>("/api/admin/mailboxes").then(setRows).catch((e) => toast.error(e.message))
  useEffect(() => { load() }, [])

  const openEdit = (m?: Mailbox) => setEditing({
    id: m?.id ?? null,
    form: m ? { ...EMPTY, ...m, reply_to: m.reply_to ?? "", imap_host: m.imap_host ?? "", imap_user: m.imap_user ?? "", smtp_pass: "", imap_pass: "" } : EMPTY,
  })

  async function save(e: React.FormEvent) {
    e.preventDefault()
    if (!editing) return
    setSaving(true)
    const f = editing.form
    const json = { ...f, reply_to: f.reply_to || null, imap_host: f.imap_host || null, imap_user: f.imap_user || null, smtp_pass: f.smtp_pass || undefined, imap_pass: f.imap_pass || undefined }
    try {
      await api(editing.id ? `/api/admin/mailboxes/${editing.id}` : "/api/admin/mailboxes", { method: editing.id ? "PATCH" : "POST", json })
      toast.success("Mailbox saved. Use Test to check the login.")
      setEditing(null)
      load()
    } catch (err) {
      toast.error((err as Error).message)
    } finally {
      setSaving(false)
    }
  }

  async function test(m: Mailbox) {
    setTesting(m.id)
    try {
      const r = await api<{ smtp: string; imap: string | null }>(`/api/admin/mailboxes/${m.id}/test`, { method: "POST" })
      const ok = r.smtp === "ok" && (r.imap === null || r.imap === "ok")
      const msg = `SMTP: ${r.smtp === "ok" ? "signed in" : r.smtp}. IMAP: ${r.imap === null ? "not set up" : r.imap === "ok" ? "signed in" : r.imap}.`
      ok ? toast.success(msg) : toast.error(msg)
      load()
    } catch (err) {
      toast.error((err as Error).message)
    } finally {
      setTesting(null)
    }
  }

  async function toggle(m: Mailbox) {
    await api(`/api/admin/mailboxes/${m.id}`, { method: "PATCH", json: { status: m.status === "active" ? "paused" : "active" } }).then(load).catch((e) => toast.error(e.message))
  }
  async function remove(m: Mailbox) {
    if (!confirm(`Remove ${m.from_email}? Its history stays. Later emails, including follow-ups to threads it started, go out from your other mailboxes as new emails.`)) return
    await api(`/api/admin/mailboxes/${m.id}`, { method: "DELETE" }).then(load).catch((e) => toast.error(e.message))
  }

  const f = editing?.form
  const set = (patch: Partial<Form>) => editing && setEditing({ ...editing, form: { ...editing.form, ...patch } })

  return (
    <div className="space-y-6">
      <PageHeader title="Mailboxes" description="The addresses Outflow sends from. Any provider with SMTP works; add IMAP so replies and bounces are read and sequences stop on their own." actions={<Button onClick={() => openEdit()}><Plus className="size-4" />Add mailbox</Button>} />
      {!rows ? <Skeleton className="h-48" /> : rows.length === 0 ? (
        <Card><CardContent className="py-12 text-center text-sm text-muted-foreground">No mailbox yet. Use an address on a domain you own, with SPF, DKIM and DMARC set up, and preferably not your main domain.</CardContent></Card>
      ) : rows.map((m) => (
        <Card key={m.id}><CardContent className="space-y-3 p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="flex items-center gap-2 font-medium">{m.from_name ? `${m.from_name} <${m.from_email}>` : m.from_email}<StatusBadge status={m.status} /></p>
              <p className="text-xs text-muted-foreground">SMTP {m.smtp_host}:{m.smtp_port} · {m.has_imap ? `IMAP ${m.imap_host}, read ${timeAgo(m.imap_checked_at)}` : "IMAP not set up: replies will not be read"}</p>
            </div>
            <div className="flex gap-1">
              <Button size="sm" variant="outline" onClick={() => test(m)} disabled={testing === m.id}>{testing === m.id ? <Loader2 className="size-4 animate-spin" /> : <Plug className="size-4" />}Test</Button>
              <Button size="sm" variant="outline" onClick={() => toggle(m)}>{m.status === "active" ? <><Pause className="size-4" />Pause</> : <><Play className="size-4" />Resume</>}</Button>
              <Button size="icon" variant="ghost" onClick={() => openEdit(m)} aria-label="Edit"><Pencil className="size-4" /></Button>
              <Button size="icon" variant="ghost" onClick={() => remove(m)} aria-label="Remove"><Trash2 className="size-4" /></Button>
            </div>
          </div>
          <div className="text-sm">
            <div className="mb-1 flex justify-between text-xs text-muted-foreground"><span>Today {m.warmup ? "(warming up)" : ""}</span><span className="tabular-nums">{m.sent_today} of {m.cap_today}</span></div>
            <div className="h-1.5 overflow-hidden rounded bg-muted"><div className="h-full bg-primary" style={{ width: `${Math.min(100, (m.sent_today / Math.max(1, m.cap_today)) * 100)}%` }} /></div>
          </div>
          {(m.paused_reason || m.last_error || m.imap_error) && (
            <Alert variant="destructive"><AlertDescription>{[m.paused_reason, m.last_error, m.imap_error && `IMAP: ${m.imap_error}`].filter(Boolean).join(" · ")}</AlertDescription></Alert>
          )}
        </CardContent></Card>
      ))}

      <Dialog open={!!editing} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent className="max-h-[calc(100vh-4rem)] max-w-2xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editing?.id ? "Edit mailbox" : "Add a mailbox"}</DialogTitle>
            <DialogDescription>For Google Workspace or Microsoft 365 use an app password. Passwords are encrypted at rest and never shown again.</DialogDescription>
          </DialogHeader>
          {f && (
            <form id="mailbox" onSubmit={save} className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5"><Label htmlFor="from_name">From name</Label><Input id="from_name" value={f.from_name} onChange={(e) => set({ from_name: e.target.value })} placeholder="Alex from Example" /></div>
              <div className="space-y-1.5"><Label htmlFor="from_email">From address</Label><Input id="from_email" type="email" required value={f.from_email} onChange={(e) => set({ from_email: e.target.value, smtp_user: f.smtp_user || e.target.value })} /></div>
              <div className="space-y-1.5"><Label htmlFor="smtp_host">SMTP host</Label><Input id="smtp_host" required value={f.smtp_host} onChange={(e) => set({ smtp_host: e.target.value })} placeholder="smtp.example.com" /></div>
              <div className="space-y-1.5"><Label htmlFor="smtp_port">SMTP port</Label><Input id="smtp_port" type="number" value={f.smtp_port} onChange={(e) => set({ smtp_port: Number(e.target.value) })} /></div>
              <div className="space-y-1.5"><Label htmlFor="smtp_user">SMTP user</Label><Input id="smtp_user" required value={f.smtp_user} onChange={(e) => set({ smtp_user: e.target.value })} /></div>
              <div className="space-y-1.5"><Label htmlFor="smtp_pass">SMTP password</Label><Input id="smtp_pass" type="password" autoComplete="new-password" required={!editing?.id} value={f.smtp_pass} onChange={(e) => set({ smtp_pass: e.target.value })} placeholder={editing?.id ? "Leave empty to keep" : ""} /></div>
              <div className="space-y-1.5"><Label htmlFor="imap_host">IMAP host (for replies)</Label><Input id="imap_host" value={f.imap_host} onChange={(e) => set({ imap_host: e.target.value })} placeholder={f.smtp_host ? f.smtp_host.replace(/^smtp/i, "imap") : "imap.example.com"} /></div>
              <div className="space-y-1.5"><Label htmlFor="imap_port">IMAP port</Label><Input id="imap_port" type="number" value={f.imap_port} onChange={(e) => set({ imap_port: Number(e.target.value) })} /></div>
              <div className="space-y-1.5"><Label htmlFor="imap_user">IMAP user</Label><Input id="imap_user" value={f.imap_user} onChange={(e) => set({ imap_user: e.target.value })} placeholder="same as SMTP" /></div>
              <div className="space-y-1.5"><Label htmlFor="imap_pass">IMAP password</Label><Input id="imap_pass" type="password" autoComplete="new-password" value={f.imap_pass} onChange={(e) => set({ imap_pass: e.target.value })} placeholder="same as SMTP" /></div>
              <div className="space-y-1.5"><Label htmlFor="reply_to">Reply-to (optional)</Label><Input id="reply_to" type="email" value={f.reply_to} onChange={(e) => set({ reply_to: e.target.value })} /></div>
              <div className="space-y-1.5"><Label htmlFor="daily_limit">Most emails a day</Label><Input id="daily_limit" type="number" min={1} max={2000} value={f.daily_limit} onChange={(e) => set({ daily_limit: Number(e.target.value) })} /></div>
              <label className="flex items-start gap-3 text-sm sm:col-span-2"><Switch checked={f.warmup} onCheckedChange={(v) => set({ warmup: v })} /><span><span className="font-medium">Warm up</span><br /><span className="text-muted-foreground">Start at 20 a day and reach the limit over three weeks (20, then 30 from day 7, 45 from day 14, 60 from day 21). Turn off for a mailbox that already sends a lot.</span></span></label>
            </form>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditing(null)}>Cancel</Button>
            <Button type="submit" form="mailbox" disabled={saving}>{saving && <Loader2 className="size-4 animate-spin" />}Save</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
