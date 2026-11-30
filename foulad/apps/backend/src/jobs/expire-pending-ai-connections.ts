import type { MedusaContainer } from "@medusajs/framework/types"
import { withHeartbeat } from "../lib/foulad/jobs"
import { expirePendingConnections } from "../lib/foulad/ai-authorization"

/**
 * Disconnects AI connections approved on the consent page whose OAuth code the assistant never exchanged (pending
 * past PENDING_TTL_MS): no orphaned credential stays. They never authenticated; each expiry is audited.
 */
export default async function expirePendingAiConnections(container: MedusaContainer) {
  await withHeartbeat(container, "expire-pending-ai-connections", async () => expirePendingConnections(container))
}

export const config = { name: "sedra-expire-pending-ai-connections", schedule: "*/5 * * * *" }
