"use client"
import "@xyflow/react/dist/style.css"

import { Background, Controls, Handle, MarkerType, Position, ReactFlow, addEdge, useEdgesState, useNodesState, type Connection, type Edge, type Node, type NodeProps } from "@xyflow/react"
import { useCallback, useMemo, useState } from "react"
import { Loader2, Pause, Play, Save, Trash2 } from "lucide-react"
import { toast } from "sonner"

import { api, when } from "@/components/app/api"
import { EmailPreview, WRITING_HELP } from "@/components/app/email-preview"
import { StatusBadge } from "@/components/app/status-badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"
import { NODE_LABEL, STAGE_LABEL, STAGES, validateGraph, type NodeType, type SequenceEdge, type SequenceGraph, type SequenceNode, type SequenceSettings } from "@/lib/sequence/graph"
import { cn } from "@/lib/utils"

export interface StepStat { sent: number; opened: number; clicked: number; replied: number; bounced: number; failed: number }
export interface SequenceData {
  id: string; name: string; description: string; status: string; paused_reason: string | null; graph: SequenceGraph; settings: SequenceSettings
  mailbox_id: string | null; auto_tag: string | null; auto_per_day: number; errors: string[]
  stats: { waiting: Record<string, number>; steps: Record<string, StepStat>; states: Record<string, number> }
}
interface Props {
  sequence: SequenceData
  templates: { id: string; name: string }[]
  mailboxes: { id: string; from_email: string }[]
  onChanged: () => void
}

type StepData = { node: SequenceNode; templates: Props["templates"]; stat?: StepStat; waiting: number }
type StepNode = Node<StepData, "step">

const ADDABLE: NodeType[] = ["email", "wait", "if", "split", "set_stage", "add_score", "add_tag", "notify", "webhook", "stop"]
const COLOR: Partial<Record<NodeType, string>> = {
  email: "border-blue-400 bg-blue-50", wait: "border-zinc-300 bg-zinc-50", if: "border-amber-400 bg-amber-50", split: "border-amber-400 bg-amber-50", stop: "border-rose-300 bg-rose-50",
}
const verb = (e?: string) => (e === "replied" ? "reply" : e === "opened" ? "open" : "click")

function summary(n: SequenceNode, templates: Props["templates"]): string {
  const c = n.config
  switch (n.type) {
    case "email": return `${c.same_thread ? "Reply in thread: " : ""}${c.template_id ? templates.find((t) => t.id === c.template_id)?.name ?? "A deleted template" : c.subject || (c.same_thread ? "(same subject)" : "No subject yet")}`
    case "wait": return c.wait?.until_event ? `Until they ${verb(c.wait.until_event)}, at most ${c.wait.timeout_value ?? "?"} ${c.wait.timeout_unit ?? "days"}` : `${c.wait?.value ?? 0} ${c.wait?.unit ?? "days"}${c.wait?.until_hour !== undefined ? `, then until ${c.wait.until_hour}:00` : ""}`
    case "if": return c.condition?.kind === "message" ? `Did they ${verb(c.condition.event)}?` : c.condition ? `${c.condition.field} ${c.condition.op} ${c.condition.value ?? ""}` : "Set a condition"
    case "split": return `${c.percent_a ?? 50}% A, the rest B`
    case "set_stage": return STAGE_LABEL[c.stage ?? ""] ?? "Pick a stage"
    case "add_score": return `${(c.points ?? 0) > 0 ? "+" : ""}${c.points ?? 0} points`
    case "add_tag": return c.tag || "Name the tag"
    case "notify": return (c.message ?? "").slice(0, 40) || "Write the alert"
    case "webhook": return c.url || "https://..."
    case "stop": return "The end for everyone who gets here"
  }
}

function StepNodeView({ data, selected }: NodeProps<StepNode>) {
  const n = data.node
  const branches = n.type === "if" ? [["yes", "Yes"], ["no", "No"]] : n.type === "split" ? [["a", "A"], ["b", "B"]] : null
  return (
    <div className={cn("w-60 rounded-lg border-2 px-3 py-2 text-left shadow-sm", COLOR[n.type] ?? "border-zinc-300 bg-white", selected && "ring-2 ring-primary")}>
      <Handle type="target" position={Position.Top} />
      <div className="flex items-center justify-between">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-zinc-600">{NODE_LABEL[n.type]}</p>
        {data.waiting > 0 && <span className="rounded-full bg-zinc-900 px-1.5 text-[10px] font-medium text-white" title="People at this step now">{data.waiting}</span>}
      </div>
      <p className="mt-0.5 truncate text-sm text-zinc-900">{summary(n, data.templates)}</p>
      {data.stat && <p className="mt-1 text-[11px] text-zinc-600">{data.stat.sent} sent · {data.stat.opened} opened · {data.stat.clicked} clicked · {data.stat.replied} replied</p>}
      {branches ? (
        <>
          <div className="mt-2 flex justify-between text-[11px] font-medium text-zinc-600">{branches.map(([, l]) => <span key={l}>{l}</span>)}</div>
          {branches.map(([id], i) => <Handle key={id} id={id} type="source" position={Position.Bottom} style={{ left: i === 0 ? "25%" : "75%" }} />)}
        </>
      ) : n.type !== "stop" ? <Handle type="source" position={Position.Bottom} /> : null}
    </div>
  )
}
const nodeTypes = { step: StepNodeView }

function toFlow(g: SequenceGraph, s: Props["sequence"]["stats"], templates: Props["templates"]): { nodes: StepNode[]; edges: Edge[] } {
  return {
    nodes: g.nodes.map((n, i) => ({ id: n.id, type: "step" as const, position: n.position ?? { x: 0, y: i * 150 }, data: { node: n, templates, stat: n.type === "email" ? s.steps[n.id] : undefined, waiting: s.waiting[n.id] ?? 0 } })),
    edges: g.edges.map((e, i) => ({ id: e.id ?? `e${i}-${e.from}-${e.to}`, source: e.from, target: e.to, sourceHandle: e.label ?? null, label: e.label?.toUpperCase(), markerEnd: { type: MarkerType.ArrowClosed } })),
  }
}

export function SequenceEditor({ sequence, templates, mailboxes, onChanged }: Props) {
  const initial = useMemo(() => toFlow(sequence.graph, sequence.stats, templates), [sequence, templates])
  const [nodes, setNodes, onNodesChange] = useNodesState<StepNode>(initial.nodes)
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>(initial.edges)
  const [name, setName] = useState(sequence.name)
  const [settings, setSettings] = useState<SequenceSettings>(sequence.settings ?? {})
  const [mailboxId, setMailboxId] = useState(sequence.mailbox_id ?? "")
  const [autoTag, setAutoTag] = useState(sequence.auto_tag ?? "")
  const [autoPerDay, setAutoPerDay] = useState(sequence.auto_per_day ?? 0)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [dirty, setDirty] = useState(false)

  const graph = useCallback((): SequenceGraph => ({
    nodes: nodes.map((n) => ({ ...n.data.node, position: { x: Math.round(n.position.x), y: Math.round(n.position.y) } })),
    edges: edges.map((e) => ({ id: e.id, from: e.source, to: e.target, ...(e.sourceHandle ? { label: e.sourceHandle as SequenceEdge["label"] } : {}) })),
  }), [nodes, edges])
  const problems = useMemo(() => validateGraph(graph()), [graph])

  const selected = nodes.find((n) => n.id === selectedId)?.data.node ?? null
  const patchConfig = (id: string, c: Partial<SequenceNode["config"]>) => {
    setDirty(true)
    setNodes((ns) => ns.map((n) => (n.id === id ? { ...n, data: { ...n.data, node: { ...n.data.node, config: { ...n.data.node.config, ...c } } } } : n)))
  }
  const onConnect = useCallback((c: Connection) => {
    setDirty(true)
    setEdges((es) => {
      // One way out of an ordinary step and one per branch: a new connection replaces the old one from the same handle.
      const rest = es.filter((e) => !(e.source === c.source && (e.sourceHandle ?? null) === (c.sourceHandle ?? null)))
      return addEdge({ ...c, label: c.sourceHandle?.toUpperCase(), markerEnd: { type: MarkerType.ArrowClosed } }, rest)
    })
  }, [setEdges])

  function addStep(type: NodeType) {
    const id = `n${Date.now().toString(36)}`
    const maxY = nodes.reduce((m, n) => Math.max(m, n.position.y), -150)
    const config: SequenceNode["config"] =
      type === "wait" ? { wait: { value: 3, unit: "days" } } : type === "split" ? { percent_a: 50 } : type === "if" ? { condition: { kind: "message", event: "replied" } }
      : type === "add_score" ? { points: 5 } : type === "set_stage" ? { stage: "lead" } : type === "email" ? { subject: "", body: "" } : {}
    setNodes((ns) => [...ns, { id, type: "step", position: { x: 0, y: maxY + 150 }, data: { node: { id, type, config }, templates, waiting: 0 } }])
    // Joined to the last step with a free exit, so a simple straight sequence builds itself.
    const last = [...nodes].reverse().find((n) => n.data.node.type !== "stop" && n.data.node.type !== "if" && n.data.node.type !== "split" && !edges.some((e) => e.source === n.id))
    if (last) setEdges((es) => [...es, { id: `e-${last.id}-${id}`, source: last.id, target: id, markerEnd: { type: MarkerType.ArrowClosed } }])
    setSelectedId(id)
    setDirty(true)
  }
  function removeSelected() {
    if (!selectedId) return
    setNodes((ns) => ns.filter((n) => n.id !== selectedId))
    setEdges((es) => es.filter((e) => e.source !== selectedId && e.target !== selectedId))
    setSelectedId(null)
    setDirty(true)
  }

  async function save(quiet = false): Promise<boolean> {
    setBusy(true)
    try {
      await api(`/api/admin/sequences/${sequence.id}`, {
        method: "PUT",
        json: { name, description: sequence.description ?? "", graph: graph(), settings, mailbox_id: mailboxId || null, auto_tag: autoTag || null, auto_per_day: autoPerDay },
      })
      setDirty(false)
      if (!quiet) toast.success("Saved")
      return true
    } catch (e) {
      toast.error((e as Error).message)
      return false
    } finally {
      setBusy(false)
    }
  }
  async function setStatus(status: "active" | "paused") {
    if (status === "active") {
      if (!(await save(true))) return
      if (!confirm("Switch this sequence on? People in it start getting emails in its sending hours.")) return
    }
    try {
      await api(`/api/admin/sequences/${sequence.id}/status`, { method: "POST", json: { status } })
      toast.success(status === "active" ? "The sequence is on." : "Paused. Nobody gets anything until you switch it on again.")
      onChanged()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  const s = settings
  const setS = (patch: Partial<SequenceSettings>) => { setSettings({ ...s, ...patch }); setDirty(true) }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <Input value={name} onChange={(e) => { setName(e.target.value); setDirty(true) }} aria-label="Sequence name" className="h-10 min-w-64 flex-1 text-lg font-semibold" />
        <StatusBadge status={sequence.status} />
        <Button variant="outline" onClick={() => save()} disabled={busy}>{busy ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />}Save{dirty ? " *" : ""}</Button>
        {sequence.status === "active"
          ? <Button variant="outline" onClick={() => setStatus("paused")}><Pause className="size-4" />Pause</Button>
          : <Button onClick={() => setStatus("active")} disabled={busy || problems.length > 0} title={problems[0] ?? ""}><Play className="size-4" />Switch on</Button>}
      </div>
      {sequence.paused_reason && <p className="text-sm text-amber-700">{sequence.paused_reason}</p>}
      {problems.length > 0 && <ul className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">{problems.map((p) => <li key={p}>{p}</li>)}</ul>}

      <div className="grid gap-4 xl:grid-cols-[170px_minmax(0,1fr)_360px]">
        <Card className="h-fit"><CardContent className="space-y-1.5 p-3">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Add a step</p>
          {ADDABLE.map((t) => <Button key={t} variant="outline" size="sm" className="w-full justify-start" onClick={() => addStep(t)}>{NODE_LABEL[t]}</Button>)}
        </CardContent></Card>

        <div className="h-[680px] overflow-hidden rounded-lg border bg-background">
          <ReactFlow
            nodes={nodes} edges={edges} nodeTypes={nodeTypes}
            onNodesChange={(c) => { onNodesChange(c); if (c.toArray().some((x) => x.type === "position" && x.dragging === false)) setDirty(true) }}
            onEdgesChange={(c) => { onEdgesChange(c); if (c.toArray().some((x) => x.type === "remove")) setDirty(true) }}
            onConnect={onConnect} onNodeClick={(_, n) => setSelectedId(n.id)} onPaneClick={() => setSelectedId(null)}
            fitView deleteKeyCode={null} proOptions={{ hideAttribution: true }}
          >
            <Background />
            <Controls showInteractive={false} />
          </ReactFlow>
        </div>

        <div className="space-y-4">
          {selected ? (
            <Card>
              <CardHeader className="flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-sm">{NODE_LABEL[selected.type]}</CardTitle>
                <Button size="sm" variant="ghost" onClick={removeSelected}><Trash2 className="size-4" />Remove</Button>
              </CardHeader>
              <CardContent><StepForm node={selected} first={isFirstEmail(graph(), selected.id)} templates={templates} patch={(c) => patchConfig(selected.id, c)} /></CardContent>
            </Card>
          ) : (
            <Card><CardContent className="p-4 text-sm text-muted-foreground">Click a step to edit it. Drag from the dot under a step to the dot above another to connect them; a new link from the same dot replaces the old one. Select a line and press Backspace to remove it.</CardContent></Card>
          )}
          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-sm">Rules for this sequence</CardTitle></CardHeader>
            <CardContent className="space-y-3 text-sm">
              <div className="grid grid-cols-3 gap-2">
                <div className="space-y-1"><Label className="text-xs" htmlFor="cap">Emails a day</Label><Input id="cap" type="number" min={0} value={s.daily_cap ?? ""} placeholder="no cap" onChange={(e) => setS({ daily_cap: e.target.value === "" ? undefined : Number(e.target.value) })} /></div>
                <div className="space-y-1"><Label className="text-xs" htmlFor="from">From hour</Label><Input id="from" type="number" min={0} max={23} value={s.send_from_hour ?? 9} onChange={(e) => setS({ send_from_hour: Number(e.target.value) })} /></div>
                <div className="space-y-1"><Label className="text-xs" htmlFor="to">Until hour</Label><Input id="to" type="number" min={1} max={24} value={s.send_to_hour ?? 17} onChange={(e) => setS({ send_to_hour: Number(e.target.value) })} /></div>
              </div>
              <p className="text-xs text-muted-foreground">Hours are in each person&apos;s own time zone (their time zone field, else their country, else the workspace default).</p>
              <label className="flex items-center gap-2"><Switch checked={s.skip_weekends !== false} onCheckedChange={(v) => setS({ skip_weekends: v })} />Skip weekends</label>
              <label className="flex items-center gap-2"><Switch checked={s.stop_on_reply !== false} onCheckedChange={(v) => setS({ stop_on_reply: v })} />Stop for a person when they reply</label>
              <div className="space-y-1"><Label className="text-xs" htmlFor="mbx">Send from</Label>
                <select id="mbx" className="h-9 w-full rounded-md border bg-background px-2" value={mailboxId} onChange={(e) => { setMailboxId(e.target.value); setDirty(true) }}>
                  <option value="">Any active mailbox (spread by room left today)</option>
                  {mailboxes.map((m) => <option key={m.id} value={m.id}>{m.from_email}</option>)}
                </select>
              </div>
              <div className="grid grid-cols-[1fr_90px] gap-2">
                <div className="space-y-1"><Label className="text-xs" htmlFor="atag">Add people tagged</Label><Input id="atag" value={autoTag} placeholder="(off)" onChange={(e) => { setAutoTag(e.target.value); setDirty(true) }} /></div>
                <div className="space-y-1"><Label className="text-xs" htmlFor="apd">per day</Label><Input id="apd" type="number" min={0} value={autoPerDay} onChange={(e) => { setAutoPerDay(Number(e.target.value)); setDirty(true) }} /></div>
              </div>
              <p className="text-xs text-muted-foreground">Always on and not optional: the footer with your address, an unsubscribe link in every email, and the do-not-contact list.</p>
            </CardContent>
          </Card>
          <Rehearsal sequenceId={sequence.id} graph={graph} settings={settings} />
        </div>
      </div>
    </div>
  )
}

function isFirstEmail(g: SequenceGraph, id: string): boolean {
  const start = g.nodes.find((n) => !g.edges.some((e) => e.to === n.id))
  // Walk the main path (first branch at each fork) and see which email comes first.
  const seen = new Set<string>()
  let cur = start
  while (cur && !seen.has(cur.id)) {
    if (cur.type === "email") return cur.id === id
    seen.add(cur.id)
    const next = g.edges.find((e) => e.from === cur!.id)
    cur = next ? g.nodes.find((n) => n.id === next.to) : undefined
  }
  return false
}

function StepForm({ node, first, templates, patch }: { node: SequenceNode; first: boolean; templates: Props["templates"]; patch: (c: Partial<SequenceNode["config"]>) => void }) {
  const c = node.config
  const num = (v: string): number | undefined => (v === "" ? undefined : Number(v))
  const sel = "h-9 w-full rounded-md border bg-background px-2 text-sm"
  switch (node.type) {
    case "email":
      return (
        <div className="space-y-3 text-sm">
          <div className="space-y-1"><Label className="text-xs" htmlFor="tpl">Template</Label>
            <select id="tpl" className={sel} value={c.template_id ?? ""} onChange={(e) => patch({ template_id: e.target.value || undefined })}>
              <option value="">Write it here</option>{templates.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
          </div>
          {!first && <label className="flex items-center gap-2"><Switch checked={!!c.same_thread} onCheckedChange={(v) => patch({ same_thread: v })} />Reply in the same thread</label>}
          {!c.template_id && (
            <>
              <div className="space-y-1"><Label className="text-xs" htmlFor="subj">Subject{c.same_thread ? " (leave empty to keep the thread's)" : ""}</Label><Input id="subj" value={c.subject ?? ""} onChange={(e) => patch({ subject: e.target.value })} /></div>
              <div className="space-y-1"><Label className="text-xs" htmlFor="body">Body</Label><Textarea id="body" rows={9} className="font-mono text-xs" value={c.body ?? ""} onChange={(e) => patch({ body: e.target.value })} /></div>
              <p className="text-xs text-muted-foreground">{WRITING_HELP}</p>
              <EmailPreview subject={c.subject ?? ""} body={c.body ?? ""} />
            </>
          )}
        </div>
      )
    case "wait":
      return (
        <div className="space-y-3 text-sm">
          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1"><Label className="text-xs" htmlFor="wv">Wait</Label><Input id="wv" type="number" min={0} value={c.wait?.value ?? ""} onChange={(e) => patch({ wait: { ...c.wait, value: num(e.target.value) } })} /></div>
            <div className="space-y-1"><Label className="text-xs" htmlFor="wu">Unit</Label><select id="wu" className={sel} value={c.wait?.unit ?? "days"} onChange={(e) => patch({ wait: { ...c.wait, unit: e.target.value as "minutes" | "hours" | "days" } })}><option value="minutes">minutes</option><option value="hours">hours</option><option value="days">days</option></select></div>
          </div>
          <div className="space-y-1"><Label className="text-xs" htmlFor="wh">Then until this hour of their day (optional)</Label><Input id="wh" type="number" min={0} max={23} value={c.wait?.until_hour ?? ""} onChange={(e) => patch({ wait: { ...c.wait, until_hour: num(e.target.value) } })} /></div>
          <div className="space-y-1"><Label className="text-xs" htmlFor="we">Or move on as soon as they</Label>
            <select id="we" className={sel} value={c.wait?.until_event ?? ""} onChange={(e) => patch({ wait: { ...c.wait, until_event: (e.target.value || undefined) as "opened" | "clicked" | "replied" | undefined } })}>
              <option value="">(just wait the time)</option><option value="opened">open the last email</option><option value="clicked">click a link in it</option><option value="replied">reply</option>
            </select>
          </div>
          {c.wait?.until_event && (
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1"><Label className="text-xs" htmlFor="tv">Longest wait</Label><Input id="tv" type="number" min={1} value={c.wait?.timeout_value ?? ""} onChange={(e) => patch({ wait: { ...c.wait, timeout_value: num(e.target.value) } })} /></div>
              <div className="space-y-1"><Label className="text-xs" htmlFor="tu">Unit</Label><select id="tu" className={sel} value={c.wait?.timeout_unit ?? "days"} onChange={(e) => patch({ wait: { ...c.wait, timeout_unit: e.target.value as "hours" | "days" } })}><option value="hours">hours</option><option value="days">days</option></select></div>
            </div>
          )}
        </div>
      )
    case "if": {
      const cond = c.condition ?? { kind: "message" as const, event: "replied" as const }
      return (
        <div className="space-y-3 text-sm">
          <select className={sel} aria-label="Check" value={cond.kind} onChange={(e) => patch({ condition: e.target.value === "message" ? { kind: "message", event: "opened" } : { kind: "field", field: "country", op: "eq", value: "" } })}>
            <option value="message">What they did with the last email</option><option value="field">One of their details</option>
          </select>
          {cond.kind === "message" ? (
            <select className={sel} aria-label="Event" value={cond.event} onChange={(e) => patch({ condition: { kind: "message", event: e.target.value as "opened" | "clicked" | "replied" } })}>
              <option value="opened">Did they open it?</option><option value="clicked">Did they click a link?</option><option value="replied">Did they reply?</option>
            </select>
          ) : (
            <div className="grid grid-cols-3 gap-1.5">
              <Input aria-label="Field" value={cond.field} onChange={(e) => patch({ condition: { ...cond, field: e.target.value } })} />
              <select className={sel} aria-label="Operator" value={cond.op} onChange={(e) => patch({ condition: { ...cond, op: e.target.value as typeof cond.op } })}>
                <option value="eq">is</option><option value="neq">is not</option><option value="in">is one of</option><option value="contains">contains</option><option value="empty">is empty</option><option value="not_empty">is filled in</option>
              </select>
              <Input aria-label="Value" value={cond.value ?? ""} onChange={(e) => patch({ condition: { ...cond, value: e.target.value } })} />
            </div>
          )}
          <p className="text-xs text-muted-foreground">Any contact field works, custom ones too (country, company, title, or a column from your CSV). Connect the Yes and No dots to the next steps.</p>
        </div>
      )
    }
    case "split":
      return <div className="space-y-1 text-sm"><Label className="text-xs" htmlFor="pa">Share who take path A (%)</Label><Input id="pa" type="number" min={1} max={99} value={c.percent_a ?? 50} onChange={(e) => patch({ percent_a: Number(e.target.value) })} /><p className="text-xs text-muted-foreground">The rest take B. A person always gets the same path. Compare the two emails&apos; reply rates on the canvas.</p></div>
    case "set_stage":
      return <select className={sel} aria-label="Stage" value={c.stage ?? "lead"} onChange={(e) => patch({ stage: e.target.value })}>{STAGES.map((st) => <option key={st} value={st}>{STAGE_LABEL[st]}</option>)}</select>
    case "add_score":
      return <div className="space-y-1"><Label className="text-xs" htmlFor="pts">Points (negative takes away)</Label><Input id="pts" type="number" value={c.points ?? 0} onChange={(e) => patch({ points: Number(e.target.value) })} /></div>
    case "add_tag":
      return <div className="space-y-1"><Label className="text-xs" htmlFor="tag">Tag</Label><Input id="tag" value={c.tag ?? ""} onChange={(e) => patch({ tag: e.target.value })} /></div>
    case "notify":
      return <div className="space-y-1"><Label className="text-xs" htmlFor="msg">Alert emailed to you</Label><Textarea id="msg" rows={3} value={c.message ?? ""} placeholder="{{first_name}} at {{company}} clicked the pricing link" onChange={(e) => patch({ message: e.target.value })} /></div>
    case "webhook":
      return <div className="space-y-1"><Label className="text-xs" htmlFor="url">HTTPS address that receives the person&apos;s details</Label><Input id="url" value={c.url ?? ""} onChange={(e) => patch({ url: e.target.value })} /><p className="text-xs text-muted-foreground">Private and local addresses are refused.</p></div>
    case "stop":
      return <p className="text-xs text-muted-foreground">The end of this path.</p>
  }
}

interface DryStep { at: string; label: string; detail: string }
function Rehearsal({ sequenceId, graph, settings }: { sequenceId: string; graph: () => SequenceGraph; settings: SequenceSettings }) {
  const [behaviour, setBehaviour] = useState("ignores")
  const [result, setResult] = useState<{ steps: DryStep[]; ended: string; emailsPerPerson: number } | null>(null)
  const [busy, setBusy] = useState(false)
  async function run() {
    setBusy(true)
    try {
      setResult(await api(`/api/admin/sequences/${sequenceId}/rehearse`, { method: "POST", json: { graph: graph(), settings, behaviour } }))
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Card>
      <CardHeader className="pb-2"><CardTitle className="text-sm">Rehearse</CardTitle></CardHeader>
      <CardContent className="space-y-2 text-sm">
        <p className="text-xs text-muted-foreground">Walk one example person through the canvas as it is now, sending nothing.</p>
        <div className="flex gap-2">
          <select className="h-9 flex-1 rounded-md border bg-background px-2" value={behaviour} onChange={(e) => setBehaviour(e.target.value)} aria-label="What they do">
            <option value="ignores">They ignore everything</option><option value="opens">They open the emails</option><option value="clicks">They click a link</option><option value="replies">They reply to the first email</option>
          </select>
          <Button variant="outline" onClick={run} disabled={busy}>{busy && <Loader2 className="size-4 animate-spin" />}Run</Button>
        </div>
        {result && (
          <div className="text-xs">
            <p className="font-medium">{result.emailsPerPerson} email{result.emailsPerPerson === 1 ? "" : "s"} in all. Ends: {result.ended}.</p>
            <ol className="mt-1 space-y-1">{result.steps.map((s, i) => <li key={i}><span className="text-muted-foreground">{when(s.at)}</span> · {s.detail}</li>)}</ol>
          </div>
        )}
      </CardContent>
    </Card>
  )
}
