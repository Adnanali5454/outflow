import { NextResponse } from "next/server"
import { parseBody } from "@/lib/http"
import { adminById, notFound } from "@/lib/route"
import { deleteTemplate, getTemplate, TemplateInput, updateTemplate } from "@/lib/templates"

export const dynamic = "force-dynamic"

export const GET = adminById("template", async (id) => {
  const t = await getTemplate(id)
  return t ? NextResponse.json(t) : notFound()
})

export const PUT = adminById("template", async (id, request) => {
  const body = await parseBody(request, TemplateInput)
  if ("error" in body) return body.error
  const t = await updateTemplate(id, body.data)
  return t ? NextResponse.json(t) : notFound()
})

export const DELETE = adminById("template", async (id) => ((await deleteTemplate(id)) ? NextResponse.json({ ok: true }) : notFound()))
