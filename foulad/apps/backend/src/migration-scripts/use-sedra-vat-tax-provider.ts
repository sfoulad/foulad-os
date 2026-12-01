import type { ExecArgs } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { SEDRA_TAX_PROVIDER_ID, useSedraTaxProvider } from "../lib/foulad/provision"

/**
 * One-time data migration (owner directive 2026-12-01): the Bahrain tax region uses the Sedra VAT provider
 * (tp_sedra_vat) instead of tp_system, so VAT is charged only for businesses that record a VAT registration.
 * No business is registered by this script: from now on carts of every business carry no VAT until its owner records
 * a registration. The rate and its rules are unchanged; tax lines on existing orders are not touched.
 * Idempotent; never blocks startup.
 */
export default async function useSedraVatTaxProvider({ container }: ExecArgs) {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  try {
    const changed = await useSedraTaxProvider(container)
    for (const r of changed) logger.info(`[sedra] tax region ${r.id}: provider ${r.from} -> ${SEDRA_TAX_PROVIDER_ID}`)
  } catch (e: any) {
    logger.error(`[sedra] use-sedra-vat-tax-provider failed (startup continues): ${e?.message ?? e}`)
  }
}
