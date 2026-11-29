import type { MedusaContainer } from "@medusajs/framework/types"
import crypto from "node:crypto"
import { auditBuildingCache, cleanupBuildingCache } from "../lib/foulad/address/cache-cleanup"

/**
 * One-time, owner-approved building-cache cleanup (2026-11-30). The production dry run
 * (migration-scripts/address-cache-audit.ts, deploy 0fd8cd9c) listed six unreferenced v1 entries by hashed id.
 * The owner approved soft-deleting exactly those six.
 *
 * Guard: the current candidate set must be EXACTLY the approved set. If anything differs (new candidates, fewer
 * candidates, a referenced row), nothing is changed and the reason is logged. The rows are soft-deleted, so they
 * can be restored, and referenced entries, historical order addresses and the audit trail are untouched
 * (see lib/foulad/address/cache-cleanup.ts for the selection rules).
 */
export const APPROVED_ID_HASHES = ["eda0d46241e6", "d846e62aed43", "373a5198f75c", "26868d67fde5", "4a25551b5ffb", "664d4df99d6d"]
const hashId = (id: string) => crypto.createHash("sha256").update(id).digest("hex").slice(0, 12)

export function matchesApproved(candidateIds: string[], approved = APPROVED_ID_HASHES) {
  const got = new Set(candidateIds.map(hashId))
  return got.size === approved.length && approved.every((h) => got.has(h))
}

export default async function addressCacheCleanupApproved({ container }: { container: MedusaContainer }) {
  const logger = container.resolve("logger")
  try {
    const audit = await auditBuildingCache(container)
    if (!audit.candidate_ids.length) return logger.info("[sedra] approved building-cache cleanup: nothing to do (no candidates)")
    if (!matchesApproved(audit.candidate_ids)) {
      return logger.warn(`[sedra] approved building-cache cleanup NOT applied: candidates differ from the owner-approved set ${JSON.stringify(audit.would_soft_delete)}`)
    }
    const r = await cleanupBuildingCache(container, { apply: true })
    const { candidate_ids, ...rest } = r as any
    logger.info(`[sedra] approved building-cache cleanup APPLIED (soft delete, restorable): ${JSON.stringify(rest)}`)
  } catch (e: any) {
    // Fails closed: an error changes nothing and never blocks the deploy.
    logger.warn(`[sedra] approved building-cache cleanup skipped after an error: ${e?.message}`)
  }
}
