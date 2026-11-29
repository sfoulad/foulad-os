import type { ExecArgs } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { updateRegionsWorkflow } from "@medusajs/medusa/core-flows"

/**
 * One-time data migration: make the offline payment provider (pp_offline_sedra) available in every region.
 * Availability is not activation: each business enables its own offline methods (payments.offline_methods.set);
 * nothing is offered at checkout until it does. Idempotent; never blocks startup.
 */
const ID = "pp_offline_sedra"

export default async function enableOfflinePayments({ container }: ExecArgs) {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  try {
    const { data: regions } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({ entity: "region", fields: ["id", "payment_providers.id"] })
    for (const r of regions as any[]) {
      const ids: string[] = (r.payment_providers ?? []).map((p: any) => p.id)
      if (!ids.includes(ID)) {
        await updateRegionsWorkflow(container).run({ input: { selector: { id: r.id }, update: { payment_providers: [...ids, ID] } } })
        logger.info(`[sedra] offline payments available in region ${r.id}`)
      }
    }
  } catch (e: any) {
    logger.warn(`[sedra] enable offline payments: ${e?.message ?? e}`)
  }
}
