import type { MedusaContainer } from "@medusajs/framework/types"
import { scheduledJob, withHeartbeat } from "../lib/foulad/jobs"
import { erpSyncEnabled } from "../lib/foulad/erp/outbox"
import { sweepAndReconcile } from "../lib/foulad/erp/sweep"

/**
 * Catch-up sweep and reconciliation for the Core to ERP outbox (ADR 0021): re-enqueues source facts (orders, captures,
 * cancellations, returns, refunds, master data) whose subscriber enqueue failed, and compares applied rows with ERP's own
 * records. Off unless SEDRA_ERP_SYNC is set. Idempotent: a fact that has an outbox row is never touched.
 */
async function erpSweep(container: MedusaContainer) {
  if (!erpSyncEnabled()) return
  await withHeartbeat(container, "sedra-erp-sweep", async () => sweepAndReconcile(container))
}

export default scheduledJob(erpSweep)

export const config = { name: "sedra-erp-sweep", schedule: "*/10 * * * *" }
