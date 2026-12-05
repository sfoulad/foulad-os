import type { ExecArgs } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { cleanupMisdirectedNotifications, recordMisdirectedNotificationEvidence } from "../lib/foulad/incident-p0-notifications"

/**
 * P0 2026-12-05: preserve the notification-isolation incident evidence in the audit log at deploy (counts, types,
 * ids, dates; no content) and the cleanup selection as a dry run. Deletes nothing. Never fails a deploy.
 */
export default async function p0NotificationIncidentEvidence({ container }: ExecArgs) {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  try {
    const e = await recordMisdirectedNotificationEvidence(container)
    const { recipient_ids, business_ids, ...counts } = e
    logger.info(`[sedra] p0 notification incident evidence: ${JSON.stringify(counts)}`)
    // Identify only (dry run): the soft delete runs only after the owner confirms the selection.
    const { ids, ...sel } = await cleanupMisdirectedNotifications(container, { apply: false, operator: "deploy:p0-evidence" })
    logger.info(`[sedra] p0 notification cleanup selection (dry run): ${JSON.stringify(sel)}`)
  } catch (err: any) {
    logger.error(`[sedra] p0 notification incident evidence failed: ${err?.message ?? err}`)
  }
}
