import type { MedusaContainer } from "@medusajs/framework/types"
import { withHeartbeat } from "../lib/foulad/jobs"
import { materializeDue, sweepConditions } from "../lib/foulad/capabilities/office"

/**
 * Living Office lifecycle work owned by Core (deterministic; no AI runs here):
 * 1. Scheduled and recurring assignments that are due become queued occurrences (or are skipped with an alert when
 *    Sedra's AI is not available for the business).
 * 2. Running assignments are checked for stalled (no heartbeat within the timeout), disconnected (executor lost) and
 *    long_running (past the expected duration), recorded once per episode. Nothing is retried automatically.
 */
export async function runLivingOffice(container: any) {
  const due = await materializeDue(container)
  const conditions = await sweepConditions(container)
  return { ...due, ...conditions }
}

export default async function livingOffice(container: MedusaContainer) {
  await withHeartbeat(container, "living-office", () => runLivingOffice(container))
}

export const config = { name: "sedra-living-office", schedule: "*/5 * * * *" }
