import type { MedusaContainer } from "@medusajs/framework/types"
import { seedBlockIndex } from "../lib/foulad/address/core"

/**
 * One-time setup for Sedra Address Intelligence: loads the Bahrain block index (open government data extract
 * bundled in data/bh-blocks.json). Existing customer addresses and orders are NOT written: their structured view
 * (SedraAddress v1, "legacy_unstructured" / "unverified") is derived on read, and an address gains a stored
 * sedra_address only when its owner saves it again.
 */
export default async function addressIntelligenceSetup({ container }: { container: MedusaContainer }) {
  const blocks = await seedBlockIndex(container)
  container.resolve("logger").info(`[sedra] block index: ${JSON.stringify({ created: blocks.created, updated: blocks.updated })}`)
}
