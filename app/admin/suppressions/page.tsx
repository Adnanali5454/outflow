"use client"
import { useCallback, useEffect, useState } from "react"
import { Loader2, Search, Trash2 } from "lucide-react"
import { toast } from "sonner"

import { api, shortDate } from "@/components/app/api"
import { PageHeader } from "@/components/app/page-header"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Skeleton } from "@/components/ui/skeleton"
import { Textarea } from "@/components/ui/textarea"

interface Row { kind: "email" | "domain"; value: string; reason: string; source: string | null; created_at: string }

export default function SuppressionsPage() {
  const [q, setQ] = useState("")
  const [data, setData] = useState<{ rows: Row[]; total: number } | null>(null)
  const [kind, setKind] = useState<"email" | "domain">("email")
  const [value, setValue] = useState("")
  const [reason, setReason] = useState("")
  const [saving, setSaving] = useState(false)

  const load = useCallback(() => {
    api<{ rows: Row[]; total: number }>(`/api/admin/suppressions?q=${encodeURIComponent(q)}`).then(setData).catch((e) => toast.error(e.message))
  }, [q])
  useEffect(() => {
    const t = setTimeout(load, 250)
    return () => clearTimeout(t)
  }, [load])

  async function add(e: React.FormEvent) {
    e.preventDefault()
    setSaving(true)
    try {
      const r = await api<{ added: number; invalid: number }>("/api/admin/suppressions", { method: "POST", json: { kind, value, reason: reason || "manual" } })
      toast.success(`Added ${r.added}${r.invalid ? `, ${r.invalid} not valid` : ""}.`)
      setValue("")
      load()
    } catch (err) {
      toast.error((err as Error).message)
    } finally {
      setSaving(false)
    }
  }

  async function remove(r: Row) {
    if (!confirm(`Take ${r.value} off the list? Outflow may write to it again.`)) return
    try {
      await api(`/api/admin/suppressions?kind=${r.kind}&value=${encodeURIComponent(r.value)}`, { method: "DELETE" })
      load()
    } catch (err) {
      toast.error((err as Error).message)
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader title="Do not contact" description="Nobody on this list gets an email, whatever sequence they are in. Unsubscribes, bounces and spam complaints land here on their own." />
      <Card>
        <CardHeader><CardTitle>Add to the list</CardTitle><CardDescription>One per line, or separated by commas. A domain blocks everyone at it.</CardDescription></CardHeader>
        <CardContent>
          <form onSubmit={add} className="grid gap-4 md:grid-cols-[160px_1fr_220px_auto] md:items-end">
            <div className="space-y-1.5">
              <Label htmlFor="kind">Type</Label>
              <select id="kind" className="h-9 w-full rounded-md border bg-background px-2 text-sm" value={kind} onChange={(e) => setKind(e.target.value as "email" | "domain")}>
                <option value="email">Email address</option><option value="domain">Whole domain</option>
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="value">{kind === "email" ? "Addresses" : "Domains"}</Label>
              <Textarea id="value" rows={2} value={value} onChange={(e) => setValue(e.target.value)} placeholder={kind === "email" ? "someone@example.com" : "example.com"} required />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="reason">Reason</Label>
              <Input id="reason" maxLength={60} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="asked to be removed" />
            </div>
            <Button type="submit" disabled={saving || !value.trim()}>{saving && <Loader2 className="size-4 animate-spin" />}Add</Button>
          </form>
        </CardContent>
      </Card>
      <Card>
        <CardHeader className="flex-row items-center justify-between gap-4 space-y-0">
          <CardTitle>{data ? `${data.total} on the list` : "The list"}</CardTitle>
          <div className="relative w-64"><Search className="absolute left-2.5 top-2.5 size-4 text-muted-foreground" /><Input className="pl-8" placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search" /></div>
        </CardHeader>
        <CardContent>
          {!data ? <Skeleton className="h-40" /> : data.rows.length === 0 ? <p className="text-sm text-muted-foreground">Nobody yet.</p> : (
            <div className="divide-y text-sm">
              {data.rows.map((r) => (
                <div key={`${r.kind}:${r.value}`} className="flex items-center justify-between gap-3 py-2">
                  <div className="min-w-0">
                    <p className="truncate font-medium">{r.kind === "domain" ? `@${r.value}` : r.value}</p>
                    <p className="text-xs text-muted-foreground">{r.reason}{r.source ? ` · ${r.source}` : ""} · {shortDate(r.created_at)}</p>
                  </div>
                  <Button size="icon" variant="ghost" onClick={() => remove(r)} aria-label={`Remove ${r.value}`}><Trash2 className="size-4" /></Button>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
