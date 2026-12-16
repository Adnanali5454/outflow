/**
 * One pass of the scheduler: take today's auto-enrollments, walk due people forward, then check mailbox and
 * list health. /api/cron/run calls it every couple of minutes; "Run now" in the admin calls it on demand.
 */
import { autoEnroll } from "@/lib/enroll"
import { checkHealth } from "@/lib/mailboxes"
import { notifyOwner } from "@/lib/notify"
import { runDueEnrollments, type RunSummary } from "@/lib/runner"
import { sendWebhook } from "@/lib/webhooks"

export async function runCycle(): Promise<{ autoEnrolled: number; run: RunSummary; pausedMailboxes: number; pausedSequences: number }> {
  const auto = await autoEnroll()
  const run = await runDueEnrollments()
  const health = await checkHealth()
  for (const p of health.pausedMailboxes) {
    await sendWebhook("mailbox.paused", { mailbox_id: p.id, email: p.email, reason: p.reason })
    await notifyOwner(`Mailbox ${p.email} paused`, [`${p.email} was paused automatically: ${p.reason}.`], "/admin/mailboxes")
  }
  if (health.workspaceReason) await notifyOwner("Sequences paused", [`${health.pausedSequences} sequence(s) were paused: ${health.workspaceReason}.`], "/admin/sequences")
  return { autoEnrolled: auto.reduce((a, x) => a + x.enrolled, 0), run, pausedMailboxes: health.pausedMailboxes.length, pausedSequences: health.pausedSequences }
}
