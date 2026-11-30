import crypto from "crypto"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { ADDRESS_MODULE } from "../../../modules/address"
import { BUILDING_SOURCES, normalizedBuildingKey } from "./core"

/**
 * Building-cache cleanup after v1 (owner condition, two steps):
 *  1. migration-scripts/address-cache-audit.ts: DRY RUN at deploy. Logs counts only (no addresses, ids hashed).
 *  2. scripts/address-cache-cleanup.ts: run by hand with `medusa exec`; deletes nothing unless
 *     SEDRA_ADDRESS_CACHE_CLEANUP=1 is set, and then only soft-deletes cleanup candidates.
 *
 * A row is a cleanup candidate only when ALL of these hold:
 *  - it is live (not soft-deleted),
 *  - it was written by v1 (source "pin": anonymous carts and customer address-book saves; v2 writes order_delivery,
 *    merchant_branch or official_locator),
 *  - it is not official/verified (status "official" or source official_locator),
 *  - its building is not referenced anywhere real: no order (shipping address, delivery snapshot or v2 contribution
 *    marker), no saved customer address, no business branch (stock location) and no booking location.
 * Everything else is preserved, including entries confirmed by real customers (they are referenced by orders or
 * saved addresses).
 */
type C = any

export type CacheRow = { id: string; country_code: string; key: string; status: string; source: string; deleted_at?: any }

export const refKey = (country: string | null | undefined, key: string | null | undefined) => (key ? `${String(country ?? "").toLowerCase()}:${key}` : null)

export function originOf(row: CacheRow) {
  if (row.status === "official" || row.source === BUILDING_SOURCES.official) return "official"
  if (row.source === BUILDING_SOURCES.orderDelivery) return "order_delivery"
  if (row.source === BUILDING_SOURCES.merchantBranch) return "merchant_branch"
  if (row.source === BUILDING_SOURCES.legacyV1) return "v1_anonymous_or_account_save"
  return "other"
}

/** The selection predicate (pure; unit-tested). */
export function isCleanupCandidate(row: CacheRow, referenced: Set<string>) {
  if (row.deleted_at) return false
  if (originOf(row) !== "v1_anonymous_or_account_save") return false
  return !referenced.has(refKey(row.country_code, row.key)!)
}

const hashId = (id: string) => crypto.createHash("sha256").update(id).digest("hex").slice(0, 12)

/** Building keys referenced by orders, saved customer addresses, branches and booking locations (read-only SQL). */
export async function referencedBuildingKeys(c: C): Promise<Set<string>> {
  const pg = c.resolve(ContainerRegistrationKeys.PG_CONNECTION)
  const out = new Set<string>()
  const add = (country: any, a: any) => {
    const k = refKey(country ?? a?.country_code, normalizedBuildingKey(a))
    if (k) out.add(k)
  }
  // Fails closed: if any reference query fails, the whole audit/cleanup fails (never fewer references, never more deletions).
  const rows = async (sql: string) => ((await pg.raw(sql))?.rows ?? []) as any[]
  for (const table of ["order_address", "customer_address"]) {
    for (const r of await rows(`select country_code, metadata from "${table}" where deleted_at is null and metadata is not null and (metadata->'sedra_address' is not null or metadata->'block' is not null)`)) {
      add(r.country_code, r.metadata?.sedra_address ?? r.metadata)
    }
  }
  for (const r of await rows(`select metadata from "order" where deleted_at is null and metadata is not null and (metadata->'sedra_delivery' is not null or metadata->'sedra_building_contribution' is not null)`)) {
    const snap = r.metadata?.sedra_delivery?.address
    if (snap) add(snap.country_code, snap)
    const contrib = r.metadata?.sedra_building_contribution?.key
    if (contrib) {
      const [block, road, building] = String(contrib).split("|")
      add(snap?.country_code ?? "bh", { block, road, building })
    }
  }
  for (const r of await rows(`select metadata from "stock_location" where deleted_at is null and metadata is not null and metadata->'sedra_address' is not null`)) {
    add(r.metadata.sedra_address.country_code, r.metadata.sedra_address)
  }
  for (const r of await rows(`select address from "foulad_booking_location" where deleted_at is null and address is not null`)) {
    const a = r.address?.sedra_address ?? r.address
    add(a?.country_code ?? "bh", a)
  }
  return out
}

/** Read-only summary: counts by origin, source and status, and the hashed ids that cleanup would soft-delete. */
export async function auditBuildingCache(c: C) {
  const rows: CacheRow[] = await c.resolve(ADDRESS_MODULE).listGeoBuildings({}, { take: 100000 })
  const referenced = await referencedBuildingKeys(c)
  const groups: Record<string, number> = {}
  const candidates: CacheRow[] = []
  for (const r of rows) {
    const g = `${originOf(r)}|${r.source}|${r.status}`
    groups[g] = (groups[g] ?? 0) + 1
    if (isCleanupCandidate(r, referenced)) candidates.push(r)
  }
  const candidateGroups: Record<string, number> = {}
  for (const r of candidates) candidateGroups[r.status] = (candidateGroups[r.status] ?? 0) + 1
  return {
    total: rows.length, referenced_buildings: referenced.size,
    by_origin_source_status: Object.entries(groups).map(([k, n]) => { const [origin, source, status] = k.split("|"); return { origin, source, status, count: n } }),
    would_soft_delete: { count: candidates.length, by_status: candidateGroups, id_hashes: candidates.map((r) => hashId(r.id)) },
    candidate_ids: candidates.map((r) => r.id),
  }
}

/** Soft-deletes the candidates only when apply is true (the script requires SEDRA_ADDRESS_CACHE_CLEANUP=1). */
export async function cleanupBuildingCache(c: C, opts: { apply: boolean }) {
  const audit = await auditBuildingCache(c)
  const { candidate_ids, ...summary } = audit
  if (!opts.apply || !candidate_ids.length) return { applied: false, ...summary }
  await c.resolve(ADDRESS_MODULE).softDeleteGeoBuildings(candidate_ids)
  return { applied: true, soft_deleted: candidate_ids.length, ...summary }
}
