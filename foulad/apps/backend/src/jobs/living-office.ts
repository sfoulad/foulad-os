import type { MedusaContainer } from "@medusajs/framework/types"
import { withHeartbeat } from "../lib/foulad/jobs"
import { materializeDue, sweepConditions } from "../lib/foulad/capabilities/office"
import { syncRunApprovals } from "../lib/foulad/native-ai/run-assignment"

/**
 * Living Office lifecycle work owned by Core (deterministic; no AI runs here):
 * 1. Scheduled and recurring assignments that are due become queued occurrences (or are skipped with an alert when
 *    Sedra's AI is not available for the business).
 * 2. Running assignments are checked for stalled (no heartbeat within the timeout), disconnected (executor lost) and
 *    long_running (past the expected duration), recorded once per episode. Nothing is retried automatically.
 * 3. Sedra AI runs whose cost approval was rejected or expired are cancelled (no run, no cost).
 * Each step is one bounded, indexed query; a tick with nothing due reads little and writes nothing.
 */
export async function runLivingOffice(container: any) {
  const due = await materializeDue(container)
  const conditions = await sweepConditions(container)
  const approvals = await syncRunApprovals(container)
  return { ...due, ...conditions, approvals_cancelled: approvals.cancelled }
}

export default async function livingOffice(container: MedusaContainer) {
  await withHeartbeat(container, "living-office", () => runLivingOffice(container))
}

export const config = { name: "sedra-living-office", schedule: "*/5 * * * *" }
