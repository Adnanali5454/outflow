"use client"
import { useEffect, useState } from "react"
import { Plus, Trash2 } from "lucide-react"
import { toast } from "sonner"

import { api } from "@/components/app/api"
import { PageHeader } from "@/components/app/page-header"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Skeleton } from "@/components/ui/skeleton"
import { Switch } from "@/components/ui/switch"
import { STAGE_LABEL, STAGES } from "@/lib/sequence/graph"

interface Rule { id: number; name: string; event: string; url_contains: string | null; points: number; stage_to: string | null; once: boolean; max_times: number | null; active: boolean; fired: number }
const EVENTS = ["opened", "clicked", "replied", "bounced", "unsubscribed"] as const
const blank = { name: "", event: "clicked", url_contains: "", points: 5, stage_to: "", once: false, max_times: "", active: true }

export default function RulesPage() {
  const [rules, setRules] = useState<Rule[] | null>(null)
  const [draft, setDraft] = useState(blank)
  const load = () => api<Rule[]>("/api/admin/rules").then(setRules).catch((e) => toast.error(e.message))
  useEffect(() => { load() }, [])

  const body = (r: typeof blank | Rule) => ({
    name: r.name, event: r.event, url_contains: r.url_contains || null, points: Number(r.points), stage_to: r.stage_to || null,
    once: r.once, max_times: r.max_times ? Number(r.max_times) : null, active: r.active,
  })

  async function save(r: Rule) {
    try {
      await api(`/api/admin/rules/${r.id}`, { method: "PUT", json: body(r) })
      toast.success("Saved")
      load()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }
  async function create(e: React.FormEvent) {
    e.preventDefault()
    try {
      await api("/api/admin/rules", { method: "POST", json: body(draft) })
      setDraft(blank)
      load()
    } catch (err) {
      toast.error((err as Error).message)
    }
  }
  async function remove(r: Rule) {
    if (!confirm(`Delete the rule "${r.name}"? Points it already gave stay.`)) return
    await api(`/api/admin/rules/${r.id}`, { method: "DELETE" }).then(load).catch((e) => toast.error(e.message))
  }
  const edit = (id: number, patch: Partial<Rule>) => setRules((rs) => rs?.map((x) => (x.id === id ? { ...x, ...patch } : x)) ?? null)

  return (
    <div className="space-y-6">
      <PageHeader title="Scoring" description="Each engagement can add points and move a contact to a later stage. Stages only move forward. Opens from mail scanners and privacy proxies are never scored." />
      <Card>
        <CardHeader><CardTitle>Rules</CardTitle><CardDescription>Change a value, then Save on that row.</CardDescription></CardHeader>
        <CardContent className="space-y-3">
          {!rules ? <Skeleton className="h-40" /> : rules.map((r) => (
            <div key={r.id} className="grid items-center gap-2 rounded-lg border p-3 text-sm md:grid-cols-[1.4fr_120px_1fr_80px_140px_auto]">
              <Input value={r.name} onChange={(e) => edit(r.id, { name: e.target.value })} aria-label="Name" />
              <select className="h-9 rounded-md border bg-background px-2" value={r.event} onChange={(e) => edit(r.id, { event: e.target.value })} aria-label="When">
                {EVENTS.map((ev) => <option key={ev} value={ev}>{ev}</option>)}
              </select>
              <Input value={r.url_contains ?? ""} disabled={r.event !== "clicked"} placeholder="link contains (optional)" onChange={(e) => edit(r.id, { url_contains: e.target.value })} aria-label="Link contains" />
              <Input type="number" value={r.points} onChange={(e) => edit(r.id, { points: Number(e.target.value) })} aria-label="Points" />
              <select className="h-9 rounded-md border bg-background px-2" value={r.stage_to ?? ""} onChange={(e) => edit(r.id, { stage_to: e.target.value || null })} aria-label="Move to stage">
                <option value="">No stage change</option>
                {STAGES.map((s) => <option key={s} value={s}>{STAGE_LABEL[s]}</option>)}
              </select>
              <div className="flex items-center justify-end gap-2">
                <label className="flex items-center gap-1 text-xs"><Switch checked={r.once} onCheckedChange={(v) => edit(r.id, { once: v })} />once</label>
                <label className="flex items-center gap-1 text-xs"><Switch checked={r.active} onCheckedChange={(v) => edit(r.id, { active: v })} />on</label>
                <span className="w-14 text-right text-xs text-muted-foreground">{r.fired} fired</span>
                <Button size="sm" variant="outline" onClick={() => save(r)}>Save</Button>
                <Button size="icon" variant="ghost" onClick={() => remove(r)} aria-label={`Delete ${r.name}`}><Trash2 className="size-4" /></Button>
              </div>
            </div>
          ))}
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle>New rule</CardTitle></CardHeader>
        <CardContent>
          <form onSubmit={create} className="grid items-end gap-2 text-sm md:grid-cols-[1.4fr_120px_1fr_80px_140px_auto]">
            <Input required placeholder="Clicked the pricing page" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} aria-label="Name" />
            <select className="h-9 rounded-md border bg-background px-2" value={draft.event} onChange={(e) => setDraft({ ...draft, event: e.target.value })} aria-label="When">
              {EVENTS.map((ev) => <option key={ev} value={ev}>{ev}</option>)}
            </select>
            <Input disabled={draft.event !== "clicked"} placeholder="/pricing" value={draft.url_contains} onChange={(e) => setDraft({ ...draft, url_contains: e.target.value })} aria-label="Link contains" />
            <Input type="number" value={draft.points} onChange={(e) => setDraft({ ...draft, points: Number(e.target.value) })} aria-label="Points" />
            <select className="h-9 rounded-md border bg-background px-2" value={draft.stage_to} onChange={(e) => setDraft({ ...draft, stage_to: e.target.value })} aria-label="Move to stage">
              <option value="">No stage change</option>
              {STAGES.map((s) => <option key={s} value={s}>{STAGE_LABEL[s]}</option>)}
            </select>
            <Button type="submit"><Plus className="size-4" />Add</Button>
          </form>
        </CardContent>
      </Card>
    </div>
  )
}
