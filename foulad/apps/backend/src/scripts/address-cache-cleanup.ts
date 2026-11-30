import type { ExecArgs } from "@medusajs/framework/types"
import { cleanupBuildingCache } from "../lib/foulad/address/cache-cleanup"

/**
 * Building-cache cleanup (step 2). Not run automatically: `npx medusa exec ./src/scripts/address-cache-cleanup.ts`.
 * Without SEDRA_ADDRESS_CACHE_CLEANUP=1 it is a dry run. With it, it soft-deletes ONLY v1 anonymous-cart /
 * account-save entries that are not official and not referenced by any order, saved customer address, branch or
 * booking location (see lib/foulad/address/cache-cleanup.ts). Soft-deleted rows can be restored.
 */
export default async function addressCacheCleanup({ container }: ExecArgs) {
  const apply = process.env.SEDRA_ADDRESS_CACHE_CLEANUP === "1"
  const r = await cleanupBuildingCache(container, { apply })
  container.resolve("logger").info(`[sedra] building cache cleanup (${apply ? "APPLIED" : "dry run"}): ${JSON.stringify(r)}`)
}
