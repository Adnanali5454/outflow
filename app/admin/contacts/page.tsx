"use client"
import Link from "next/link"
import { useCallback, useEffect, useMemo, useState } from "react"
import { Download, Loader2, Plus, Search, Tag, Trash2, Upload, Workflow } from "lucide-react"
import { toast } from "sonner"

import { api, shortDate } from "@/components/app/api"
import { PageHeader } from "@/components/app/page-header"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Skeleton } from "@/components/ui/skeleton"
import { STAGE_LABEL, STAGES } from "@/lib/sequence/graph"

interface Contact {
  id: string; email: string; first_name: string; last_name: string; company: string; title: string; tags: string[]; stage: string; score: number
  unsubscribed_at: string | null; bounced_at: string | null; replied_at: string | null; created_at: string
}
interface ImportResult { rows: number; created: number; updated: number; invalid: number; duplicates: number; suppressed: number; columns: { header: string; to: string }[] }
const STATUSES = [["all", "Everyone"], ["reachable", "Reachable"], ["replied", "Replied"], ["unsubscribed", "Unsubscribed"], ["bounced", "Bounced"]] as const
const PAGE = 50

export default function ContactsPage() {
  const [q, setQ] = useState("")
  const [tag, setTag] = useState("")
  const [stage, setStage] = useState("")
  const [status, setStatus] = useState("all")
  const [offset, setOffset] = useState(0)
  const [data, setData] = useState<{ rows: Contact[]; total: number; tags?: { tag: string; n: number }[] } | null>(null)
  const [tags, setTags] = useState<{ tag: string; n: number }[]>([])
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [allMatching, setAllMatching] = useState(false)
  const [dialog, setDialog] = useState<null | "import" | "add" | "tag" | "untag" | "enroll">(null)

  const filter = useMemo(() => ({ q, tag, stage, status }), [q, tag, stage, status])
  const load = useCallback(() => {
    const p = new URLSearchParams({ ...filter, limit: String(PAGE), offset: String(offset), with_tags: "1" })
    api<{ rows: Contact[]; total: number; tags: { tag: string; n: number }[] }>(`/api/admin/contacts?${p}`)
      .then((r) => { setData(r); setTags(r.tags ?? []) })
      .catch((e) => toast.error(e.message))
  }, [filter, offset])
  useEffect(() => {
    const t = setTimeout(load, 200)
    return () => clearTimeout(t)
  }, [load])
  useEffect(() => { setOffset(0); setSelected(new Set()); setAllMatching(false) }, [filter])

  const target = () => (allMatching ? { filter } : { ids: [...selected] })
  const count = allMatching ? data?.total ?? 0 : selected.size
  const pageIds = data?.rows.map((r) => r.id) ?? []
  const allOnPage = pageIds.length > 0 && pageIds.every((id) => selected.has(id))

  async function bulk(action: "tag" | "untag" | "delete" | "enroll", extra: Record<string, string> = {}) {
    try {
      const r = await api<Record<string, number>>("/api/admin/contacts/bulk", { method: "POST", json: { action, ...target(), ...extra } })
      const msg = action === "delete" ? `Deleted ${r.deleted}.` : action === "enroll" ? `Enrolled ${r.enrolled}. Skipped: ${r.skippedSuppressed} on do-not-contact, ${r.skippedAlready} already in it.` : `Changed ${r.changed}.`
      toast.success(msg)
      setSelected(new Set()); setAllMatching(false); setDialog(null)
      load()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  const exportHref = `/api/admin/contacts/export?${new URLSearchParams({ q, tag, stage })}`

  return (
    <div>
      <PageHeader
        title="Contacts"
        description="One row per email address. Importing an address that exists fills in its blanks and never overwrites."
        actions={<>
          <Button variant="outline" asChild><a href={exportHref}><Download className="size-4" />Export</a></Button>
          <Button variant="outline" onClick={() => setDialog("import")}><Upload className="size-4" />Import CSV</Button>
          <Button onClick={() => setDialog("add")}><Plus className="size-4" />Add</Button>
        </>}
      />
      <div className="mb-4 flex flex-wrap gap-2">
        <div className="relative w-64"><Search className="absolute left-2.5 top-2.5 size-4 text-muted-foreground" /><Input className="pl-8" placeholder="Name, email or company" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search" /></div>
        <select className="h-9 rounded-md border bg-background px-2 text-sm" value={tag} onChange={(e) => setTag(e.target.value)} aria-label="Tag">
          <option value="">Any tag</option>{tags.map((t) => <option key={t.tag} value={t.tag}>{t.tag} ({t.n})</option>)}
        </select>
        <select className="h-9 rounded-md border bg-background px-2 text-sm" value={stage} onChange={(e) => setStage(e.target.value)} aria-label="Stage">
          <option value="">Any stage</option>{STAGES.map((s) => <option key={s} value={s}>{STAGE_LABEL[s]}</option>)}
        </select>
        <select className="h-9 rounded-md border bg-background px-2 text-sm" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status">
          {STATUSES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
      </div>

      {count > 0 && (
        <div className="mb-3 flex flex-wrap items-center gap-2 rounded-lg border bg-background p-2 text-sm">
          <span className="px-2 font-medium">{count} selected</span>
          {!allMatching && allOnPage && data && data.total > pageIds.length && <Button size="sm" variant="link" onClick={() => setAllMatching(true)}>Select all {data.total} that match</Button>}
          <Button size="sm" variant="outline" onClick={() => setDialog("enroll")}><Workflow className="size-4" />Add to sequence</Button>
          <Button size="sm" variant="outline" onClick={() => setDialog("tag")}><Tag className="size-4" />Tag</Button>
          <Button size="sm" variant="outline" onClick={() => setDialog("untag")}>Remove tag</Button>
          <Button size="sm" variant="ghost" onClick={() => confirm(`Delete ${count} contact(s) and their history? This cannot be undone.`) && bulk("delete")}><Trash2 className="size-4" />Delete</Button>
          <Button size="sm" variant="ghost" onClick={() => { setSelected(new Set()); setAllMatching(false) }}>Clear</Button>
        </div>
      )}

      <Card>
        {!data ? <Skeleton className="h-96" /> : data.rows.length === 0 ? (
          <CardContent className="py-16 text-center text-sm text-muted-foreground">No contacts match. Import a CSV with an email column; other columns become fields you can use in emails.</CardContent>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="border-b text-left text-xs uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th className="w-10 p-3"><input type="checkbox" aria-label="Select page" checked={allOnPage} onChange={(e) => { const s = new Set(selected); pageIds.forEach((id) => (e.target.checked ? s.add(id) : s.delete(id))); setSelected(s); setAllMatching(false) }} /></th>
                  <th className="p-3">Person</th><th className="p-3">Company</th><th className="p-3">Tags</th><th className="p-3">Stage</th><th className="p-3 text-right">Score</th><th className="p-3">Added</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {data.rows.map((c) => (
                  <tr key={c.id} className="hover:bg-muted/40">
                    <td className="p-3"><input type="checkbox" aria-label={`Select ${c.email}`} checked={allMatching || selected.has(c.id)} onChange={(e) => { const s = new Set(selected); e.target.checked ? s.add(c.id) : s.delete(c.id); setSelected(s); setAllMatching(false) }} /></td>
                    <td className="p-3">
                      <Link href={`/admin/contacts/${c.id}`} className="font-medium hover:underline">{[c.first_name, c.last_name].filter(Boolean).join(" ") || c.email}</Link>
                      <p className="text-xs text-muted-foreground">{c.email}
                        {c.unsubscribed_at && <span className="ml-2 text-rose-600">unsubscribed</span>}
                        {c.bounced_at && <span className="ml-2 text-rose-600">bounced</span>}
                        {c.replied_at && <span className="ml-2 text-emerald-700">replied</span>}
                      </p>
                    </td>
                    <td className="p-3">{c.company}<p className="text-xs text-muted-foreground">{c.title}</p></td>
                    <td className="p-3"><div className="flex flex-wrap gap-1">{(c.tags ?? []).map((t) => <span key={t} className="rounded bg-muted px-1.5 py-0.5 text-xs">{t}</span>)}</div></td>
                    <td className="p-3">{STAGE_LABEL[c.stage] ?? c.stage}</td>
                    <td className="p-3 text-right tabular-nums">{c.score}</td>
                    <td className="p-3 text-muted-foreground">{shortDate(c.created_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      {data && data.total > PAGE && (
        <div className="mt-3 flex items-center justify-between text-sm text-muted-foreground">
          <span>{offset + 1} to {Math.min(offset + PAGE, data.total)} of {data.total}</span>
          <div className="flex gap-2">
            <Button size="sm" variant="outline" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - PAGE))}>Previous</Button>
            <Button size="sm" variant="outline" disabled={offset + PAGE >= data.total} onClick={() => setOffset(offset + PAGE)}>Next</Button>
          </div>
        </div>
      )}

      <ImportDialog open={dialog === "import"} onClose={() => setDialog(null)} onDone={load} />
      <AddDialog open={dialog === "add"} onClose={() => setDialog(null)} onDone={load} />
      <TagDialog open={dialog === "tag" || dialog === "untag"} remove={dialog === "untag"} count={count} onClose={() => setDialog(null)} onSubmit={(t) => bulk(dialog === "untag" ? "untag" : "tag", { tag: t })} />
      <EnrollDialog open={dialog === "enroll"} count={count} onClose={() => setDialog(null)} onSubmit={(id) => bulk("enroll", { sequence_id: id })} />
    </div>
  )
}

function ImportDialog({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: () => void }) {
  const [file, setFile] = useState<File | null>(null)
  const [tag, setTag] = useState("")
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<ImportResult | null>(null)
  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!file) return
    setBusy(true)
    const form = new FormData()
    form.append("file", file)
    if (tag) form.append("tag", tag)
    try {
      setResult(await api<ImportResult>("/api/admin/contacts/import", { method: "POST", body: form }))
      onDone()
    } catch (err) {
      toast.error((err as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) { onClose(); setResult(null); setFile(null) } }}>
      <DialogContent>
        <DialogHeader><DialogTitle>Import a CSV</DialogTitle><DialogDescription>Needs an email column. Common headers (First name, Company, Job title, Country, Time zone, Tags) are matched for you; every other column becomes a custom field. Up to 20,000 rows.</DialogDescription></DialogHeader>
        {result ? (
          <div className="space-y-2 text-sm">
            <p>{result.rows} rows read: <strong>{result.created} new</strong>, {result.updated} updated, {result.duplicates} repeated in the file, {result.invalid} without a valid email.</p>
            {result.suppressed > 0 && <p className="text-amber-700">{result.suppressed} are on the do-not-contact list. They were imported but will never be emailed.</p>}
            <p className="text-xs text-muted-foreground">Columns: {result.columns.map((c) => `${c.header} → ${c.to}`).join(", ")}</p>
          </div>
        ) : (
          <form id="import" onSubmit={submit} className="space-y-3">
            <Input type="file" accept=".csv,text/csv" onChange={(e) => setFile(e.target.files?.[0] ?? null)} aria-label="CSV file" />
            <div className="space-y-1.5"><Label htmlFor="imp-tag">Tag everyone in this file (optional)</Label><Input id="imp-tag" value={tag} onChange={(e) => setTag(e.target.value)} placeholder="webinar-march" /></div>
          </form>
        )}
        <DialogFooter>
          {result ? <Button onClick={() => { onClose(); setResult(null); setFile(null) }}>Done</Button> : <Button type="submit" form="import" disabled={!file || busy}>{busy && <Loader2 className="size-4 animate-spin" />}Import</Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function AddDialog({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: () => void }) {
  const [f, setF] = useState({ email: "", first_name: "", last_name: "", company: "", title: "", country: "", tags: "" })
  async function submit(e: React.FormEvent) {
    e.preventDefault()
    try {
      const r = await api<{ created: boolean }>("/api/admin/contacts", { method: "POST", json: { ...f, tags: f.tags.split(",").map((t) => t.trim()).filter(Boolean) } })
      toast.success(r.created ? "Contact added" : "That address existed; blanks were filled in")
      setF({ email: "", first_name: "", last_name: "", company: "", title: "", country: "", tags: "" })
      onClose()
      onDone()
    } catch (err) {
      toast.error((err as Error).message)
    }
  }
  const field = (k: keyof typeof f, label: string, type = "text") => (
    <div className="space-y-1.5"><Label htmlFor={`add-${k}`}>{label}</Label><Input id={`add-${k}`} type={type} required={k === "email"} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} /></div>
  )
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader><DialogTitle>Add a contact</DialogTitle></DialogHeader>
        <form id="add" onSubmit={submit} className="grid gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2">{field("email", "Email", "email")}</div>
          {field("first_name", "First name")}{field("last_name", "Last name")}{field("company", "Company")}{field("title", "Job title")}{field("country", "Country")}{field("tags", "Tags, comma separated")}
        </form>
        <DialogFooter><Button type="submit" form="add">Add</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function TagDialog({ open, remove, count, onClose, onSubmit }: { open: boolean; remove: boolean; count: number; onClose: () => void; onSubmit: (tag: string) => void }) {
  const [tag, setTag] = useState("")
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader><DialogTitle>{remove ? "Remove a tag" : "Add a tag"}</DialogTitle><DialogDescription>{count} contact(s).</DialogDescription></DialogHeader>
        <Input value={tag} onChange={(e) => setTag(e.target.value)} placeholder="tag" aria-label="Tag" />
        <DialogFooter><Button disabled={!tag.trim()} onClick={() => onSubmit(tag.trim())}>{remove ? "Remove" : "Add"}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function EnrollDialog({ open, count, onClose, onSubmit }: { open: boolean; count: number; onClose: () => void; onSubmit: (sequenceId: string) => void }) {
  const [seqs, setSeqs] = useState<{ id: string; name: string; status: string }[]>([])
  const [id, setId] = useState("")
  useEffect(() => {
    if (open) api<{ sequences: { id: string; name: string; status: string }[] }>("/api/admin/sequences").then((r) => setSeqs(r.sequences)).catch(() => {})
  }, [open])
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader><DialogTitle>Add to a sequence</DialogTitle><DialogDescription>{count} contact(s). People on the do-not-contact list, or already in the sequence, are skipped. Nothing is sent until the sequence is active.</DialogDescription></DialogHeader>
        <select className="h-9 rounded-md border bg-background px-2 text-sm" value={id} onChange={(e) => setId(e.target.value)} aria-label="Sequence">
          <option value="">Choose a sequence</option>{seqs.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.status})</option>)}
        </select>
        <DialogFooter><Button disabled={!id} onClick={() => onSubmit(id)}>Enroll</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
