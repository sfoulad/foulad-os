import type { ExecArgs } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { updateRegionsWorkflow } from "@medusajs/medusa/core-flows"
import { TENANT_MODULE } from "../modules/tenant"
import { LEGACY_SANDBOX_PROVIDER_ID, SANDBOX_PROVIDER_ID } from "../lib/foulad/provision"

/**
 * One-time data migration: enable the Sedra-named sandbox provider (pp_sedra_sandbox) wherever the
 * legacy id is enabled, and list it first in each business's payment settings. The legacy provider
 * stays enabled so existing carts keep working. Idempotent; never blocks startup.
 */
export default async function enableSedraSandboxProvider({ container }: ExecArgs) {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  try {
    const query = container.resolve(ContainerRegistrationKeys.QUERY)
    const { data: regions } = await query.graph({ entity: "region", fields: ["id", "payment_providers.id"] })
    for (const r of regions as any[]) {
      const ids: string[] = (r.payment_providers ?? []).map((p: any) => p.id)
      if (ids.includes(LEGACY_SANDBOX_PROVIDER_ID) && !ids.includes(SANDBOX_PROVIDER_ID)) {
        await updateRegionsWorkflow(container).run({ input: { selector: { id: r.id }, update: { payment_providers: [SANDBOX_PROVIDER_ID, ...ids] } } })
        logger.info(`[sedra] enabled ${SANDBOX_PROVIDER_ID} in region ${r.id}`)
      }
    }
    const tenants = container.resolve(TENANT_MODULE) as any
    for (const t of await tenants.listTenants({}, { take: 1000 })) {
      const list: string[] = t.settings?.payment_providers ?? []
      if (list.includes(LEGACY_SANDBOX_PROVIDER_ID) && !list.includes(SANDBOX_PROVIDER_ID)) {
        await tenants.updateTenants({ id: t.id, settings: { ...t.settings, payment_providers: [SANDBOX_PROVIDER_ID, ...list] } })
      }
    }
  } catch (e: any) {
    logger.error(`[sedra] enable-sedra-sandbox-provider failed (startup continues): ${e?.message ?? e}`)
  }
}
