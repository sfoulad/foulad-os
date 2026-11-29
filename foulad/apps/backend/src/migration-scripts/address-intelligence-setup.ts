import type { MedusaContainer } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"
import { seedBlockIndex, sedraAddressOf } from "../lib/foulad/address/core"

/**
 * One-time, additive setup for Sedra Address Intelligence:
 * 1. loads the Bahrain block index (open government data extract bundled in data/bh-blocks.json);
 * 2. adds metadata.sedra_address (v1) to existing saved customer addresses WITHOUT changing or removing any field.
 *    Legacy addresses are marked "legacy_unstructured" or "unverified"; nothing is guessed.
 * Historical orders are not modified (their stored address stays the record; new orders get a snapshot).
 */
export default async function addressIntelligenceSetup({ container }: { container: MedusaContainer }) {
  const logger = container.resolve("logger")
  const blocks = await seedBlockIndex(container)
  logger.info(`[sedra] block index: ${JSON.stringify({ created: blocks.created, updated: blocks.updated })}`)
  const customers = container.resolve(Modules.CUSTOMER)
  let offset = 0, upgraded = 0
  for (;;) {
    const rows = await customers.listCustomerAddresses({}, { take: 200, skip: offset, order: { id: "ASC" } })
    if (!rows.length) break
    for (const r of rows) {
      if ((r.metadata as any)?.sedra_address) continue
      const sa = sedraAddressOf(r)
      await customers.updateCustomerAddresses(r.id, { metadata: { ...(r.metadata ?? {}), sedra_address: sa, sedra_address_complete: false, sedra_address_migrated_at: new Date().toISOString() } })
      upgraded++
    }
    offset += rows.length
  }
  logger.info(`[sedra] saved addresses upgraded (additive): ${upgraded}`)
}
