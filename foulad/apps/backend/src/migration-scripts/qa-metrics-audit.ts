import type { MedusaContainer } from "@medusajs/framework/types"
import { qaMetricsAudit } from "../lib/foulad/qa-metrics-audit"

/**
 * DRY RUN (changes nothing; runs once on deploy like every migration script): reports, for the owner's decision,
 * the state of noqat and arab-backup (flags, non-test members and customers, real orders and payments, live payment
 * accounts, published storefront and domains, creation date) and the historical QA seller applications that a later,
 * owner-approved step would withdraw. Logs aggregates and 12-character sha256 id hashes only, never emails or names.
 * Catches every error: it can never fail a deploy.
 */
export default async function qaMetricsAuditScript({ container }: { container: MedusaContainer }) {
  const log = container.resolve("logger")
  try {
    const report = await qaMetricsAudit(container)
    log.info(`[sedra] QA metrics audit (dry run, nothing changed): ${JSON.stringify(report)}`)
  } catch (e: any) {
    log.warn(`[sedra] QA metrics audit skipped: ${e?.message ?? e}`)
  }
}
