import type { MedusaContainer } from "@medusajs/framework/types"
import { scheduledJob, withHeartbeat } from "../lib/foulad/jobs"
import { deliverDue, erpSyncEnabled } from "../lib/foulad/erp/outbox"

/**
 * Delivers the Core to ERP financial event outbox (ADR 0021). Off unless SEDRA_ERP_SYNC is set; without the gateway
 * variables rows simply wait. The heartbeat (jobs.status, platform admins) carries the pass counts, dead letters
 * included.
 */
async function erpOutbox(container: MedusaContainer) {
  if (!erpSyncEnabled()) return
  await withHeartbeat(container, "sedra-erp-outbox", async () => deliverDue(container))
}

export default scheduledJob(erpOutbox)

export const config = { name: "sedra-erp-outbox", schedule: "* * * * *" }
