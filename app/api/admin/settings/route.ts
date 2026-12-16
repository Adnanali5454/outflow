import { NextResponse } from "next/server"
import { parseBody } from "@/lib/http"
import { admin } from "@/lib/route"
import { getSettings, saveSettings, Settings } from "@/lib/settings"
import { WEBHOOK_EVENTS, webhookTargets } from "@/lib/webhooks"

export const dynamic = "force-dynamic"

export const GET = admin("settings", async () =>
  NextResponse.json({
    settings: await getSettings(),
    env: {
      webhooks: webhookTargets().length, webhook_events: WEBHOOK_EVENTS, api_enabled: (process.env.OUTFLOW_API_KEY ?? "").length >= 24,
      alert_email_env: !!process.env.ALERT_EMAIL, system_smtp: !!process.env.SMTP_HOST, cron: (process.env.CRON_SECRET ?? "").length >= 16,
      tracking_secret: !!(process.env.OUTFLOW_SECRET || process.env.SESSION_SECRET),
    },
  }),
)

export const PUT = admin("settings", async (request) => {
  const body = await parseBody(request, Settings)
  if ("error" in body) return body.error
  return NextResponse.json({ settings: await saveSettings(body.data) })
})
