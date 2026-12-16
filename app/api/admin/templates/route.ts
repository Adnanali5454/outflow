import { NextResponse } from "next/server"
import { parseBody } from "@/lib/http"
import { admin } from "@/lib/route"
import { createTemplate, listTemplates, TemplateInput } from "@/lib/templates"

export const dynamic = "force-dynamic"

export const GET = admin("templates", async () => NextResponse.json(await listTemplates()))

export const POST = admin("templates", async (request) => {
  const body = await parseBody(request, TemplateInput)
  if ("error" in body) return body.error
  return NextResponse.json(await createTemplate(body.data), { status: 201 })
})
