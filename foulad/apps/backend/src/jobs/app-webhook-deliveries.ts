import type { MedusaContainer } from "@medusajs/framework/types"
import { withHeartbeat } from "../lib/foulad/jobs"
import { dispatchDue } from "../lib/foulad/app-store/installations"

/**
 * Sends due App Store webhook deliveries (outbox in foulad_app_delivery) with exponential back-off. Costs one
 * indexed query a minute when nothing is due. Runs in the backend process; no queue service is needed at PoC
 * volume (Cloudflare Queues is the documented scale-out path).
 */
export default async function appWebhookDeliveries(container: MedusaContainer) {
  await withHeartbeat(container, "app-webhook-deliveries", async () => dispatchDue(container, { limit: 100 }))
}

export const config = { name: "foulad-app-webhook-deliveries", schedule: "* * * * *" }
