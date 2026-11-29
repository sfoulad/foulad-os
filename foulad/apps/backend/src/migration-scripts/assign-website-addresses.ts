import type { ExecArgs } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { TENANT_MODULE } from "../modules/tenant"
import { ensureAddress } from "../lib/foulad/website-address"
import { isTestBusiness } from "../lib/foulad/test-business"

/**
 * One-time data migration: give every existing real business its free default website address
 * (https://sedra.one/<address>). Test businesses get one lazily. Idempotent; never blocks startup.
 */
export default async function assignWebsiteAddresses({ container }: ExecArgs) {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  try {
    const tenants = container.resolve(TENANT_MODULE) as any
    for (const t of await tenants.listTenants({}, { take: 1000, order: { created_at: "ASC" } })) {
      if (isTestBusiness(t)) continue
      const s = await ensureAddress(container, t.id)
      logger.info(`[sedra] website address ${t.handle} -> ${s.address}`)
    }
  } catch (e: any) {
    logger.warn(`[sedra] assign website addresses: ${e?.message ?? e}`)
  }
}
