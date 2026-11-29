import type { MedusaContainer } from "@medusajs/framework/types"
import { auditBuildingCache } from "../lib/foulad/address/cache-cleanup"

/**
 * DRY RUN (changes nothing): summarizes the anonymous building cache after v1, grouped by origin, source and
 * status, and how many entries the separate cleanup script (scripts/address-cache-cleanup.ts) would soft-delete.
 * Logs counts and hashed ids only, never addresses or coordinates.
 */
export default async function addressCacheAudit({ container }: { container: MedusaContainer }) {
  const log = container.resolve("logger")
  try {
    const { candidate_ids: _ids, ...summary } = await auditBuildingCache(container)
    log.info(`[sedra] building cache audit (dry run, nothing changed): ${JSON.stringify(summary)}`)
  } catch (e: any) {
    log.warn(`[sedra] building cache audit skipped: ${e?.message ?? e}`)
  }
}
