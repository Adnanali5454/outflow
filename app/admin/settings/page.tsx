"use client"
import { useEffect, useState } from "react"
import { CheckCircle2, Loader2, XCircle } from "lucide-react"
import { toast } from "sonner"

import { api } from "@/components/app/api"
import { PageHeader } from "@/components/app/page-header"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Skeleton } from "@/components/ui/skeleton"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"

interface Settings {
  sender_name: string; postal_address: string; footer_note: string; track_opens: boolean; alert_email: string
  alert_on_reply: boolean; alert_on_click: boolean; default_timezone: string
}
interface Env { webhooks: number; webhook_events: string[]; api_enabled: boolean; alert_email_env: boolean; system_smtp: boolean; cron: boolean; tracking_secret: boolean }

function Check({ ok, children }: { ok: boolean; children: React.ReactNode }) {
  return <li className="flex items-start gap-2 text-sm">{ok ? <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-600" /> : <XCircle className="mt-0.5 size-4 shrink-0 text-muted-foreground" />}<span>{children}</span></li>
}

export default function SettingsPage() {
  const [s, setS] = useState<Settings | null>(null)
  const [env, setEnv] = useState<Env | null>(null)
  const [saving, setSaving] = useState(false)
  useEffect(() => {
    api<{ settings: Settings; env: Env }>("/api/admin/settings").then((r) => { setS(r.settings); setEnv(r.env) }).catch((e) => toast.error(e.message))
  }, [])

  async function save(e: React.FormEvent) {
    e.preventDefault()
    if (!s) return
    setSaving(true)
    try {
      const r = await api<{ settings: Settings }>("/api/admin/settings", { method: "PUT", json: s })
      setS(r.settings)
      toast.success("Settings saved")
    } catch (err) {
      toast.error((err as Error).message)
    } finally {
      setSaving(false)
    }
  }

  if (!s || !env) return <Skeleton className="h-96" />
  const set = (patch: Partial<Settings>) => setS({ ...s, ...patch })
  const zones = typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : []

  return (
    <form onSubmit={save} className="space-y-6">
      <PageHeader title="Settings" actions={<Button type="submit" disabled={saving}>{saving && <Loader2 className="size-4 animate-spin" />}Save</Button>} />
      <Card>
        <CardHeader><CardTitle>Footer</CardTitle><CardDescription>Every email ends with this footer and an unsubscribe link. Sending stays off until the name and address are filled in.</CardDescription></CardHeader>
        <CardContent className="grid gap-4 md:grid-cols-2">
          <div className="space-y-1.5"><Label htmlFor="sender_name">Company or sender name</Label><Input id="sender_name" value={s.sender_name} onChange={(e) => set({ sender_name: e.target.value })} placeholder="Example Ltd" /></div>
          <div className="space-y-1.5"><Label htmlFor="footer_note">Why they hear from you (optional)</Label><Input id="footer_note" value={s.footer_note} onChange={(e) => set({ footer_note: e.target.value })} placeholder="You are getting this because you run operations at a growing team." /></div>
          <div className="space-y-1.5 md:col-span-2"><Label htmlFor="postal_address">Postal address</Label><Textarea id="postal_address" rows={2} value={s.postal_address} onChange={(e) => set({ postal_address: e.target.value })} placeholder="1 Example Street, Example City" /></div>
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle>Tracking and time</CardTitle></CardHeader>
        <CardContent className="grid gap-4 md:grid-cols-2">
          <label className="flex items-start gap-3 text-sm"><Switch checked={s.track_opens} onCheckedChange={(v) => set({ track_opens: v })} /><span><span className="font-medium">Count opens</span><br /><span className="text-muted-foreground">Adds a 1x1 image. Clicks, replies and bounces are counted either way. Opens are a weak signal: Apple Mail and some company filters load every image.</span></span></label>
          <div className="space-y-1.5">
            <Label htmlFor="tz">Default time zone</Label>
            <select id="tz" className="h-9 w-full rounded-md border bg-background px-2 text-sm" value={s.default_timezone} onChange={(e) => set({ default_timezone: e.target.value })}>
              <option value="">UTC</option>
              {zones.map((z) => <option key={z} value={z}>{z}</option>)}
            </select>
            <p className="text-xs text-muted-foreground">Used for people whose time zone is not known (from their own field or their country), and for each sequence&apos;s daily cap.</p>
          </div>
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle>Alerts</CardTitle><CardDescription>Short emails to you when something needs a person. Sent through the system SMTP if set, otherwise through your first active mailbox.</CardDescription></CardHeader>
        <CardContent className="grid gap-4 md:grid-cols-3">
          <div className="space-y-1.5"><Label htmlFor="alert_email">Send alerts to</Label><Input id="alert_email" type="email" value={s.alert_email} onChange={(e) => set({ alert_email: e.target.value })} placeholder={env.alert_email_env ? "ALERT_EMAIL is set" : "you@example.com"} /></div>
          <label className="flex items-center gap-3 text-sm"><Switch checked={s.alert_on_reply} onCheckedChange={(v) => set({ alert_on_reply: v })} />On every reply</label>
          <label className="flex items-center gap-3 text-sm"><Switch checked={s.alert_on_click} onCheckedChange={(v) => set({ alert_on_click: v })} />On a person&apos;s first click</label>
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle>Server setup</CardTitle><CardDescription>These come from environment variables, so they are read only here.</CardDescription></CardHeader>
        <CardContent>
          <ul className="space-y-2">
            <Check ok={env.cron}>CRON_SECRET is set, so a scheduler can call /api/cron/run and /api/cron/inbox.</Check>
            <Check ok={env.tracking_secret}>A signing secret is set (OUTFLOW_SECRET or SESSION_SECRET), so tracking and unsubscribe links work.</Check>
            <Check ok={env.api_enabled}>OUTFLOW_API_KEY is set, so the public API at /api/v1 is on.</Check>
            <Check ok={env.webhooks > 0}>{env.webhooks > 0 ? `Webhooks go to ${env.webhooks} URL(s)` : "No webhook URL (OUTFLOW_WEBHOOK_URL)"}. Events: {env.webhook_events.join(", ")}.</Check>
            <Check ok={env.system_smtp}>System SMTP (SMTP_HOST) for alerts and sign-in mail.</Check>
          </ul>
        </CardContent>
      </Card>
    </form>
  )
}
