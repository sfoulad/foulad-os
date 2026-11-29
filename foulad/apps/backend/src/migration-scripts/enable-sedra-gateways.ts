import type { ExecArgs } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { updateRegionsWorkflow } from "@medusajs/medusa/core-flows"

/**
 * One-time data migration: make the merchant gateway providers (pp_{tap|credimax|benefit}[-sandbox]_sedra) available
 * in every region. Availability is not activation: a business can only use one after connecting, verifying and
 * enabling its own account, and live collection stays off (SEDRA_LIVE_PAYMENTS_ENABLED). Idempotent.
 */
const IDS = ["tap", "credimax", "benefit"].flatMap((g) => [`pp_${g}-sandbox_sedra`, `pp_${g}_sedra`])

export default async function enableSedraGateways({ container }: ExecArgs) {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  try {
    const query = container.resolve(ContainerRegistrationKeys.QUERY)
    const { data: regions } = await query.graph({ entity: "region", fields: ["id", "payment_providers.id"] })
    for (const r of regions as any[]) {
      const ids: string[] = (r.payment_providers ?? []).map((p: any) => p.id)
      const missing = IDS.filter((id) => !ids.includes(id))
      if (missing.length) {
        await updateRegionsWorkflow(container).run({ input: { selector: { id: r.id }, update: { payment_providers: [...ids, ...missing] } } })
        logger.info(`[sedra] gateway providers available in region ${r.id}`)
      }
    }
  } catch (e: any) {
    logger.warn(`[sedra] enable gateway providers: ${e?.message ?? e}`)
  }
}
